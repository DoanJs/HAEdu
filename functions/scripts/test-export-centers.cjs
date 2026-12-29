// Run after npm run build. Fake Firestore and capture the actual DOCX sent to PDF conversion.
const assert=require('node:assert/strict'),Zip=require('pizzip');
const {selectTemplate}=require('../lib/exportTemplates');
for(const value of [undefined,null,"","main","constructor",["haAn"]])assert.throws(()=>selectTemplate(value,"plans"),{code:"failed-precondition"});
const perms=['children.read','plans.update','reports.update','plans.exportWord','reports.exportWord','plans.exportPdf','reports.exportPdf'];
const records={'children/c':{centerId:'main',name:'Trẻ mẫu'},'users/t':{status:'active',roleIds:['teacher']},'users/t/childGrants/c':{status:'active',permissions:perms}};
for(const uid of ['a','b','s'])records['users/'+uid]={status:'active',roleIds:['admin'],globalPermissions:uid==='s'?[...perms,'roles.manage']:perms};
const snap=(path,data)=>({id:path.split('/').pop(),exists:!!data,get:k=>data?.[k],data:()=>data});
const doc=path=>({get:async()=>snap(path,records[path]),collection:k=>collection(path+'/'+k)});
const collection=path=>({doc:id=>doc(path+'/'+id),add:async()=>{},get:async()=>({docs:[snap('1',{content:'Mục tiêu thử'})]})});
require('firebase-admin/firestore').getFirestore=()=>({doc,collection});
process.env.GOTENBERG_URL='https://mock.invalid';
require('google-auth-library').GoogleAuth.prototype.getIdTokenClient=async()=>({idTokenProvider:{fetchIdToken:async()=>'mock'}});
let sent;
global.fetch=async(_,opts)=>{sent=Buffer.from(await opts.body.get('files').arrayBuffer());return new Response('%PDF-mock')};
const fn=require('../lib/exports').exportApprovedDocument;
(async()=>{
 for(const kind of ['plans','reports']){
  records[kind+'/d']={childId:'c',month:'2026-12',createdBy:'t'};
  records[kind+'/d/versions/1']={version:1,itemCount:1};
  for(const owner of ['a','b']){
   records['children/c'].createdBy=owner; records['children/c'].exportCenterId=owner==='a'?'haAn':'mamXanh';
   const run=(uid,format)=>fn.run({auth:{uid},data:{kind,id:'d',version:1,format,centerId:'fake',template:'fake.docx'}});
   await assert.rejects(run(owner==='a'?'b':'a','docx'),{code:'permission-denied'});
   for(const uid of [owner,'s','t'])for(const format of ['docx','pdf']){
    sent=null;
    const res=await run(uid,format);
    const bytes=format==='pdf'?sent:Buffer.from(res.base64,'base64');
    assert.ok(bytes);
    const xml=new Zip(bytes).file('word/document.xml').asText();
    assert.ok(xml.includes(owner==='a'?'HẠ AN':'MẦM XANH'));
    assert.ok(xml.includes(kind==='plans'?'KẾ HOẠCH':'BÁO CÁO'));
    assert.ok(xml.includes('Mục tiêu thử'));
   }
  }
 }
 console.log('PASS: 24 exports, cross-owner denial, invalid centers');
})().catch(e=>{console.error(e);process.exitCode=1});
