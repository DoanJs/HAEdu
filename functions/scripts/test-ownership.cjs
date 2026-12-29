const assert=require('node:assert/strict');
const {initializeApp}=require('firebase/app'),f=require('firebase/firestore');
const projectId='demo-haedu',host='127.0.0.1',port=8180;
process.env.FIRESTORE_EMULATOR_HOST=host+':'+port;
process.env.GCLOUD_PROJECT=projectId;
const fn=require('../lib/index.js');
const db=require('firebase-admin/firestore').getFirestore();
const {defaultRoles}=require('../lib/security/permissions.js');
const client=uid=>{
 const d=f.getFirestore(initializeApp({projectId,apiKey:'local'},uid));
 f.connectFirestoreEmulator(d,host,port,{mockUserToken:{sub:uid,user_id:uid}});return d;
};
const run=(name,uid,data)=>fn[name].run({auth:{uid,token:{}},data});
let count=0;
async function deny(p){await assert.rejects(p,e=>['permission-denied','not-found','failed-precondition'].includes(e.code));count++}
async function test(){
 const a=client('A'),b=client('B'),t=client('T');
 const seed={
 'users/S':{roleIds:['admin'],globalPermissions:defaultRoles.admin,status:'active'},
 'users/A':{roleIds:['admin'],globalPermissions:defaultRoles.admin.filter(p=>p!=='roles.manage'),status:'active'},
 'users/B':{roleIds:['admin'],globalPermissions:defaultRoles.admin.filter(x=>x!=='roles.manage'),status:'active',managerUid:'A'},
 'users/T':{roleIds:['teacher'],globalPermissions:[],status:'active',managerUid:'A'},
 'users/U':{roleIds:['teacher'],globalPermissions:[],status:'active',managerUid:'B'},
 'children/one':{createdBy:'A',centerId:'main',name:'One'},'children/two':{createdBy:'B',centerId:'main',name:'Two'},'children/missing':{centerId:'main'},
 'plans/p':{childId:'two'},'reports/r':{childId:'two'},'carts/two/items/i':{id:'i'},'assessments/q':{ownerUid:'B',createdAt:new Date(),childId:'two',status:'draft'},'assessments/q/versions/1':{version:1},
 'users/A/childGrants/two':{status:'active',permissions:defaultRoles.teacher},
 'childMemberships/two:U':{ownerUid:'B',childId:'two',userId:'U'}
 };
 await Promise.all(Object.entries(seed).map(([k,v])=>db.doc(k).set(v)));
 const read=(d,path)=>f.getDoc(f.doc(d,path)),list=(d,path,...args)=>f.getDocs(f.query(f.collection(d,path),...args));
 const s=client('S');
 assert.deepEqual((await list(s,'children')).docs.map(x=>x.id).sort(),['missing','one','two']);
 assert.deepEqual((await list(s,'users')).docs.map(x=>x.id).sort(),['A','B','S','T','U']);
 assert.equal((await list(s,'childMemberships')).size,1);
 for(const path of ['children/one','children/two','children/missing','users/U','users/A','plans/p','reports/r','carts/two/items/i','childMemberships/two:U'])assert.ok((await read(s,path)).exists());
 await run('getChildServiceHistory','S',{childId:'two'});
 assert.equal((await run('getAssessmentEditorOptions','S',{})).teachers.length,2);
 assert.equal((await run('listAssessmentFoundation','S',{})).rows.length,1);
 assert.equal((await run('getAssessmentVersion','S',{id:'q',version:1})).version,1);
 await run('getDocumentPeople','S',{kind:'plans',childId:'two',ids:['p']});
 const get=async path=>(await db.doc(path).get()).data();
 for(const [uid,managerUid] of [['T','A'],['U','B']]){
  await run('manageAccount','S',{uid,action:'edit',fullName:'Teacher '+uid});
  assert.equal((await get('users/'+uid)).fullName,'Teacher '+uid);
  for(const status of ['inactive','active']){
   await run('manageAccount','S',{uid,action:'status',status});
   assert.equal((await get('users/'+uid)).status,status);
  }
  assert.equal((await get('users/'+uid)).managerUid,managerUid);
 }
 for(const enabled of [false,true]){
  await run('manageAccount','S',{uid:'B',action:'adminAccess',enabled});
  const account=await get('users/B');
  assert.equal(account.status,enabled?'active':'inactive');
  assert.equal(account.globalPermissions.includes('roles.manage'),false);
 }
 await deny(run('manageAccount','S',{uid:'S',action:'adminAccess',enabled:false}));
 await deny(run('manageAccount','A',{uid:'S',action:'edit',fullName:'Invalid'}));
 await deny(run('manageAccount','A',{uid:'U',action:'edit',fullName:'Invalid'}));
 await run('saveChild','S',{id:'two',name:'Edited',createdBy:'S',status:'active',service:{mode:'individual',dailyMinutes:60,billingMode:'hourly',fee:0,effectiveFrom:'2025-01-01'}});
 assert.equal((await get('children/two')).createdBy,'B');
 assert.equal((await get('children/two')).name,'Edited');
 for(const enabled of [false,true]){
  await run('setChildMembership','S',{childId:'two',userId:'U',enabled,relationship:'teacher'});
  assert.equal((await get('childMemberships/two:U')).ownerUid,'B');
  assert.equal((await db.doc('users/U/childGrants/two').get()).exists,enabled);
 }
 await deny(run('setChildMembership','S',{childId:'two',userId:'T',enabled:true,relationship:'teacher'}));
 await db.doc('plans/p').update({revision:1,version:1,status:'pending'});
 await run('mutatePlan','S',{childId:'two',action:'requestRevision',planId:'p',revision:1,note:'Test'});
 assert.equal((await get('plans/p')).status,'revision_required');
 assert.ok((await run('getAdminAudit','S',{})).rows.length>0);
 await deny(list(a,'users'));await deny(list(t,'users'));await deny(read(b,'users/T'));
 await deny(list(s,'users/A/ownedNotifications'));
 for(const [d,uid,id,other] of [[a,'A','one','two'],[b,'B','two','one']]){
 assert.equal((await read(d,'children/'+id)).exists(),true);
 assert.deepEqual((await list(d,'children',f.where('createdBy','==',uid))).docs.map(x=>x.id),[id]);
 await deny(list(d,'children'));await deny(read(d,'children/'+other));await deny(read(d,'children/missing'));
 await deny(run('getChildServiceHistory',uid,{childId:other}));await deny(run('saveChild',uid,{id:other,name:'Test',status:'active'}));
 }
 assert.deepEqual((await list(a,'users',f.or(f.where('managerUid','==','A'),f.where(f.documentId(),'==','A')))).docs.map(x=>x.id).sort(),['A','B','T']);
 await deny(read(a,'plans/p'));await deny(read(a,'reports/r'));await deny(read(a,'carts/two/items/i'));
 await deny(read(a,'childMemberships/two:U'));await deny(run('getAssessmentDraft','A',{id:'q'}));
 await deny(run('setChildMembership','A',{childId:'one',userId:'U',relationship:'teacher',enabled:true}));
 await run('setChildMembership','A',{childId:'one',userId:'T',relationship:'teacher',enabled:true});
 assert.ok((await read(t,'children/one')).exists());await deny(read(t,'children/two'));
 assert.equal((await list(b,'plans',f.where('childId','==','two'))).size,1);
 assert.equal((await run('getAssessmentEditorOptions','A',{})).children[0].id,'one');
 await deny(run('generateFeeReceipts','A',{}));
 const created=await run('saveChild','A',{name:'Test',status:'active',createdBy:'B',service:{mode:'individual',dailyMinutes:60,billingMode:'hourly',fee:0,effectiveFrom:'2025-01-01'}});
 const row=db.doc('children/'+created.id);
 assert.equal((await row.get()).get('createdBy'),'A');
 await run('saveChild','A',{id:created.id,name:'Changed',status:'active',createdBy:'B'});
 assert.equal((await row.get()).get('createdBy'),'A');
 await deny(read(b,'children/'+created.id));
 await deny(run('manageAccount','A',{uid:'U',action:'status',status:'inactive'}));
 await deny(run('getAssessmentVersion','A',{id:'q',version:1}));
 await deny(run('mutateCart','A',{childId:'two',action:'clear'}));
 await deny(run('mutatePlan','A',{childId:'two',action:'create',month:'2026-12'}));
 await deny(run('mutateReport','A',{childId:'two',action:'create',planId:'p'}));
 await fn.notifyPlan.run({id:'evt',params:{id:'plan1'},time:new Date().toISOString(),data:{before:{data:()=>({status:'draft'})},after:{data:()=>({childId:'one',updatedBy:'T',status:'pending'})}}});
 assert.equal((await list(a,'users/A/ownedNotifications')).size,1);
 assert.equal((await list(b,'users/B/ownedNotifications')).size,0);
 await deny(list(b,'users/A/ownedNotifications'));
 await deny(list(a,'users/A/notifications'));
 await deny(list(a,'childMemberships'));
 assert.equal((await list(a,'childMemberships',f.where('ownerUid','==','A'))).size,1);
 await db.doc('users/S').update({globalPermissions:defaultRoles.admin.filter(p=>p!=='roles.manage')});
 await deny(list(s,'users'));await deny(list(s,'children'));await deny(run('getChildServiceHistory','S',{childId:'two'}));
 await deny(run('manageAccount','S',{uid:'U',action:'status',status:'inactive'}));
 await db.doc('users/S').update({globalPermissions:defaultRoles.admin});
 console.log('PASS',count,'denials, own reads, filters, assignment, assessment, teacher rights');
}
f.setLogLevel('silent');test().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
