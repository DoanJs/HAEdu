// Dry run unless explicitly confirmed. Only missing metadata is added.
const assert=require('node:assert/strict');
const projectId='haedu-754c5';
function plan({users,children,childMemberships,assessments,auditLogs,grants}){
 const changes=[],issues=[],admins=new Set(users.filter(u=>u.roleIds?.includes('admin')).map(u=>u.id));
 const owners=new Map(children.map(c=>[c.id,c.createdBy])),managers=new Map();
 const issue=(x,label)=>issues.push([x.ref.path,label]);
 function add(x,key,uid){
  if(x[key]===uid)return;
  if(x[key]!==undefined)return issue(x,'conflicting '+key);
  changes.push({ref:x.ref,version:x.version,key,uid});
 }
 for(const c of children)if(!admins.has(c.createdBy))issue(c,'check createdBy manually');
 for(const u of users){
  const ids=new Set(auditLogs.filter(a=>a.userId===u.id).map(a=>a.actorId));
  if(u.managerUid)ids.add(u.managerUid);
  if(admins.has(u.id)&&!ids.size)continue;
  const [uid]=ids;
  if(ids.size!==1||!admins.has(uid)||uid===u.id){issue(u,'verify managerUid');continue}
  managers.set(u.id,uid);add(u,'managerUid',uid);
 }
 for(const m of childMemberships){
  const uid=owners.get(m.childId);
  if(!admins.has(uid)||uid!==managers.get(m.userId)||admins.has(m.userId)){issue(m,'review membership');continue}
  add(m,'ownerUid',uid);
 }
 for(const g of grants){
  if(g.status!=='active')continue;
  const uid=g.ref.parent.parent.id;
  if(admins.has(uid)||!managers.has(uid)||managers.get(uid)!==owners.get(g.id)||!childMemberships.some(m=>m.childId===g.id&&m.userId===uid&&m.status==='active'))issue(g,'review active grant');
 }
 for(const a of assessments){
  if(a.childId&&a.ownerUid&&a.ownerUid===owners.get(a.childId)&&admins.has(a.ownerUid)&&admins.has(a.createdBy))continue;
  if(!admins.has(a.createdBy)||(a.childId&&owners.get(a.childId)!==a.createdBy)){issue(a,'verify assessment creator and child');continue}
  add(a,'ownerUid',a.createdBy);
 }
 return {issues,changes};
}
module.exports=plan;
if(require.main===module)(async()=>{
 const args=process.argv.slice(2);
 assert.ok(!args.length||args.join(' ')==='--apply '+projectId);
 assert.ok(!process.env.FIRESTORE_EMULATOR_HOST);
 require('firebase-admin/app').initializeApp({projectId});
 const db=require('firebase-admin/firestore').getFirestore();
 const read=async(q,...fields)=>(await q.select(...fields).get()).docs.map(x=>({...x.data(),id:x.id,ref:x.ref,version:x.updateTime}));
 const data={
  users:await read(db.collection('users'),'roleIds','managerUid'),
  children:await read(db.collection('children'),'createdBy'),
  childMemberships:await read(db.collection('childMemberships'),'ownerUid','childId','userId','status'),
  assessments:await read(db.collection('assessments'),'childId','createdBy','ownerUid'),
  auditLogs:await read(db.collection('auditLogs').where('action','in',['users.create','users.register']),'actorId','userId'),
  grants:await read(db.collectionGroup('childGrants'),'status')
 };
 const {issues,changes}=plan(data);
 console.log('Issues',issues.length,'Changes',changes.length);
 for(const item of issues)console.log(...item);
 for(const x of changes)console.log(x.ref.path,x.key,x.uid);
 if(issues.length){process.exitCode=2;return}
 if(!args.length)return;
 for(let i=0;i<changes.length;i+=300){
  const b=db.batch();
  for(const x of changes.slice(i,i+300))b.update(x.ref,{[x.key]:x.uid},{lastUpdateTime:x.version});
  await b.commit();
 }
 console.log('Done');
})().catch(e=>{console.error(e.message);process.exitCode=1});
