import {useEffect} from 'react';
import {useAuth} from '../auth/AuthProvider';
import type {Child} from '../children/useChildren';
import {FEATURES} from '../../config/features';
import {sharedQuery} from '../../shared/realtime/sharedSnapshot';
import {span,record} from '../../shared/performance/monitor';
import {attendanceMonthQuery} from '../attendance/Attendance';
const monthNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).slice(0,7);
export default function AttendanceMonthPreload({rows}:{rows:Child[]}){
 const {user,profile,serverVerified}=useAuth();
 const uid=user?.uid??'';
 const ids=JSON.stringify([...new Set(rows.map(c=>c.id))].sort());
 const scope=JSON.stringify([profile?.roleIds,profile?.globalPermissions]);
 const allowed=!!serverVerified&&profile?.status==='active'&&!!(profile.roleIds?.includes('teacher')||profile.globalPermissions?.includes('users.manage'));
 useEffect(()=>{
  if(!uid||!allowed||!FEATURES.sharedRealtime||!FEATURES.attendanceCache)return;
  const children=JSON.parse(ids) as string[];
  if(!children.length)return;
  if(children.length>12){record('launcher.preload.attendanceMonth',0,'skip_limit');return;}
  const month=monthNow();let live=true;const stops:(()=>void)[]=[];
  const stop=()=>{live=false;for(const release of stops.splice(0))release();};
  const hide=()=>{if(document.visibilityState!=='visible')stop();};
  const timer=window.setTimeout(()=>{
   const c=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection;
   if(!live||document.visibilityState!=='visible'||!navigator.onLine||c?.saveData||['slow-2g','2g'].includes(c?.effectiveType??''))return;
   for(const id of children){const end=span('launcher.preload.attendanceMonth');try{stops.push(sharedQuery(uid,attendanceMonthQuery(id,month),s=>{if(live&&!s.metadata.fromCache&&!s.metadata.hasPendingWrites)end();},()=>{if(live)end('error');}));}catch{end('error');}}
  },350);
  const rollover=window.setInterval(()=>{if(monthNow()!==month)stop();},1000);
  document.addEventListener('visibilitychange',hide);
  return()=>{window.clearTimeout(timer);window.clearInterval(rollover);document.removeEventListener('visibilitychange',hide);stop();};
 },[uid,allowed,ids,scope]);
 return null;
}
