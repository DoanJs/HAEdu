import {onSnapshot,queryEqual,refEqual,type Query,type DocumentReference,type QuerySnapshot,type DocumentSnapshot,type DocumentData,type FirestoreError} from 'firebase/firestore';
import {FEATURES} from '../../config/features';
import {record} from '../performance/monitor';

type Snapshot = {metadata:{fromCache:boolean;hasPendingWrites:boolean}};
type Observer<S>={next:(s:S)=>void;error:(e:FirestoreError)=>void};
type Entry<R,S>={uid:string;ref:R;observers:Set<Observer<S>>;stop:()=>void;latest?:S;closed:boolean;idle?:ReturnType<typeof setTimeout>};
function registry<R,S extends Snapshot>(equal:(a:R,b:R)=>boolean,start:(r:R,next:(s:S)=>void,error:(e:FirestoreError)=>void)=>()=>void){
 const entries=new Set<Entry<R,S>>();
 const close=(e:Entry<R,S>)=>{if(e.closed)return;e.closed=true;clearTimeout(e.idle);e.latest=undefined;entries.delete(e);e.stop();record("realtime.listener",0,"closed");};
 const subscribe=(uid:string,ref:R,next:Observer<S>['next'],error:Observer<S>['error'])=>{
  if(!FEATURES.sharedRealtime||!uid)return start(ref,next,error);
  const observer={next,error};
  let entry=Array.from(entries).find(e=>e.uid===uid&&equal(e.ref,ref));
  if(entry){
   const reused=entry.idle!==undefined;clearTimeout(entry.idle);entry.idle=undefined;entry.observers.add(observer);record('realtime.listener',0,reused?'reused':'shared');
   const current=entry;
   // Replay only a server-confirmed snapshot from an active subscription.
   queueMicrotask(()=>{if(!current.closed&&current.observers.has(observer)&&current.latest)next(current.latest);});
  }else{
   const current:Entry<R,S>={uid,ref,observers:new Set([observer]),stop:()=>{},closed:false};
   entry=current;entries.add(current);record('realtime.listener',0,'new');
   try{current.stop=start(ref,s=>{
    if(current.closed)return;
    current.latest=s.metadata.fromCache||s.metadata.hasPendingWrites?undefined:s;
    if(!current.observers.size&&current.latest){close(current);return;}
    for(const o of Array.from(current.observers))if(current.observers.has(o))o.next(s);
   },e=>{
    if(current.closed)return;
    current.closed=true;clearTimeout(current.idle);current.latest=undefined;entries.delete(current);
    const observers=Array.from(current.observers);current.observers.clear();
    for(const o of observers)o.error(e);
   });}catch(e){current.closed=true;entries.delete(current);current.observers.clear();throw e;}
  }
  const current=entry;
  return ()=>{if(!current.observers.delete(observer)||current.closed||current.observers.size)return;
   if(FEATURES.listenerGrace&&!current.latest&&current.idle===undefined){current.idle=setTimeout(()=>close(current),3000);record('realtime.listener',0,'grace');}else close(current);};
 };
 return {subscribe,closeIdle:(uid:string)=>{for(const e of entries)if(e.uid===uid&&!e.observers.size)close(e);}};
}
const queries=registry<Query<DocumentData>,QuerySnapshot<DocumentData>>(queryEqual,(r,n,e)=>onSnapshot(r,{includeMetadataChanges:true},n,e));
const documents=registry<DocumentReference<DocumentData>,DocumentSnapshot<DocumentData>>(refEqual,(r,n,e)=>onSnapshot(r,{includeMetadataChanges:true},n,e));

export const sharedQuery=queries.subscribe;
export const sharedDocument=documents.subscribe;
export function closeIdleListeners(uid:string){queries.closeIdle(uid);documents.closeIdle(uid);}
