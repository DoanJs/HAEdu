import {summarize,subAllocation} from './attendanceAggregate';
import {getFirestore,FieldValue} from 'firebase-admin/firestore';
function assertModuleEnabled():void{throw new HttpsError('failed-precondition','Tính năng đang tắt trong HAEdu');}
import {onCall,HttpsError} from 'firebase-functions/v2/https';
import {personName} from './personName';
const region='asia-southeast1';
const validId=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const hours=[0.5,1,1.5,2,2.5,3];
export const getAttendanceTeachers=onCall({region},async r=>{assertModuleEnabled();
 if(!r.auth)throw new HttpsError('unauthenticated','Cần đăng nhập');
 const db=getFirestore(),u=await db.doc(`users/${r.auth.uid}`).get();
 if(u.get('status')!=='active'||(!u.get('roleIds')?.includes('teacher')&&!u.get('globalPermissions')?.includes('attendance.write')))throw new HttpsError('permission-denied','Không có quyền');
 const s=await db.collection('users').where('roleIds','array-contains','teacher').get();
 return {teachers:s.docs.filter(d=>d.get('status')==='active').map(d=>({id:d.id,name:personName(d),avatarUrl:typeof d.get('avatarUrl')==='string'?d.get('avatarUrl'):null}))};
});
export const saveAttendance=onCall({region},async r=>{assertModuleEnabled();
 if(!r.auth)throw new HttpsError('unauthenticated','Cần đăng nhập');
 const uid=r.auth.uid,{childId,date,status,revision,teacherId=uid,allocations=[]}=r.data??{};
 if(!validId(childId)||!validId(teacherId)||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>today()||!['present','absent','excused','unmarked','boarding'].includes(status)||!Number.isSafeInteger(revision)||revision<0||!Array.isArray(allocations))throw new HttpsError('invalid-argument','Dữ liệu không hợp lệ');
 const h=status==='present'?allocations[0]?.hours:0;
 if(status==='present'&&(!hours.includes(h)||allocations.length!==1||allocations[0].teacherId!==teacherId)||status==='boarding'&&(allocations.length!==1||allocations[0].teacherId!==teacherId||allocations[0].boarding!==true)||!['present','boarding'].includes(status)&&allocations.length)throw new HttpsError('invalid-argument','Giờ dạy không hợp lệ');
 const db=getFirestore(),ref=db.doc(`attendances/${childId}/days/${date}`),privateRef=db.doc(`attendances/${childId}/teaching/${date}`),entries=ref.collection('teacherEntries');
 await db.runTransaction(async t=>{
 const [u,c,g,m,old,previous,lock,target,tm,rows]=await Promise.all([t.get(db.doc(`users/${uid}`)),t.get(db.doc(`children/${childId}`)),t.get(db.doc(`users/${uid}/childGrants/${childId}`)),t.get(db.doc(`childMemberships/${childId}:${uid}`)),t.get(ref),t.get(privateRef),t.get(db.doc(`attendances/${childId}/substituteDays/${date}`)),t.get(db.doc(`users/${teacherId}`)),t.get(db.doc(`childMemberships/${childId}:${teacherId}`)),t.get(entries)]);
 const admin=u.get('globalPermissions')?.includes('attendance.write');
 const teacher=u.get('roleIds')?.includes('teacher')&&g.get('status')==='active'&&g.get('permissions')?.includes('children.read')&&m.get('status')==='active'&&m.get('relationship')==='teacher';
 if(!c.exists||u.get('status')!=='active'||(!admin&&(!teacher||teacherId!==uid))||target.get('status')!=='active'||!target.get('roleIds')?.includes('teacher')||tm.get('status')!=='active'||tm.get('relationship')!=='teacher')throw new HttpsError('permission-denied','Không có quyền điểm danh');
 const requests=await Promise.all((lock.get('ids')??[]).map((id:string)=>t.get(db.doc(`substituteRequests/${id}`))));
 const live=requests.filter(x=>['pending','accepted','completed'].includes(x.get('status')));
 if(live.some(x=>x.get('fromTeacherId')===teacherId))throw new HttpsError('failed-precondition','Ca của giáo viên này đang được quản lý tại mục Dạy thay');
 const subs=live.filter(x=>x.get('status')==='completed').map(subAllocation);
 const map=new Map<string,FirebaseFirestore.DocumentData>(rows.docs.map(d=>[d.id,d.data()]));
 if(!old.get('teacherEntriesSchema')&&!previous.get('substitute'))for(const a of previous.get('allocations')??[]){if(validId(a.teacherId)&&!map.has(a.teacherId))map.set(a.teacherId,{childId,date,teacherId:a.teacherId,teacherName:a.teacherName??a.teacherId,status:a.boarding?'boarding':'present',hours:a.hours,boarding:a.boarding,revision:0});}
 const members=await t.get(db.collection('childMemberships').where('childId','==',childId));const expected:string[]=old.get('expectedTeacherIds')??members.docs.filter(d=>d.get('relationship')==='teacher'&&d.get('status')==='active').map(d=>String(d.get('userId')));if(!expected.includes(teacherId))expected.push(teacherId);
 const before=map.get(teacherId);if((before?.revision??0)!==revision)throw new HttpsError('aborted','Dữ liệu đã thay đổi. Vui lòng mở lại.');
 let serviceVersionId=old.get('serviceVersionId')??null;
 let serviceVersion=old.get('serviceVersion')??null;
 if(serviceVersionId&&serviceVersion===null){const saved=await t.get(c.ref.collection('serviceVersions').doc(serviceVersionId));if(saved.exists)serviceVersion=saved.get('version')??null;}
 if(!serviceVersionId){const versions=await t.get(c.ref.collection('serviceVersions').where('effectiveFrom','<=',date));const selected=versions.docs.sort((a,b)=>String(b.get('effectiveFrom')).localeCompare(String(a.get('effectiveFrom')))||Number(b.get('version'))-Number(a.get('version')))[0];serviceVersionId=selected?.id??null;serviceVersion=selected?.get('version')??null;}
 const next={childId,date,teacherId,teacherName:personName(target),status,hours:h,boarding:status==='boarding',revision:revision+1,createdAt:before?.createdAt??FieldValue.serverTimestamp(),createdBy:before?.createdBy??uid,updatedAt:FieldValue.serverTimestamp(),updatedBy:uid};map.set(teacherId,next);
 const all=[...map.values()];const {allocations:a,total,boarding,status:aggregate}=summarize(all,subs,expected,live.filter(x=>x.get('status')==='completed').map(x=>x.get('fromTeacherId')));const rev=(old.get('revision')??0)+1;
 for(const [id,data] of map)if(id===teacherId||!rows.docs.some(d=>d.id===id))t.set(entries.doc(id),data);
 t.set(ref,{date,status:aggregate,hours:total,totalHours:total,boarding,revision:rev,serviceVersionId,serviceVersion,teacherEntriesSchema:1,expectedTeacherIds:expected,markedTeacherCount:new Set([...all.filter(x=>x.status!=='unmarked').map(x=>x.teacherId),...live.filter(x=>x.get('status')==='completed').map(x=>x.get('fromTeacherId'))]).size,updatedAt:FieldValue.serverTimestamp()},{merge:true});
 t.set(privateRef,{date,revision:rev,allocations:a,substitute:subs.length>0});
 t.create(db.collection('auditLogs').doc(),{action:'attendance.write',childId,date,teacherId,previousStatus:before?.status??'unmarked',status,previousHours:before?.hours??null,hours:h,previousAllocations:previous.get('allocations')??[],allocations:a,actorId:uid,actorName:personName(u),childName:String(c.get('name')||''),createdAt:FieldValue.serverTimestamp()});
 });return {ok:true};
});

// Resolve only identities referenced by the latest attendance audit records.
export const getAttendanceHistoryNames=onCall({region},async r=>{assertModuleEnabled();
 if(!r.auth)throw new HttpsError('unauthenticated','Cần đăng nhập');
 const db=getFirestore(),u=await db.doc(`users/${r.auth.uid}`).get();
 if(u.get('status')!=='active'||!u.get('globalPermissions')?.includes('audit.read'))throw new HttpsError('permission-denied','Không có quyền');
 const logs=await db.collection('auditLogs').where('action','==','attendance.write').orderBy('createdAt','desc').limit(100).get();
 const resolve=async (col:string,field:string)=>{const ids=[...new Set(logs.docs.flatMap(d=>field==='actorId'?[d.get(field),d.get('fromTeacherId'),...(d.get('allocations')??[]).map((a:any)=>a.teacherId)]:[d.get(field)]).filter(validId))];if(!ids.length)return {};const docs=await db.getAll(...ids.map(id=>db.collection(col).doc(id)));return Object.fromEntries(docs.map(d=>[d.id,col==='users'?personName(d):String(d.get('name')||'Chưa cập nhật tên trẻ')]));};
 const [children,teachers]=await Promise.all([resolve('children','childId'),resolve('users','actorId')]);return {children,teachers};
});
