import {onValueWritten} from 'firebase-functions/v2/database';
import {getDatabaseWithUrl} from 'firebase-admin/database';
import {getFirestore} from 'firebase-admin/firestore';
import {onDocumentWritten} from 'firebase-functions/v2/firestore';
import {onCall,HttpsError} from 'firebase-functions/v2/https';
import {activeUser,isSuperAdmin} from './security/access';
import {internalAccess} from './security/features';

const region='asia-southeast1';
const database=()=>getDatabaseWithUrl(process.env.HAEDU_DATABASE_URL ||
 'https://haedu-754c5-default-rtdb.asia-southeast1.firebasedatabase.app');
const valid=(uid:unknown):uid is string=>typeof uid==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(uid);

function permissions(user?:FirebaseFirestore.DocumentData){
 const active=!!user&&user.status==='active'&&internalAccess(user);
 const admin=!!(active&&user?.roleIds?.includes('admin')&&user.globalPermissions?.includes('users.manage'));
 return {active,admin,super:admin&&isSuperAdmin(user),manager:valid(user?.managerUid)?user.managerUid:''};
}

// Read the current account, not the possibly stale event payload. Order concurrent syncs
// by Firestore read time, including deletion and disable operations.
async function sync(uid:string,viewer?:{uid:string;all:boolean}){
 const snap=await getFirestore().collection('users').doc(uid).get();
 const access=permissions(snap.data());
 if(viewer && uid!==viewer.uid && !viewer.all && access.manager!==viewer.uid)
  throw new HttpsError('permission-denied','Không có quyền');
 const revision=snap.readTime.seconds*1000000+Math.floor(snap.readTime.nanoseconds/1000);
 const result=await database().ref('presenceAccess/'+uid).transaction(current=>{
  if(current?.revision>=revision)return;
  return {...access,revision};
 });
 if(result.committed&&!access.active)await database().ref('status/'+uid+'/connections').remove();
}

export const syncPresenceAccess=onDocumentWritten({document:'users/{uid}',region,retry:true},async e=>{
 const uid=e.params.uid;
 if(!valid(uid))return;
 if(e.data?.before.exists&&e.data.after.exists&&
  JSON.stringify(permissions(e.data.before.data()))===JSON.stringify(permissions(e.data.after.data())))return;
 await sync(uid);
});

// Existing accounts need no migration. Only synchronize missing access on demand.
export const ensurePresenceAccess=onCall({region},async request=>{
 if(!request.auth)throw new HttpsError('unauthenticated','Cần đăng nhập');
 const uid=request.auth.uid,user=await activeUser(uid);
 const ids:unknown[]=request.data?.ids??[uid];
 if(!Array.isArray(ids)||!ids.length||ids.length>50||!ids.every(valid))
  throw new HttpsError('invalid-argument','Danh sách tài khoản không hợp lệ');
 const {admin,super:all}=permissions(user);
 if(!admin&&ids.some(id=>id!==uid))throw new HttpsError('permission-denied','Không có quyền');
 await Promise.all([...new Set(ids)].map(id=>sync(id,{uid,all})));
 return {ok:true};
});

// Maintain a server-only boolean for the Firebase console and other consumers.
// Listen only below connections. No trigger on online/lastSeen and no Firestore IO.
export const summarizeRtdbStatus=onValueWritten({
 region,instance:'haedu-754c5-default-rtdb',ref:'/status/{uid}/connections/{session}',retry:true
},async e=>{
 const uid=e.params.uid;
 if(!valid(uid))return;
 const status=database().ref('status/'+uid);
 await status.transaction(data=>{
  if(!data)return null; // Force a server comparison even on a cold local cache.
  const online=Object.keys(data.connections??{}).length>0;
  return {...data,online};
 });
});
