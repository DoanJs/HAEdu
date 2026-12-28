// Run from project root: node functions/scripts/test-target-method.cjs
// Exercise real callable handlers against in-memory Firestore, never production.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const dir = path.resolve(__dirname, '../src');
const docs = new Map();
const stamp = 'mock:serverTimestamp';
let nextId = 0;
class HttpsError extends Error { constructor(code, msg){super(msg);this.code=code;} }
const snap = ref => ({id:ref.id, ref, exists:docs.has(ref.path), get:k=>docs.get(ref.path)?.[k], data:()=>docs.get(ref.path)});
const db = {
  doc(path){return {path,id:path.split('/').at(-1)}},
  collection(base){return {
    doc(id){return db.doc(base+'/'+(id?? 'generated-'+(++nextId)))},
    where(field, op, value){assert.equal(op,'==');return {base,field,value,select(){return this}}},
  }},
  async runTransaction(fn){
    const writes=[];
    const result=await fn({
      async get(ref){
        if(ref.base){
          return {docs:[...docs].filter(([k,v])=>k.startsWith(ref.base+'/')&&v[ref.field]===ref.value).map(([k])=>snap(db.doc(k)))};
        }
        return snap(ref);
      },
      set(ref,data,options){writes.push(()=>docs.set(ref.path,options?.merge?{...docs.get(ref.path),...data}:data))},
      create(ref,data){writes.push(()=>{assert(!docs.has(ref.path),'create cannot replace');docs.set(ref.path,data)})},
    });
    writes.forEach(write=>write());
    return result;
  },
};
const cache=new Map();
function load(name){
  if(cache.has(name))return cache.get(name);
  const source=fs.readFileSync(path.join(dir,name+'.ts'),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const mod={exports:{}};
  vm.runInNewContext(compiled.outputText,{exports:mod.exports,module:mod,Buffer,require(id){
    if(id==='firebase-admin/firestore')return {getFirestore:()=>db,FieldValue:{serverTimestamp:()=>stamp}};
    if(id==='firebase-functions/v2/https')return {onCall:(_,fn)=>fn,HttpsError};
    if(id.startsWith('./'))return load(id.slice(2));
    throw Error('Unexpected import '+id);
  }});
  cache.set(name,mod.exports);
  return mod.exports;
}
(async()=>{
 const {saveBankEntry}=load('targets');
 const {importTargetBankBatch}=load('targetImport');
 const uid='admin';
 docs.set('users/admin',{status:'active',roleIds:['admin'],globalPermissions:['targets.read','targets.create','targets.update','targets.archive']});
 docs.set('users/teacher',{status:'active',roleIds:['teacher'],globalPermissions:['targets.read']});
 docs.set('fields/field',{status:'active'});
 const base={kind:'targets',fieldId:'field',level:1,content:'Mục tiêu có sẵn',strategy:'Chiến lược',status:'active'};
 const req=data=>({auth:{uid},data});
 docs.set('targets/old',{...base,createdBy:'owner-old',createdAt:'old-time',updatedBy:'owner-old',updatedAt:'old-time',teachingMethod:'Cách dạy cũ'});
 // Edit using old frontend: omitted field does not erase existing new content.
 await saveBankEntry(req({...base,id:'old',strategy:'Đã sửa bằng client cũ'}));
 assert.equal(docs.get('targets/old').teachingMethod,'Cách dạy cũ');
 assert.equal(docs.get('targets/old').createdAt,'old-time');
 await saveBankEntry(req({...base,id:'old',teachingMethod:' Cách dạy mới\nBước 2 '}));
 assert.equal(docs.get('targets/old').teachingMethod,'Cách dạy mới\nBước 2');
 await saveBankEntry(req({...base,id:'old',teachingMethod:''}));
 assert.equal(docs.get('targets/old').teachingMethod,'');
 await assert.rejects(saveBankEntry(req({...base,id:'old',teachingMethod:null})),e=>e.code==='invalid-argument');
 const created=await saveBankEntry(req({...base,content:'Mục tiêu tạo tay',teachingMethod:'Dạy qua trò chơi'}));
 const newDoc=docs.get('targets/'+created.id);
 assert.equal(newDoc.teachingMethod,'Dạy qua trò chơi');
 assert.equal(newDoc.createdAt,stamp);assert.equal(newDoc.createdBy,uid);assert.equal(newDoc.updatedBy,uid);
 const {created:n,skipped}=await importTargetBankBatch(req({fieldId:'field',rows:[
   {level:1,content:'Mục tiêu có sẵn',strategy:'Không được thay',teachingMethod:'Không được ghi đè'},
   {level:1,content:'Mục tiêu từ Excel',strategy:'Chiến lược',teachingMethod:'  Trò chơi – giao tiếp  '},
   {level:2,content:'Mục tiêu V2',strategy:'Excel cũ'}
 ]}));
 assert.equal(n,2);assert.equal(skipped,1);
 assert.equal(docs.get('targets/old').teachingMethod,'');
 const imported=[...docs.entries()].filter(([key])=>key.startsWith('targets/')).map(([,v])=>v);
 const v3=imported.find(x=>x.content==='Mục tiêu từ Excel');
 assert.equal(v3.teachingMethod,'Trò chơi – giao tiếp');
 assert.equal(v3.status,'active');assert.equal(v3.updatedAt,stamp);assert.equal(v3.createdBy,uid);
 assert.equal(imported.find(x=>x.content==='Mục tiêu V2').teachingMethod,undefined);
 await assert.rejects(importTargetBankBatch({auth:{uid:'teacher'},data:{fieldId:'field',rows:[{level:1,content:'Thử',strategy:'',teachingMethod:''}]}}),e=>e.code==='permission-denied');
 console.log('PASS: saveBankEntry/importTargetBankBatch actual handlers (mock Firestore), legacy preservation, new field, clear, validation, permissions, duplicate skip and metadata.');
})().catch(err=>{console.error(err);process.exitCode=1});
