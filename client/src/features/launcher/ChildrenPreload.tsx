import {useEffect,useRef,lazy,Suspense} from 'react';
import {useChildren} from '../children/useChildren';
import {record} from '../../shared/performance/monitor';
// No UI: use the same authorized subscriptions as Studio. No cached grant authorization.
const MonthPreload=lazy(()=>import('./AttendanceMonthPreload').catch(()=>({default:()=>null})));
export function ChildrenPreload({attendance=false}:{attendance?:boolean}){
 const {rows,loading,error}=useChildren(true,false,true);
 const start=useRef(performance.now());const logged=useRef(false);
 useEffect(()=>{if(!loading&&!logged.current){logged.current=true;record('launcher.preload.children',performance.now()-start.current,error?'error':'ok');}},[loading,error]);
 return attendance&&!loading&&!error?<Suspense fallback={null}><MonthPreload rows={rows}/></Suspense>:null;
}
