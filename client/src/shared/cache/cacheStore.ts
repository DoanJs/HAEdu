import {closeIdleListeners} from '../realtime/sharedSnapshot';
import localforage from 'localforage';
import {FEATURES} from '../../config/features';
import {span,record} from '../performance/monitor';
const store=localforage.createInstance({name:'HAEdu',storeName:'cacheStore',driver:localforage.INDEXEDDB});
export type BankKey='fieldsCache'|'targetsCache';
export type CacheKey=BankKey|'childrenGlobalCache'|'childrenScopedCache'|'teachersCache'|'plansCache'|'reportsCache'|'cartsCache'|'attendanceCache'|'teachingHoursCache'|'substitutesCache'|'tuitionCache';
type Entry={data:unknown[];lastUpdated:number;schemaVersion:1;ownerUid:string};
const key=(uid:string,name:CacheKey,scope="active")=>`v1:${uid}:${name}:${encodeURIComponent(scope)}`;
const memory=new Map<string,Entry>();
const persisted=new Map<string,Entry>();
const inflight=new Map<string,Promise<Entry|null>>();
const generations=new Map<string,number>();
const generation=(uid:string)=>generations.get(uid)??0;
const ttl=(name:CacheKey)=>name==='teachersCache'?(FEATURES.advancedCache?86400000:300000):name.startsWith('children')?(FEATURES.overnightCache?86400000:3600000):86400000;
const enabled=(name:CacheKey)=>FEATURES.localDataCache&&(!['substitutesCache','tuitionCache'].includes(name)||FEATURES.remainingCache)&&(name!=='teachingHoursCache'||FEATURES.advancedCache)&&(name!=='attendanceCache'||FEATURES.attendanceCache)&&(!name.startsWith('children')&&name!=='teachersCache'||FEATURES.homeDataCache);
let queue:Promise<unknown>=Promise.resolve();
function serial<T>(fn:()=>Promise<T>):Promise<T>{const next=queue.then(fn,fn);queue=next.catch(()=>{});return next;}
function valid(e:Entry|null|undefined,uid:string,name:CacheKey):e is Entry{return !!e&&e.schemaVersion===1&&e.ownerUid===uid&&Array.isArray(e.data)&&Date.now()-e.lastUpdated>=0&&Date.now()-e.lastUpdated<ttl(name);}
export async function readBank<T>(uid:string,name:CacheKey,scope="active"):Promise<T[]|null>{
 if(!enabled(name))return null;
 const end=span(`cache.${name}.read`),k=key(uid,name,scope),g=generation(uid);
 try{const cached=memory.get(k);if(valid(cached,uid,name)){end('memory-hit');return cached.data as T[];}
 let pending=inflight.get(k);const shared=!!pending;
 if(!pending){pending=serial(()=>store.getItem<Entry>(k));inflight.set(k,pending);}
 const e=await pending;if(inflight.get(k)===pending)inflight.delete(k);
 if(g!==generation(uid)){end('invalidated');return null;}
 const latest=memory.get(k)??e;if(valid(latest,uid,name)){memory.set(k,latest);if(latest===e)persisted.set(k,latest);end(shared?'shared-hit':'hit');if((name.startsWith('children')||name==='teachersCache'||name==='teachingHoursCache')&&Date.now()-latest.lastUpdated>=900000)record('cache.'+name+'.freshness',0,'stale');return latest.data as T[];}end('miss');return null;
 }catch{inflight.delete(k);end('error');return null;}
}
export async function writeBank<T>(uid:string,name:CacheKey,data:T[],scope="active"):Promise<void>{if(!enabled(name))return;const k=key(uid,name,scope),g=generation(uid),entry:Entry={data,lastUpdated:Date.now(),schemaVersion:1,ownerUid:uid};const previous=persisted.get(k);
 // Restrict equality optimization to plain, projected teacher/teaching rows.
 if(((FEATURES.advancedCache&&(name==='teachersCache'||name==='teachingHoursCache'))||(FEATURES.remainingCache&&(name==='substitutesCache'||name==='tuitionCache')))&&previous===memory.get(k)&&valid(previous,uid,name)&&Date.now()-previous.lastUpdated<900000){try{if(JSON.stringify(previous.data)===JSON.stringify(data)){record(`cache.${name}.write`,0,'unchanged');return;}}catch{/* fall through */}}
 memory.set(k,entry);try{await serial(async()=>{if(g===generation(uid)){await store.setItem(k,entry);if(g===generation(uid))persisted.set(k,entry);}});}catch{/* cache optional */}}
export async function clearBank(uid:string):Promise<void>{closeIdleListeners(uid);generations.set(uid,generation(uid)+1);const prefix=`v1:${uid}:`;for(const k of persisted.keys())if(k.startsWith(prefix))persisted.delete(k);for(const k of memory.keys())if(k.startsWith(prefix))memory.delete(k);for(const k of inflight.keys())if(k.startsWith(prefix))inflight.delete(k);try{await serial(async()=>{for(const k of await store.keys())if(k.startsWith(prefix))await store.removeItem(k);});}catch{/* cache optional */}}
