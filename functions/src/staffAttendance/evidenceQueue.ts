import {onDocumentCreated} from 'firebase-functions/v2/firestore';
import {onSchedule} from 'firebase-functions/v2/scheduler';
import {getFirestore,FieldValue,Transaction,DocumentReference} from 'firebase-admin/firestore';
import {PutObjectCommand} from '@aws-sdk/client-s3';
import {createHash,randomUUID} from 'node:crypto';
import {base,media,storage} from './config';
const db=()=>getFirestore(), collection='staffAttendanceEvidenceJobs';
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
export function enqueueEvidence(tx:Transaction,jobId:string,event:DocumentReference,key:string,b:Buffer,sha256:string){
 const ref=db().collection(collection).doc(jobId), chunks=Math.ceil(b.length/500000);
 tx.create(ref,{eventPath:event.path,key,sha256,sizeBytes:b.length,chunks,status:'pending',attempts:0,nextAttemptAt:Date.now(),createdAt:FieldValue.serverTimestamp()});
 for(let i=0;i<chunks;i++)tx.create(ref.collection('parts').doc(String(i)),{bytes:b.subarray(i*500000,(i+1)*500000)});
}
async function processJob(ref:DocumentReference){
 const token=randomUUID();
 const job=await db().runTransaction(async tx=>{const s=await tx.get(ref),d=s.data();if(!d||d.status==='ready'||d.status==='failed'||d.nextAttemptAt>Date.now())return null;
 const event=db().doc(d.eventPath),e=await tx.get(event);if(!e.exists||e.get('evidence.jobId')!==ref.id||e.get('evidence.sha256')!==d.sha256){tx.update(ref,{status:'failed',nextAttemptAt:FieldValue.delete(),reason:'event-mismatch'});return null;}
 if(d.attempts>=8){tx.update(ref,{status:'failed',nextAttemptAt:FieldValue.delete()});tx.update(event,{'evidence.status':'failed'});return null;}
 tx.update(ref,{status:'processing',token,attempts:d.attempts+1,nextAttemptAt:Date.now()+180000});tx.update(event,{'evidence.status':'processing'});return d;});
 if(!job)return;
 try{
 const parts=await Promise.all(Array.from({length:job.chunks},(_,i)=>ref.collection('parts').doc(String(i)).get()));
 const b=Buffer.concat(parts.map(p=>Buffer.from(p.get('bytes'))));if(b.length!==job.sizeBytes||digest(b)!==job.sha256)throw new Error('integrity');
 const {s3,bucket}=storage();await s3.send(new PutObjectCommand({Bucket:bucket,Key:job.key,Body:b,ContentType:'image/jpeg',Metadata:{sha256:job.sha256}}),{abortSignal:AbortSignal.timeout(45000)});
 await db().runTransaction(async tx=>{const [s,e]=await Promise.all([tx.get(ref),tx.get(db().doc(job.eventPath))]);if(s.get('token')!==token||s.get('status')!=='processing')return;if(e.get('evidence.jobId')!==ref.id||e.get('evidence.sha256')!==job.sha256)throw new Error('event-mismatch');
 tx.update(e.ref,{'evidence.objectKey':job.key,'evidence.status':'ready'});tx.update(ref,{status:'ready',nextAttemptAt:FieldValue.delete(),completedAt:FieldValue.serverTimestamp()});for(const p of parts)tx.delete(p.ref);});
 }catch{await db().runTransaction(async tx=>{const [s,e]=await Promise.all([tx.get(ref),tx.get(db().doc(job.eventPath))]);if(s.get('token')!==token||s.get('status')!=='processing')return;const failed=s.get('attempts')>=8;tx.update(ref,{status:failed?'failed':'pending',nextAttemptAt:failed?FieldValue.delete():Date.now()+Math.min(3600000,60000*2**s.get('attempts'))});if(e.get('evidence.jobId')===ref.id)tx.update(e.ref,{'evidence.status':failed?'failed':'pending'});});}
}
export const uploadStaffAttendanceEvidence=onDocumentCreated({...base,document:`${collection}/{jobId}`,secrets:[media],retry:true},async e=>{if(e.data)await processJob(e.data.ref);});
export const retryStaffAttendanceEvidence=onSchedule({...base,schedule:'every 5 minutes',secrets:[media]},async()=>{const q=await db().collection(collection).where('nextAttemptAt','<=',Date.now()).orderBy('nextAttemptAt').limit(5).get();for(let i=0;i<q.docs.length;i+=5)await Promise.all(q.docs.slice(i,i+5).map(d=>processJob(d.ref)));});
