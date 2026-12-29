import {sharedQuery,sharedDocument} from '../../shared/realtime/sharedSnapshot';
import {readBank,writeBank,clearBank} from '../../shared/cache/cacheStore';
import {record} from '../../shared/performance/monitor';
import {useEffect,useState} from 'react';
import {collection,doc,query,where} from 'firebase/firestore';
import {db} from '../../app/firebase';
import {useAuth} from '../auth/AuthProvider';
export type Service={version:number;mode:string;billingMode:string;dailyMinutes:number;fee:number;boardingFee:number;effectiveFrom:string;reason?:string};
export type Child={exportCenterId?:string;createdBy?:string;id:string;name:string;birthDate:string;status:'active'|'paused'|'ended';centerId:string;avatarUrl?:string;latestService?:Service};
// Persist only fields required by the home cards, not service/fee details.
const previewRow=(r:Child):Child=>({exportCenterId:r.exportCenterId,id:r.id,name:r.name,birthDate:r.birthDate,status:r.status,centerId:r.centerId,...(r.avatarUrl?{avatarUrl:r.avatarUrl}:{})});
type Result={scope:string;rows:Child[];liveRows:Child[];loading:boolean;error:string};
type Entry={stop:()=>void;ready:boolean;failed:boolean;row?:Child};
export function useChildren(enabled=true,allowCachedPreview=false,keepPreviewSource=false){
 const previewSource=allowCachedPreview||keepPreviewSource;
 const {user,profile,serverVerified}=useAuth();
 const uid=user?.uid;
 const global=!!profile?.globalPermissions?.includes('children.read');
 const all=global&&!!profile?.roleIds?.includes('admin')&&profile.globalPermissions.includes('roles.manage');
 const scope=enabled&&uid&&profile?.status==='active'&&serverVerified?`${uid}:${all?'all':global?'global':'scoped'}:${previewSource?'preview':'live'}`:'';
 const [result,setResult]=useState<Result>({scope:'',rows:[],liveRows:[],loading:true,error:''});
 useEffect(()=>{
  let alive=true;
  const started=performance.now();
  const log=(stage:string,extra:Record<string,unknown>={})=>{if(['children snapshot','grants server snapshot','first child ready','all children settled','initial snapshot slow','query error'].includes(stage))record('children.'+stage,performance.now()-started,stage==='query error'?'error':extra.fromCache===true?'cache':'ok');if(stage==='query error')console.warn('[HAEdu children]',stage,{ms:Math.round(performance.now()-started),mode:all?'all':global?'global':'scoped',...extra});else if(import.meta.env.VITE_DEBUG_CHILDREN==='true')console.info('[HAEdu children]',stage,{ms:Math.round(performance.now()-started),mode:all?'all':global?'global':'scoped',...extra});};
  const publish=(rows:Child[],loading:boolean,error='',liveRows:Child[]=rows)=>{if(alive)setResult({scope,rows,liveRows,loading,error});};
  publish([],!!scope);
  if(!uid||!scope)return;
  let settled=false;
  const timer=setTimeout(()=>{if(alive&&!settled)log('initial snapshot slow');},8000);
  const finish=()=>{settled=true;clearTimeout(timer);};
  const fail=(e:{code?:string})=>{if(!alive)return;void clearBank(uid);log('query error',{code:e.code});finish();publish([],false,'Không thể đọc danh sách trẻ. Vui lòng kiểm tra kết nối và tải lại trang.');};
  if(global){
   
   // Do not render the previous unrestricted cache before verification.
   const stop=sharedQuery(uid,all?collection(db,'children'):query(collection(db,'children'),where('createdBy','==',uid)),s=>{if(!alive||s.metadata.fromCache||s.metadata.hasPendingWrites)return;log('children snapshot',{count:s.size,fromCache:s.metadata.fromCache});finish();const rows=s.docs.map(d=>({...d.data(),id:d.id} as Child));publish(rows,false);},e=>{fail(e);});
   return ()=>{alive=false;clearTimeout(timer);stop();};
  }
  const entries=new Map<string,Entry>();
  let firstChild=false,grantsReady=false;
  let cachedRows=new Map<string,Child>();
  let grantRevision=0;
  const previewPromise=previewSource?readBank<Child>(uid,'childrenScopedCache'):Promise.resolve(null);
  let frame:number|undefined;
  const cancelFrame=()=>{if(frame!==undefined){cancelAnimationFrame(frame);frame=undefined;}};
  const sync=()=>{
   cancelFrame();
   if(!alive)return;
   const values=Array.from(entries.values());
   const rows=Array.from(entries,([id,e])=>e.row??(!e.ready?cachedRows.get(id):undefined)).filter((r):r is Child=>!!r);
   const pending=values.filter(e=>!e.ready).length;
   const failed=values.filter(e=>e.failed).length;
   if(rows.length&&!firstChild){firstChild=true;log('first child ready');}
   if(grantsReady&&!pending&&!settled){log('all children settled',{count:rows.length,failed});finish();}
   // Existing screens already render rows while loading; keep loading true
   // until all initial reads settle to avoid false empty/deep-link states.
   if(grantsReady&&!pending&&!failed)void writeBank(uid,'childrenScopedCache',rows.map(previewRow));
   publish(rows,!grantsReady||pending>0,failed?'Một số hồ sơ trẻ chưa tải được. Vui lòng kiểm tra kết nối và tải lại trang.':'',values.filter(e=>e.ready&&!e.failed).map(e=>e.row).filter((r):r is Child=>!!r));
  };
  // Coalesce only intermediate initial child arrivals; never defer revocations or errors.
  const syncInitial=()=>{
   if(!alive)return;
   if(!firstChild || Array.from(entries.values()).every(e=>e.ready)){sync();return;}
   if(frame===undefined)frame=requestAnimationFrame(()=>{frame=undefined;sync();});
  };
  const clear=()=>{cancelFrame();for(const e of entries.values())e.stop();entries.clear();};
  const stop=sharedQuery(uid,collection(db,'users',uid,'childGrants'),s=>{
   if(!alive)return;
   // Never authorize access using a cached grant snapshot alone.
   if(s.metadata.fromCache||s.metadata.hasPendingWrites){log('grants cache ignored');return;}
   const ids=new Set(s.docs.filter(d=>d.get('status')==='active'&&d.get('permissions')?.includes('children.read')).map(d=>d.id));
   log('grants server snapshot',{count:ids.size});
   grantsReady=true;
   const revision=++grantRevision;
   for(const id of cachedRows.keys())if(!ids.has(id))cachedRows.delete(id);
   if(previewSource&&revision===1)void previewPromise.then(rows=>{if(!alive||revision!==grantRevision||!rows)return;cachedRows=new Map(rows.filter(r=>ids.has(r.id)).map(r=>[r.id,r]));sync();});
   for(const [id,e] of entries){if(!ids.has(id)){entries.delete(id);e.stop();void clearBank(uid);}}
   for(const id of ids){
    if(entries.has(id))continue;
    const entry:Entry={stop:()=>{},ready:false,failed:false};
    entries.set(id,entry);
    const childStarted=performance.now();
    entry.stop=sharedDocument(uid,doc(db,'children',id),d=>{
     if(!alive||entries.get(id)!==entry)return;
     if(d.metadata.fromCache||d.metadata.hasPendingWrites)return;
     if(!entry.ready)log('child server snapshot',{queryMs:Math.round(performance.now()-childStarted),exists:d.exists()});
     const initial=!entry.ready;
     entry.ready=true;entry.failed=false;entry.row=d.exists()?({...d.data(),id:d.id} as Child):undefined;
     if(initial&&d.exists())syncInitial();else sync();
    },e=>{
     if(!alive||entries.get(id)!==entry)return;
     log('child query error',{code:e.code,queryMs:Math.round(performance.now()-childStarted)});
     cachedRows.delete(id);void clearBank(uid);entry.ready=true;entry.failed=true;entry.row=undefined;sync();
    });
   }
   sync();
  },e=>{clear();fail(e);});
  return ()=>{alive=false;clearTimeout(timer);stop();clear();};
 },[uid,scope,global,all,previewSource]);
 // Prevent a previous account's rows from appearing before effect cleanup.
 return result.scope===scope?{rows:allowCachedPreview?result.rows:result.liveRows,loading:result.loading,error:result.error}:{rows:[],loading:!!scope,error:''};
}
