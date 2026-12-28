// Run from project root: node functions/scripts/test-target-method-flow.cjs
// Tests real callable code using an isolated in-memory Firestore transaction mock.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const docs=new Map(), stamp='mock:serverTimestamp';
let nextId=0;
class HttpsError extends Error {constructor(code,msg){super(msg);this.code=code;}}
const clone=x=>structuredClone(x);
function snapshot(ref){
  const data=clone(docs.get(ref.path));
  return {id:ref.id,ref,exists:data!==undefined,get:k=>data?.[k],data:()=>clone(data)};
}
const db={
  doc(path){return {path,id:path.split('/').at(-1),collection:name=>db.collection(path+'/'+name)}},
  collection(base){return {base,doc:id=>db.doc(base+'/'+(id??'generated-'+(++nextId)))}},
  async runTransaction(fn){
    let writing=false;
    const staged=new Map();
    function checkRead(){assert(!writing,'Firestore requires all reads before writes');}
    function take(ref){
      if(ref.base) return {docs:[...docs.keys()].filter(k=>k.startsWith(ref.base+'/')&&!k.slice(ref.base.length+1).includes('/')).map(k=>snapshot(db.doc(k)))};
      return snapshot(ref);
    }
    function stage(ref,data,mode){
      writing=true;
      const previous=staged.has(ref.path)?staged.get(ref.path):docs.get(ref.path);
      if(mode==='create')assert(previous===undefined,'Cannot create existing document '+ref.path);
      if(mode==='update')assert(previous!==undefined,'Cannot update missing document '+ref.path);
      const next=mode==='delete'?undefined:mode==='merge'||mode==='update'?{...previous,...clone(data)}:clone(data);
      function defined(v){assert.notEqual(v,undefined,'Undefined Firestore field');if(v&&typeof v==='object')Object.values(v).forEach(defined);}
      if(next!==undefined)defined(next);
      staged.set(ref.path,next);
    }
    const result=await fn({
      async get(ref){checkRead();return take(ref)},
      async getAll(...refs){checkRead();return refs.map(take)},
      create:(ref,v)=>stage(ref,v,'create'),
      set:(ref,v,opt)=>stage(ref,v,opt?.merge?'merge':'set'),
      update:(ref,v)=>stage(ref,v,'update'),
      delete:ref=>stage(ref,undefined,'delete')
    });
    for(const [k,v] of staged)v===undefined?docs.delete(k):docs.set(k,v);
    return result;
  }
};
const cache=new Map();
function load(name){
  if(cache.has(name))return cache.get(name);
  const source=fs.readFileSync(path.resolve(__dirname,'../src',name+'.ts'),'utf8');
  const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const mod={exports:{}};
  vm.runInNewContext(outputText,{module:mod,exports:mod.exports,require(id){
    if(id==='firebase-admin/firestore')return {getFirestore:()=>db,FieldValue:{serverTimestamp:()=>stamp}};
    if(id==='firebase-functions/v2/https')return {onCall:(_,fn)=>fn,HttpsError};
    if(id.startsWith('./'))return load(id.slice(2));
    throw Error('Unexpected import '+id);
  }});
  cache.set(name,mod.exports);return mod.exports;
}
(async()=>{
 const {mutateCart}=load('cart'),{reviewTargetContribution}=load('contributions'),{mutatePlan}=load('plans'),{mutateReport}=load('reports');
 const childId='child',cartBase='carts/child/items/',req=(data,uid='admin')=>({auth:{uid},data:{childId,...data}});
 const cart=(data,uid)=>mutateCart(req(data,uid)),review=(data,uid)=>reviewTargetContribution(req(data,uid)),plan=(data,uid)=>mutatePlan(req(data,uid)),report=(data,uid)=>mutateReport(req(data,uid));
 const get=p=>docs.get(p);
 const missing=p=>assert(!Object.hasOwn(get(p),'teachingMethod'),p+' should have no teachingMethod');
 const base={fieldId:'field',level:1,content:'Mục tiêu',strategy:'Chiến lược'};
 const save=(extra={})=>cart({action:'save',...base,...extra});
 docs.set('users/admin',{status:'active',displayName:'Admin',globalPermissions:['carts.write','targets.create','plans.create','plans.update','plans.submit','plans.approve','plans.withdraw','plans.requestRevision','reports.create','reports.update','reports.submit','reports.approve','reports.withdraw','reports.requestRevision']});
 docs.set('users/teacher',{status:'active',globalPermissions:['carts.write']});
 docs.set('users/denied',{status:'active',globalPermissions:[]});
 docs.set('children/child',{centerId:'center'});
 docs.set('fields/field',{name:'Ngôn ngữ',status:'active'});
 docs.set('targets/new',{...base,status:'active',teachingMethod:'Trò chơi – giao tiếp\nBước 2'});
 docs.set('targets/old',{...base,status:'active',content:'Mục tiêu cũ'});
 // Existing document with no new field remains valid; copies retain snapshot.
 await assert.rejects(cart({action:'add',targetIds:['new']},'denied'),e=>e.code==='permission-denied');
 await cart({action:'add',targetIds:['new','old']});
 assert.equal(get(cartBase+'new').teachingMethod,'Trò chơi – giao tiếp\nBước 2');
 missing(cartBase+'old');
 docs.set('targets/new',{...get('targets/new'),teachingMethod:'Đã sửa ngân hàng'});
 await cart({action:'add',targetIds:['new']});
 assert.equal(get(cartBase+'new').teachingMethod,'Trò chơi – giao tiếp\nBước 2');
 // Legacy edit does not clear current value, explicit blank deliberately clears.
 await save({itemId:'new',revision:1,content:'Đã sửa giỏ bằng client cũ'});
 assert.equal(get(cartBase+'new').teachingMethod,'Trò chơi – giao tiếp\nBước 2');
 await assert.rejects(save({itemId:'new',revision:1,teachingMethod:'Không được ghi'}),e=>e.code==='aborted');
 await assert.rejects(save({itemId:'new',revision:2,teachingMethod:null}),e=>e.code==='invalid-argument');
 await assert.rejects(save({itemId:'new',revision:2,teachingMethod:'a'.repeat(8001)}),e=>e.code==='invalid-argument');
 assert.equal(get(cartBase+'new').revision,2);
 await save({itemId:'new',revision:2,teachingMethod:''});
 assert.equal(get(cartBase+'new').teachingMethod,'');
 await save({itemId:'new',revision:3,teachingMethod:' Cách dạy cá nhân hóa '});
 assert.equal(get(cartBase+'new').teachingMethod,'Cách dạy cá nhân hóa');
 assert.equal(get('targets/new').teachingMethod,'Đã sửa ngân hàng');
 // Separate goals, submit proposals, direct contributions.
 await save({content:'Mục tiêu riêng',teachingMethod:'Riêng'});
 let own=[...docs].find(([k,v])=>k.startsWith(cartBase)&&v.content==='Mục tiêu riêng');
 assert.equal(own[1].teachingMethod,'Riêng');
 const proposal=(content)=>[...docs].find(([k,v])=>k.startsWith('targetContributions/')&&v.content===content);
 await cart({action:'save',...base,content:'Đề xuất mới',teachingMethod:'Cách dạy đề xuất',contribution:'propose'},'teacher');
 const [pkey,pdoc]=proposal('Đề xuất mới'),pid=pkey.split('/').at(-1);
 assert.equal(pdoc.teachingMethod,'Cách dạy đề xuất');assert.equal(pdoc.status,'pending');
 await assert.rejects(review({id:pid,action:'approve',...base,content:pdoc.content},'teacher'),e=>e.code==='permission-denied');
 // Legacy reviewer does not send method.
 await review({id:pid,action:'approve',...base,content:pdoc.content});
 assert.equal(get('targets/'+pid).teachingMethod,'Cách dạy đề xuất');
 assert.equal(get(pkey).approvedContent.teachingMethod,'Cách dạy đề xuất');
 await save({content:'Đề xuất sửa',teachingMethod:'Nội dung trước duyệt',contribution:'propose'});
 const [p2]=proposal('Đề xuất sửa'),pid2=p2.split('/').at(-1);
 await review({id:pid2,action:'approve',...base,content:'Đề xuất sửa',teachingMethod:'  Cách dạy sau duyệt  '});
 assert.equal(get('targets/'+pid2).teachingMethod,'Cách dạy sau duyệt');
 assert.equal(get(p2).teachingMethod,'Nội dung trước duyệt');
 assert.equal(get(p2).approvedContent.teachingMethod,'Cách dạy sau duyệt');
 await save({content:'Đề xuất xóa',teachingMethod:'Bỏ khi duyệt',contribution:'propose'});
 const [p3]=proposal('Đề xuất xóa'),pid3=p3.split('/').at(-1);
 await review({id:pid3,action:'approve',...base,content:'Đề xuất xóa',teachingMethod:''});
 assert.equal(get('targets/'+pid3).teachingMethod,'');
 await save({content:'Đề xuất cũ',contribution:'propose'});
 const [p4]=proposal('Đề xuất cũ'),pid4=p4.split('/').at(-1);
 await review({id:pid4,action:'approve',...base,content:'Đề xuất cũ'});
 missing('targets/'+pid4);
 await save({content:'Đề xuất từ chối',contribution:'propose',teachingMethod:'Giữ nguyên'});
 const [p5]=proposal('Đề xuất từ chối'),pid5=p5.split('/').at(-1);
 await assert.rejects(review({id:pid5,action:'approve',...base,teachingMethod:123}),e=>e.code==='invalid-argument');
 assert.equal(get(p5).status,'pending');
 await review({id:pid5,action:'reject',note:'Không phù hợp'});
 assert.equal(get(p5).teachingMethod,'Giữ nguyên');assert.equal(get(p5).status,'rejected');assert(!docs.has('targets/'+pid5));
 await assert.rejects(cart({action:'save',...base,contribution:'direct',teachingMethod:'Không quyền'},'teacher'),e=>e.code==='permission-denied');
 await save({content:'Đóng góp thẳng',teachingMethod:'Tương tác trực tiếp',contribution:'direct'});
 const [pd,dir]=proposal('Đóng góp thẳng');
 assert.equal(dir.status,'approved');assert.equal(dir.teachingMethod,'Tương tác trực tiếp');assert.equal(get('targets/'+dir.targetId).teachingMethod,'Tương tác trực tiếp');
 // Plans use copied cart snapshots for create and append. Legacy item stays absent.
 const {planId}=await plan({action:'create',month:'2026-12',itemIds:['new','old']});
 const root='plans/'+planId;
 assert.equal(get(root+'/items/new').teachingMethod,'Cách dạy cá nhân hóa');missing(root+'/items/old');
 await save({itemId:'new',revision:4,teachingMethod:'Thay đổi giỏ sau khi lập KH'});
 assert.equal(get(root+'/items/new').teachingMethod,'Cách dạy cá nhân hóa');
 const ownId=own[0].split('/').at(-1);
 await plan({action:'append',planId,revision:1,itemIds:['new',ownId]});
 assert.equal(get(root+'/items/'+ownId).teachingMethod,'Riêng');
 assert.equal(get(root+'/items/new').teachingMethod,'Cách dạy cá nhân hóa');
 const items=['new','old',ownId].map(id=>({id,supportLevel:'independent',teachingMethod:'Không nhận trường này khi sửa KH'}));
 await plan({action:'save',planId,revision:2,items});
 assert.equal(get(root+'/items/new').supportLevel,'independent');
 assert.equal(get(root+'/items/new').teachingMethod,'Cách dạy cá nhân hóa');missing(root+'/items/old');
 await plan({action:'submit',planId,revision:3});
 await plan({action:'approve',planId,revision:4});
 assert.equal(get(root+'/versions/1/items/new').teachingMethod,'Cách dạy cá nhân hóa');
 assert.equal(get(root+'/versions/1/items/'+ownId).teachingMethod,'Riêng');missing(root+'/versions/1/items/old');
 await plan({action:'reopen',planId,revision:5});
 assert.equal(get(root).version,2);
 assert.equal(get(root+'/versions/1/items/new').teachingMethod,'Cách dạy cá nhân hóa');
 assert.equal(get(root+'/items/new').teachingMethod,'Cách dạy cá nhân hóa');
 // Reports clone the approved plan version, not the reopened working plan or bank/cart.
 await assert.rejects(report({action:'create',planId},'denied'),e=>e.code==='permission-denied');
 const {reportId}=await report({action:'create',planId});
 const rr='reports/'+reportId;
 assert.equal(get(rr).planVersion,1);
 assert.equal(get(rr+'/items/new').teachingMethod,'Cách dạy cá nhân hóa');
 assert.equal(get(rr+'/items/'+ownId).teachingMethod,'Riêng');missing(rr+'/items/old');
 assert.equal(get(rr+'/items/new').note,'');
 await assert.rejects(report({action:'create',planId}),e=>e.code==='already-exists');
 await assert.rejects(report({action:'submit',reportId,revision:1}),e=>e.code==='failed-precondition');
 const notes=['new','old',ownId].map(id=>({id,note:'Tổng kết '+id,teachingMethod:'Không được sửa từ Báo cáo'}));
 await report({action:'save',reportId,revision:1,items:notes,summary:'Nhận xét'});
 assert.equal(get(rr+'/items/new').note,'Tổng kết new');
 assert.equal(get(rr+'/items/new').teachingMethod,'Cách dạy cá nhân hóa');missing(rr+'/items/old');
 await assert.rejects(report({action:'save',reportId,revision:1,items:notes}),e=>e.code==='aborted');
 await report({action:'submit',reportId,revision:2});
 await report({action:'requestRevision',reportId,revision:3,note:'Kiểm tra lại'});
 assert.equal(get(rr+'/items/new').teachingMethod,'Cách dạy cá nhân hóa');
 await report({action:'save',reportId,revision:4,items:notes,summary:'Nhận xét sửa'});
 await report({action:'submit',reportId,revision:5});
 await report({action:'approve',reportId,revision:6});
 assert.equal(get(rr+'/versions/1/items/new').teachingMethod,'Cách dạy cá nhân hóa');
 assert.equal(get(rr+'/versions/1/items/'+ownId).teachingMethod,'Riêng');missing(rr+'/versions/1/items/old');
 await report({action:'reopen',reportId,revision:7});
 assert.equal(get(rr).version,2);
 await report({action:'save',reportId,revision:8,items:notes.map(v=>({...v,note:'V2 '+v.note})),summary:'V2'});
 await report({action:'submit',reportId,revision:9});
 await report({action:'approve',reportId,revision:10});
 assert.equal(get(rr+'/versions/1/items/new').note,'Tổng kết new');
 assert.equal(get(rr+'/versions/2/items/new').note,'V2 Tổng kết new');
 assert.equal(get(rr+'/versions/2/items/new').teachingMethod,'Cách dạy cá nhân hóa');missing(rr+'/versions/2/items/old');
 // Old approved plan with explicitly blank field stays blank, not an inferred bank value.
 const legacyPlan='plans/child_2026-11';
 docs.set(legacyPlan,{childId,month:'2026-11',version:1,status:'approved',latestApprovedVersion:1});
 docs.set(legacyPlan+'/versions/1',{version:1,itemCount:2});
 docs.set(legacyPlan+'/versions/1/items/a',{...base,order:0,supportLevel:'independent',teachingMethod:''});
 docs.set(legacyPlan+'/versions/1/items/b',{...base,order:1,supportLevel:'physical'});
 const legacyReport=await report({action:'create',planId:'child_2026-11'});
 const legacyRoot='reports/'+legacyReport.reportId;
 assert.equal(get(legacyRoot+'/items/a').teachingMethod,'');missing(legacyRoot+'/items/b');
 console.log('PASS: cart, proposals, permissions, legacy/revision protection, plan and report create/save/submit/approve/reopen; immutable plan/report snapshots including blank/missing teachingMethod.');
})().catch(e=>{console.error(e);process.exitCode=1});
