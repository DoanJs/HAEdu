import {useEffect,useState} from 'react';
import {onValue,ref} from 'firebase/database';
import {auth} from '../../app/firebase';
import {serverNow,realtime,usePresenceReady,provision} from './pulse';
import {UserAvatar} from '../../shared/components/UserIdentity';
import './presence.css';

type Person={id:string;status:string;avatarUrl?:string};
type Timing={since:number;lastSeen:number};
type Status={kind:'online'|'offline'|'unknown'|'locked';text:string;title?:string};
function duration(ms:number){
 const m=Math.max(0,Math.floor(ms/60000));
 if(m<60)return m+' phút';
 const h=Math.floor(m/60);
 if(h<24)return h+' giờ'+(m%60?' '+m%60+' phút':'');
 return Math.floor(h/24)+' ngày';
}
export function describePresence(data:Timing|null|undefined,now:number):Status{
 if(data===undefined)return {kind:'unknown',text:'Chưa có kết nối'};
 if(!data?.lastSeen)return {kind:'unknown',text:'Chưa ghi nhận hoạt động'};
 const online=data.since>0;
 const date=online?data.since:data.lastSeen;
 const elapsed=now-date;
 const title=(online?'Trực tuyến từ ':'Hoạt động cuối lúc ')+new Date(date).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
 if(online)return {kind:'online',title,text:elapsed<60000?'Đang trực tuyến':'Trực tuyến · '+duration(elapsed)};
 return {kind:'offline',title,text:elapsed<60000?'Vừa hoạt động':'Hoạt động '+duration(elapsed)+' trước'};
}

export function useAccountPresence(rows:Person[],enabled:boolean){
 const [visible,setVisible]=useState(!document.hidden);
 const [now,setNow]=useState(serverNow);
 const [values,setValues]=useState(new Map<string,Timing|null>());
 const [filter,setFilter]=useState('all');
 const readyUid=usePresenceReady();
 const ids=JSON.stringify(enabled&&visible&&readyUid&&readyUid===auth.currentUser?.uid?rows.filter(r=>r.status==='active').map(r=>r.id).sort():[]);
 useEffect(()=>{
  const refresh=()=>setVisible(!document.hidden);
  document.addEventListener('visibilitychange',refresh);
  return ()=>document.removeEventListener('visibilitychange',refresh);
 },[]);
 useEffect(()=>{
  let live=true;
  setValues(new Map());
  if(ids==='[]')return;
  const update=(id:string,v?:Timing|null)=>{
   if(!live)return;
   setNow(serverNow());
   setValues(prev=>{const next=new Map(prev);if(v===undefined)next.delete(id);else next.set(id,v);return next;});
  };
  const stops:(()=>void)[]=[];
  const missing=new Set<string>();
  let retryTimer:number|undefined;
  function watch(id:string,retry=true){
   if(!live||!/^[-a-zA-Z0-9_]{1,128}$/.test(id))return;
   stops.push(onValue(ref(realtime,'status/'+id),snap=>{
    const sessions=Object.values(snap.child('connections').val()??{}).filter((x):x is number=>typeof x==='number'&&x>0);
    const since=sessions.length?Math.min(...sessions):0;
    const lastSeen=Number(snap.child('lastSeen').val())||since;
    update(id,since||lastSeen?{since,lastSeen}:null);
   },()=>{
    update(id);
    if(!retry||!live)return;
    missing.add(id);
    window.clearTimeout(retryTimer);
    retryTimer=window.setTimeout(async()=>{
     const batch=Array.from(missing);missing.clear();
     try{await provision(batch);}catch{ /* Never infer offline from denied access. */ }
     if(live)batch.forEach(uid=>watch(uid,false));
    },350);
   }));
  }
  (JSON.parse(ids) as string[]).forEach(id=>watch(id));
  // Repaint elapsed time locally without database traffic.
  const timer=setInterval(()=>setNow(serverNow()),10000);
  return ()=>{live=false;clearInterval(timer);window.clearTimeout(retryTimer);stops.forEach(stop=>stop());};
 },[ids]);
 const status=(p:Person):Status=>p.status!=='active'?{kind:'locked',text:''}:describePresence(values.get(p.id),now);
 const count=rows.filter(r=>status(r).kind==='online').length;
 const ready=rows.every(r=>r.status!=='active'||values.has(r.id));
 const select=<select aria-label="Kết nối" value={filter} onChange={e=>setFilter(e.target.value)}>
  <option value="all">Mọi kết nối</option><option value="online">Đang trực tuyến</option>
  <option value="offline">Ngoại tuyến</option><option value="unknown">Chưa có dữ liệu</option>
 </select>;
 return {status,count:!ready&&!count?'—':count,select,match:(p:Person)=>filter==='all'||filter===status(p).kind};
}
export function PresenceIdentity({account,name,state}:{account:Person&{email?:string;displayName?:string};name:string;state:Status}){
 return <div className="admin-person">
  <span className="ha-presence-avatar" data-state={state.kind}>
   <UserAvatar name={name} id={account.id} avatarUrl={account.avatarUrl}/>
  </span>
  <div><strong>{name}</strong>
   <small>{account.email||(account.displayName?.includes('@')?account.displayName:'Email chưa cập nhật')}</small>
   {state.text&&<small className="ha-last-seen" title={state.title} data-state={state.kind}>{state.text}</small>}
  </div>
 </div>;
}
