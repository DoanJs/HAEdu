import {useEffect,useRef} from 'react';
import {record} from './monitor';
// Per mounted screen; no user identifiers or payloads are recorded.
export function useAttendanceMark(name:string,ready:boolean,outcome='ok'){
 const start=useRef(performance.now());
 const done=useRef(false);
 useEffect(()=>{if(!ready||done.current)return;let second=0;
 const first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>{if(!done.current){done.current=true;record(name,performance.now()-start.current,outcome);}});});
 return()=>{cancelAnimationFrame(first);cancelAnimationFrame(second);};
 },[name,ready,outcome]);
}
