// Isolated test doubles: no Firebase credentials, reads or writes.
const assert=require('node:assert/strict');
const records=new Map(),perms=require('../lib/security/permissions').defaultRoles.admin;
records.set('users/s',{roleIds:['admin'],status:'active',globalPermissions:perms});
let n=0;
const doc=path=>({path,id:path.split('/').pop(),collection:k=>collection(path+'/'+k),get:async()=>{
 const data=records.get(path);
 return {ref:doc(path),id:path.split('/').pop(),get:k=>data?.[k],data:()=>data,exists:!!data};
}});
const collection=path=>({doc:(id='id'+(++n))=>doc(path+'/'+id),where(field,eq,value){
 assert.equal(field,'createdBy');assert.equal(eq,'==');
 let cursor='',limit;
 return {orderBy(){return this},limit(v){limit=v;return this},startAfter(c){cursor=c;return this},async get(){
 const keys=[...records.keys()].filter(k=>k.split('/').length===2&&k.startsWith(path+'/')&&records.get(k)[field]===value&&k>path+'/'+cursor).sort().slice(0,limit);
 return {size:keys.length,docs:await Promise.all(keys.map(k=>doc(k).get()))};
 }};
}});
const set=(ref,data)=>records.set(ref.path,{...records.get(ref.path),...data});
require('firebase-admin/firestore').getFirestore=()=>({doc,collection,runTransaction:fn=>fn({get:r=>r.get(),set,update:set,create:set})});
require('firebase-admin/auth').getAuth=()=>({createUser:async()=>({uid:'a'})});
const accounts=require('../lib/administration').manageAccount,child=require('../lib/children').saveChild;
const call=(api,uid,data)=>api.run({auth:{uid},data});
const create={action:'create',role:'admin',email:'test@example.org',password:'test-only',fullName:'Admin A'};
const sync={action:'syncExportCenter',uid:'a',exportCenterId:'haAn'};
const input={name:'Test',status:'active',service:{mode:'individual',billingMode:'hourly',dailyMinutes:60,fee:0,effectiveFrom:'2025-01-01'}};
(async()=>{
 await assert.rejects(call(accounts,'s',create),{code:'failed-precondition'});
 await call(accounts,'s',{...create,exportCenterId:'haAn'});
 assert.equal(records.get('users/a').exportCenterId,'haAn');
 await assert.rejects(call(accounts,'a',sync),{code:'permission-denied'});
 const edit={action:'edit',uid:'a',fullName:'Admin A',exportCenterId:'mamXanh'};
 await assert.rejects(call(accounts,'a',edit),{code:'permission-denied'});
 await assert.rejects(call(child,'a',{...input,exportCenterId:'mamXanh'}),{code:'permission-denied'});
 await assert.rejects(call(child,'s',input),{code:'failed-precondition'});
 const a=await call(child,'a',input),s=await call(child,'s',{...input,exportCenterId:'mamXanh'});
 assert.equal(records.get('children/'+s.id).exportCenterId,'mamXanh');
 assert.equal(records.get('children/'+a.id).exportCenterId,'haAn');
 for(let i=0;i<204;i++)records.set('children/test'+i,{createdBy:'a'});
 records.set('children/b',{createdBy:'b'});
 records.set('children/override',{createdBy:'a',exportCenterId:'mamXanh'});
 async function run(){let cursor,count=0;do{const res=await call(accounts,'s',{...sync,cursor});cursor=res.cursor;count+=res.count}while(cursor);return count;}
 assert.equal(await run(),204);assert.equal(await run(),0);
 assert.equal(records.get('children/b').exportCenterId,undefined);
 assert.equal(records.get('children/override').exportCenterId,'mamXanh');
 await call(accounts,'s',edit);
 await assert.rejects(call(accounts,'s',sync),{code:'aborted'});
 const next=await call(child,'a',input);
 assert.equal(records.get('children/'+next.id).exportCenterId,'mamXanh');
 assert.equal(records.get('children/'+a.id).exportCenterId,'haAn');
 await call(child,'s',{id:a.id,name:'Test',status:'active',exportCenterId:'mamXanh'});
 assert.equal(records.get('children/'+a.id).createdBy,'a');
 assert.equal(records.get('children/'+a.id).exportCenterId,'mamXanh');
 console.log('PASS: create, edit, permissions, paging, repeat sync, preserved assignments');
})().catch(e=>{console.error(e);process.exitCode=1});
