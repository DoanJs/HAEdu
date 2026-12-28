import {onSnapshot,Timestamp,type Query,type DocumentData,type FirestoreError} from 'firebase/firestore';
import {FEATURES} from '../../config/features';
import {readBank,writeBank,clearBank} from './cacheStore';
import {sharedQuery} from '../realtime/sharedSnapshot';
type Kind='plans'|'reports'|'carts';
type Key='plansCache'|'reportsCache'|'cartsCache';
// Preserve Firestore Timestamp prototypes for existing date formatting.
function pack(row:DocumentData):DocumentData {return Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v instanceof Timestamp?{__cteduTimestamp:[v.seconds,v.nanoseconds]}:v]));}
function unpack(row:DocumentData):DocumentData {return Object.fromEntries(Object.entries(row).map(([k,v])=>[k,v&&typeof v==='object'&&Array.isArray(v.__cteduTimestamp)?new Timestamp(v.__cteduTimestamp[0],v.__cteduTimestamp[1]):v]));}
export function watchDocumentList<T>(uid:string,kind:Kind,childId:string,ref:Query<DocumentData>,allowPreview:boolean,next:(rows:T[],fresh:boolean)=>void,error:(e:FirestoreError)=>void){
 if(!FEATURES.documentCache||!uid)return onSnapshot(ref,s=>next(s.docs.map(d=>({...d.data(),id:d.id} as T)),true),error);
 const key=`${kind}Cache` as Key;let live=true,confirmed=false;
 if(allowPreview)void readBank<DocumentData>(uid,key,childId).then(rows=>{if(live&&!confirmed&&rows)next(rows.map(r=>unpack(r) as T),false);});
 const stop=sharedQuery(uid,ref,s=>{if(!live||s.metadata.fromCache||s.metadata.hasPendingWrites)return;confirmed=true;const rows=s.docs.map(d=>({...d.data(),id:d.id}));next(rows as T[],true);if(allowPreview)void writeBank(uid,key,rows.map(pack),childId);},e=>{if(!live)return;confirmed=true;void clearBank(uid);error(e);});
 return ()=>{live=false;stop();};
}
