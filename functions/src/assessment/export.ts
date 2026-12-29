import {onCall,HttpsError} from 'firebase-functions/v2/https';
import {defineSecret} from 'firebase-functions/params';
import {getFirestore} from 'firebase-admin/firestore';
import {GoogleAuth} from 'google-auth-library';
import {Packer} from 'docx';
import {assessmentWord} from './assessmentWord';
import {activeUser} from '../security/access';
const converter=defineSecret('GOTENBERG_URL');
const auth=new GoogleAuth();
const mimeWord='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const str=(v:unknown)=>String(v??'');
export const exportAssessmentDocument=onCall({region:'asia-southeast1',timeoutSeconds:120,memory:'512MiB',secrets:[converter]},async r=>{
 if(!r.auth)throw new HttpsError('unauthenticated','Cần đăng nhập');
 const u=await activeUser(r.auth.uid);if(!u.roleIds?.includes('admin')||!u.globalPermissions?.includes('users.manage'))throw new HttpsError('permission-denied','Chỉ quản trị viên');
 const {id,version,format}=r.data??{};if(typeof id!=='string'||! /^[\w-]{1,128}$/.test(id)||!Number.isSafeInteger(version)||version<1||!['docx','pdf'].includes(format))throw new HttpsError('invalid-argument','Yêu cầu không hợp lệ');
 const parent=await getFirestore().collection('assessments').doc(id).get();if(!parent.exists||(parent.get('ownerUid')!==r.auth.uid&&!u.globalPermissions?.includes('roles.manage')))throw new HttpsError('permission-denied','Không có quyền');const snap=await getFirestore().collection('assessments').doc(id).collection('versions').doc(String(version)).get();const d=snap.data();if(!d||d.status!=='completed'||d.version!==version)throw new HttpsError('not-found','Không tìm thấy phiên bản chính thức');
 const c=d.childSnapshot??{};
 const owner=parent.get('ownerUid');
 const db=getFirestore();
 const linked=d.childId?await db.collection('children').doc(d.childId).get():undefined;
 let center=linked?.get('exportCenterId');
 if(!center&&owner)center=owner===r.auth.uid?u.exportCenterId:(await db.collection('users').doc(owner).get()).get('exportCenterId');
 if(!center&&u.globalPermissions?.includes('roles.manage')){
  if(!r.data?.exportCenterId)throw new HttpsError('failed-precondition','Chọn cơ sở để xuất phiếu này.',{chooseCenter:true});
  center=r.data.exportCenterId;
 }
 const doc=assessmentWord(d,version,center);
 let bytes=await Packer.toBuffer(doc);
 if(format==='pdf'){try{const url=converter.value().trim().replace(/\/+$/,'');if(!url.startsWith('https://'))throw Error('HTTPS required');const audience=new URL(url).origin;const client=await auth.getIdTokenClient(audience);const token=await client.idTokenProvider.fetchIdToken(audience);const form=new FormData();form.append('files',new Blob([new Uint8Array(bytes)],{type:mimeWord}),'assessment.docx');const res=await fetch(`${url}/forms/libreoffice/convert`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form,signal:AbortSignal.timeout(90000),redirect:'error'});if(!res.ok)throw Error(`HTTP ${res.status}`);bytes=Buffer.from(await res.arrayBuffer());if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Invalid PDF');}catch{throw new HttpsError('unavailable','Không thể chuyển đổi PDF. Kiểm tra Gotenberg và quyền Cloud Run.');}}
 if(bytes.length>6*1024*1024)throw new HttpsError('resource-exhausted','Tài liệu quá lớn');return {base64:bytes.toString('base64'),filename:`Phieu-danh-gia-${str(c.name).replace(/[^\p{L}\p{N} _-]/gu,'_')}-V${version}.${format}`,mime:format==='pdf'?'application/pdf':mimeWord};
});
