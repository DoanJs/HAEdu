import {useEffect,useSyncExternalStore} from 'react';
import {getDatabase,connectDatabaseEmulator,onValue,onDisconnect,ref,push,remove,set,serverTimestamp,update} from 'firebase/database';
import {beforeAuthStateChanged} from 'firebase/auth';
import {httpsCallable} from 'firebase/functions';
import {auth,functions} from '../../app/firebase';

const emulator=import.meta.env.DEV&&import.meta.env.VITE_USE_EMULATORS==='true';
const url=emulator?'https://demo-haedu-default-rtdb.firebaseio.com':
 import.meta.env.VITE_HAEDU_DATABASE_URL||'https://haedu-754c5-default-rtdb.asia-southeast1.firebasedatabase.app';
export const realtime=getDatabase(auth.app,url);
if(emulator)connectDatabaseEmulator(realtime,'127.0.0.1',9000);

const ensure=httpsCallable<{ids:string[]},{ok:boolean}>(functions,'ensurePresenceAccess');
export async function provision(ids:string[]){
 for(let n=0;n<ids.length;n+=50)await ensure({ids:ids.slice(n,n+50)});
}
let endSession:(()=>Promise<void>)|undefined;
let offset=0,readyUid='';
const listeners=new Set<()=>void>();
function publish(uid:string){
 if(uid===readyUid)return;
 readyUid=uid;
 listeners.forEach(cb=>cb());
}
function subscribe(cb:()=>void){listeners.add(cb);return ()=>{listeners.delete(cb);};}
export const usePresenceReady=()=>useSyncExternalStore(subscribe,()=>readyUid);
export const serverNow=()=>Date.now()+offset;
export async function leavePresence(){
 if(endSession)await Promise.race([endSession(),new Promise(resolve=>setTimeout(resolve,1200))]);
}

export function useRealtimePresence(uid?:string){
 useEffect(()=>{
  if(!uid||!/^[a-zA-Z0-9_-]{1,128}$/.test(uid))return;
  const base=ref(realtime,'status/'+uid);
  let connected=false,allowed=false,ended=false,shown=!document.hidden;
  let current:ReturnType<typeof push>|undefined;
  let pending=false,attempts=0,retry:number|undefined;
  const valid=()=>!ended&&connected&&allowed&&shown&&auth.currentUser?.uid===uid;
  async function close(){
   const session=current;
   current=undefined;
   if(!session)return;
   try{
    if(connected&&allowed&&auth.currentUser?.uid===uid){
     await update(base,{['connections/'+session.key]:null,lastSeen:serverTimestamp()});
     // Cancellation is safe only while there is no newer registered connection.
     if(!current&&connected)await onDisconnect(base).cancel();
    }else{
     // Remove any locally queued write on reconnect. The server records lastSeen.
     await remove(session);
    }
   }catch{ /* server-side disconnect remains armed */ }
  }
  async function open(){
   if(!valid()||current)return;
   const session=push(ref(realtime,'status/'+uid+'/connections'));
   current=session;
   try{
    await onDisconnect(base).update({['connections/'+session.key]:null,lastSeen:serverTimestamp()});
    if(!valid()||current!==session)return;
    await set(session,serverTimestamp());
    attempts=0;
   }catch{
    if(current===session){
     current=undefined;
     if(valid()&&attempts<3){
      attempts++;
      retry=window.setTimeout(()=>void open(),3000*attempts);
     }
    }
   }
  }
  function refresh(){
   publish(valid()?uid!:'');
   if(valid())void open();else void close();
  }
  function bootstrap(){
   if(ended||pending||allowed||!connected||attempts>=3)return;
   pending=true;attempts++;
   void provision([uid!]).catch(()=>{
    if(!ended)retry=window.setTimeout(bootstrap,3000*attempts);
   }).finally(()=>{pending=false;});
  }
  let checked=false;
  const stopAccess=onValue(ref(realtime,'presenceAccess/'+uid),snap=>{
   if(ended)return;
   checked=true;
   allowed=snap.child('active').val()===true;
   if(!allowed)bootstrap();
   refresh();
  },()=>{allowed=false;if(!ended)refresh();});
  const stopTime=onValue(ref(realtime,'.info/serverTimeOffset'),s=>{offset=Number(s.val())||0;});
  const stopConnection=onValue(ref(realtime,'.info/connected'),snap=>{
   if(ended)return;
   connected=snap.val()===true;
   if(connected&&checked&&!allowed)bootstrap();
   refresh();
  });
  const show=()=>{shown=!document.hidden;refresh();};
  const hide=()=>{shown=false;refresh();};
  // Include sign-out propagated from another tab while the old identity is still usable.
  const stopAuth=beforeAuthStateChanged(auth,async next=>{
   if(next?.uid!==uid)await leavePresence();
  });
  const stop=async()=>{
   ended=true;publish('');window.clearTimeout(retry);
   stopConnection();stopAccess();stopTime();stopAuth();
   document.removeEventListener('visibilitychange',show);
   window.removeEventListener('pageshow',show);
   window.removeEventListener('pagehide',hide);
   await close();
  };
  endSession=stop;
  document.addEventListener('visibilitychange',show);
  window.addEventListener('pageshow',show);
  window.addEventListener('pagehide',hide);
  return ()=>{if(endSession===stop)endSession=undefined;void stop();};
 },[uid]);
}
