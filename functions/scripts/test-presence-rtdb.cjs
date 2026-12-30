const assert=require('node:assert/strict');
const projectId=process.env.GCLOUD_PROJECT='demo-haedu';
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8180';
process.env.FIREBASE_DATABASE_EMULATOR_HOST='127.0.0.1:9000';
const databaseURL=process.env.HAEDU_DATABASE_URL='https://demo-haedu-default-rtdb.firebaseio.com';
require('firebase-admin/app').initializeApp({projectId,databaseURL});
const fs=require('firebase-admin/firestore').getFirestore();
const {ensurePresenceAccess,syncPresenceAccess,summarizeRtdbStatus}=require('../lib/presenceAccess');
const {getDatabase,connectDatabaseEmulator,onDisconnect,ref,push,set,get,update,serverTimestamp,goOffline,onValue}=require('firebase/database');
let count=0;
function client(uid){
 const db=getDatabase(require('firebase/app').initializeApp({projectId,databaseURL},'app'+(++count)));
 connectDatabaseEmulator(db,'127.0.0.1',9000,{mockUserToken:{sub:uid}});
 return db;
}
const call=(uid,ids)=>ensurePresenceAccess.run({auth:{uid},data:{ids}});
async function open(db){
 const base=ref(db,'status/t'),session=push(ref(db,'status/t/connections'));
 await onDisconnect(base).update({['connections/'+session.key]:null,lastSeen:serverTimestamp()});
 await set(session,serverTimestamp());
 return session;
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 for(const uid of ['s','a','b','t','u','locked']){
 const teacher=['t','u','locked'].includes(uid);
 await fs.doc('users/'+uid).set({status:uid==='locked'?'inactive':'active',managerUid:teacher?(uid==='u'?'b':'a'):'s',roleIds:[teacher?'teacher':'admin'],globalPermissions:teacher?[]:uid==='s'?['users.manage','roles.manage']:['users.manage']});
 }
 await call('s');await call('a',['a','t']);await call('b',['b','u']);
 await assert.rejects(call('a',['u']),{code:'permission-denied'});
 await assert.rejects(call('t',['a']),{code:'permission-denied'});
 await assert.rejects(call('locked'),{code:'permission-denied'});
 console.log('Access bootstrap OK');
 const s=client('s'),a=client('a'),b=client('b'),t=client('t'),t2=client('t');
 const first=await open(t),second=await open(t2);
 const summarize=()=>summarizeRtdbStatus.run({params:{uid:'t',session:first.key}});
 await summarize();
 const read=async(db,uid)=>(await get(ref(db,'status/'+uid))).val();
 assert.equal(Object.keys((await read(a,'t')).connections).length,2);
 assert.equal((await read(a,'t')).online,true);
 await assert.rejects(set(ref(t,'status/t/online'),false));
 assert((await read(s,'t')).connections[first.key]>0);
 for(const [db,uid] of [[a,'u'],[b,'t'],[t,'a'],[t,'t']])await assert.rejects(read(db,uid));
 await assert.rejects(get(ref(a,'status')));
 await assert.rejects(set(ref(t,'presenceAccess/t/admin'),true));
 await assert.rejects(set(ref(t,'status/a/lastSeen'),serverTimestamp()));
 await assert.rejects(set(ref(t,'status/t/lastSeen'),123));
 await assert.rejects(set(ref(t,'status/t/other'),true));
 goOffline(t);await sleep(400);await summarize();assert.equal((await read(a,'t')).online,true);
 assert.deepEqual(Object.keys((await read(a,'t')).connections),[second.key]);
 goOffline(t2);await sleep(400);await summarize();assert.equal((await read(a,'t')).online,false);
 const offline=await read(a,'t');assert(!offline.connections&&offline.lastSeen>0);
 const before=await fs.doc('users/t').get();
 await fs.doc('users/t').update({managerUid:'b'});
 const after=await fs.doc('users/t').get();
 await syncPresenceAccess.run({params:{uid:'t'},data:{before,after}});
 await assert.rejects(read(client('a'),'t'));
 assert((await read(b,'t')).lastSeen>0);
 await fs.doc('users/t').update({status:'inactive'});
 await syncPresenceAccess.run({params:{uid:'t'},data:{before:after,after:await fs.doc('users/t').get()}});
 await assert.rejects(open(client('t')));
 console.log('PASS: owner, super admin, separation, multi-device, onDisconnect, transfer, lock');
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
