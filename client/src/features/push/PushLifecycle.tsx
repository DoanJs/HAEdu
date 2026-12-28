import {useEffect} from 'react';
import {FEATURES} from '../../config/features';
export function PushLifecycle({uid}:{uid:string}) {
  useEffect(()=>{
    if(!FEATURES.pushNotifications)return;
    let cancelled=false;
    let stop:(()=>void)|undefined;
    let second=0;
    const first=requestAnimationFrame(()=>{second=requestAnimationFrame(()=>{
      void import('./push').then(m=>{if(!cancelled)stop=m.startPushLifecycle(uid);}).catch(e=>console.warn('[HAEdu Push] lifecycle',e));
    });});
    return ()=>{cancelled=true;cancelAnimationFrame(first);cancelAnimationFrame(second);stop?.();};
  },[uid]);
  return null;
}
