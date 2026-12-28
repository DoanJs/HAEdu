// Regression: exercise the actual unchanged exportApprovedDocument handler.
// Uses real DOCX templates & Docxtemplater, mocked DB/access and PDF converter.
// Optional CTEDU_EXPORT_TEST_DIR writes the rendered DOCX fixtures for local PDF inspection.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const PizZip=require('pizzip');
const marker='TEACHING_METHOD_MUST_NOT_EXPORT_936741';
const docs=new Map(), calls=[], pdfInputs=[];
class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code;}}
function ref(key){return {id:key.split('/').at(-1),key,collection:name=>col(key+'/'+name),get:async()=>snap(key)}}
function snap(key){const d=docs.get(key);return {id:key.split('/').at(-1),exists:!!d,get:k=>d?.[k],data:()=>structuredClone(d)}}
function col(base){return {doc:id=>ref(base+'/'+id),get:async()=>({docs:[...docs.keys()].filter(k=>k.startsWith(base+'/')&&!k.slice(base.length+1).includes('/')).map(snap)}),add:async v=>calls.push(v)}}
const db={collection:col};
const src=path.resolve(__dirname,'../src');
const source=fs.readFileSync(path.join(src,'exports.ts'),'utf8');
const mod={exports:{}};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,{
  module:mod,exports:mod.exports,__dirname:src,Buffer,FormData,Blob,URL,AbortSignal,Uint8Array,console,
  fetch:async (url,options)=>{
    assert.equal(url,'https://converter.invalid/forms/libreoffice/convert');
    assert.equal(options.method,'POST');assert.equal(options.headers.Authorization,'Bearer test-token');
    assert.equal(options.redirect,'error');
    const file=options.body.get('files');assert.equal(file.name,'document.docx');
    pdfInputs.push(Buffer.from(await file.arrayBuffer()));
    return {ok:true,arrayBuffer:async()=>Buffer.from('%PDF-1.4\n% mocked converter response\n')};
  },
  require(id){
    if(id==='firebase-admin/firestore')return {getFirestore:()=>db,FieldValue:{serverTimestamp:()=> 'mock:serverTimestamp'}};
    if(id==='firebase-functions/v2/https')return {onCall:(_,fn)=>fn,HttpsError};
    if(id==='firebase-functions/params')return {defineSecret:()=>({value:()=> 'https://converter.invalid'})};
    if(id==='google-auth-library')return {GoogleAuth:class{async getIdTokenClient(){return {idTokenProvider:{fetchIdToken:async()=> 'test-token'}}}}};
    if(id==='firebase-functions/logger')return {error:()=>{}};
    if(id==='./parent')return {requirePublishedParent:async()=>{throw Error('Parent portal must not be used in this test')}};
    if(id==='./security/access')return {requirePermission:async(uid,perm,child)=>{assert.equal(uid,'admin');assert.equal(child,'child');calls.push(perm)}};
    return require(id);
  }
});
function parts(bytes){
 const z=new PizZip(bytes);
 return Object.fromEntries(Object.keys(z.files).filter(k=>!z.files[k].dir).sort().map(k=>[k,z.files[k].asNodeBuffer()]));
}
function assertSame(a,b,label){
 const x=parts(a),y=parts(b);
 assert.deepEqual(Object.keys(x),Object.keys(y),label+' ZIP parts');
 for(const k of Object.keys(x))assert(x[k].equals(y[k]),label+' changed part '+k);
}
(async()=>{
 docs.set('children/child',{name:'Trẻ Kiểm thử'});
 docs.set('users/admin',{displayName:'Giáo viên Kiểm thử'});
 const {exportApprovedDocument}=mod.exports;
 for(const kind of ['plans','reports']){
  const root=kind+'/test',items=root+'/versions/1/items/';
  docs.set(root,{childId:'child',month:'2026-12',createdBy:'admin'});
  docs.set(root+'/versions/1',{version:1,itemCount:2,summary:kind==='reports'?'Nhận xét tổng thể':''});
  docs.set(items+'b',{fieldName:'Nhận thức',content:'MỤC TIÊU B',strategy:'CHIẾN LƯỢC B',note:'TỔNG KẾT B',supportLevel:'physical',order:1});
  docs.set(items+'a',{fieldName:'Ngôn ngữ',content:'MỤC TIÊU A',strategy:'CHIẾN LƯỢC A',note:'TỔNG KẾT A',supportLevel:'independent',order:0});
  const send=format=>exportApprovedDocument({auth:{uid:'admin'},data:{kind,id:'test',version:1,format}});
  const oldWord=await send('docx');
  const oldBytes=Buffer.from(oldWord.base64,'base64');
  await send('pdf');const oldPdfInput=pdfInputs.at(-1);
  assertSame(oldBytes,oldPdfInput,kind+' old Word / PDF source');
  docs.set(items+'a',{...docs.get(items+'a'),teachingMethod:marker+'\nCách dạy chi tiết, không được xuất'});
  docs.set(items+'b',{...docs.get(items+'b'),teachingMethod:''});
  const newWord=await send('docx'),newBytes=Buffer.from(newWord.base64,'base64');
  const newPdf=await send('pdf'),newPdfInput=pdfInputs.at(-1);
  assert.equal(newWord.filename,oldWord.filename);
  assert.equal(newPdf.mime,'application/pdf');
  assertSame(oldBytes,newBytes,kind+' Word with vs without teachingMethod');
  assertSame(oldPdfInput,newPdfInput,kind+' PDF source with vs without teachingMethod');
  assertSame(newBytes,newPdfInput,kind+' new Word / PDF source');
  const xml=parts(newBytes)['word/document.xml'].toString('utf8');
  assert(!xml.includes(marker));assert(!xml.includes('Cách dạy chi tiết'));assert(!xml.includes('teachingMethod'));
  for(const content of ['MỤC TIÊU A','MỤC TIÊU B','CHIẾN LƯỢC A','CHIẾN LƯỢC B'])assert(xml.includes(content),kind+' missing '+content);
  assert(xml.indexOf('MỤC TIÊU A')<xml.indexOf('MỤC TIÊU B'),'existing order retained');
  if(kind==='reports')for(const content of ['TỔNG KẾT A','TỔNG KẾT B'])assert(xml.includes(content));
  if(process.env.CTEDU_EXPORT_TEST_DIR){
   const dir=path.resolve(process.env.CTEDU_EXPORT_TEST_DIR);
   fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,kind+'-old.docx'),oldBytes);fs.writeFileSync(path.join(dir,kind+'-new.docx'),newBytes);
  }
  console.log('PASS: '+kind+' actual export callable, real DOCX template, all ZIP parts identical; PDF converter receives identical DOCX.');
 }
 assert.equal(pdfInputs.length,4);
})().catch(e=>{console.error(e);process.exitCode=1});
