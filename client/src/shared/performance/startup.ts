import {useEffect} from 'react';
import {record} from './monitor';
const initialPath=location.pathname.replace(/\/+$/, '')||'/';
const marked=new Set<string>();
// Navigation-relative time; only mark the initial route, never later route visits.
export function useStartupMark(name:string,ready:boolean,path?:string,outcome='ok'){
 useEffect(()=>{
  if(!ready||marked.has(name)||(path!==undefined&&initialPath!==path))return;
  let second=0;
  const first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>{
   if(marked.has(name)||(path!==undefined&&(location.pathname.replace(/\/+$/, '')||'/')!==path))return;
   marked.add(name);record(name,performance.now(),outcome);
  });});
  return ()=>{cancelAnimationFrame(first);cancelAnimationFrame(second);};
 },[name,ready,path,outcome]);
}
