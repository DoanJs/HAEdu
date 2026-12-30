import {leavePresence} from '../presence/pulse';
import {record,timed} from '../../shared/performance/monitor';
import {FEATURES} from '../../config/features';
const messaging=()=>import('firebase/messaging');
import {httpsCallable} from 'firebase/functions';
import {signOut} from 'firebase/auth';
import {auth,functions} from '../../app/firebase';
export type Device={id:string;label:string;prefs:string[];updatedAt:number};
export const manage=async<T>(data:object)=>(await httpsCallable<object,T>(functions,'managePushDevice',{timeout:30000})(data)).data;
const key='hh-push-device';
export function localDevice():{uid:string;id:string}|null{try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
import { registerWorker, workerURL, isOurWorker, rootScope } from '../../shared/pwa/registerWorker';
async function registration(){
  const url=workerURL();
  const reg=await registerWorker();
  if(!reg)throw Error('Service Worker không khả dụng');
  const expected=new URL(url,location.origin).href;
  await new Promise<void>((resolve,reject)=>{
    const check=()=>{if(reg.active?.scriptURL===expected&&reg.active.state==='activated'&&!reg.waiting&&!reg.installing){clearInterval(timer);clearTimeout(timeout);resolve();}};
    const timer=setInterval(check,100);
    const timeout=setTimeout(()=>{clearInterval(timer);reject(Error('Service Worker mới chưa kích hoạt'));},20000);
    check();
  });
  for(const r of await navigator.serviceWorker.getRegistrations()){
    if(r.scope===new URL('/firebase-cloud-messaging-push-scope',location.origin).href&&isOurWorker(r)){
      await (await r.pushManager.getSubscription())?.unsubscribe();
      await r.unregister();
    }
  }
  return reg;
}
const preference=(uid:string)=>'hh-push-enabled:'+uid;
const enabled=(uid:string)=>localStorage.getItem(preference(uid))==='yes'||(localStorage.getItem(preference(uid))===null&&localDevice()?.uid===uid);
let queue:Promise<unknown>=Promise.resolve();
function serial<T>(fn:()=>Promise<T>):Promise<T>{const next=queue.then(fn,fn);queue=next.catch(()=>{});return next;}
function bounded<T>(p:Promise<T>,ms=30000):Promise<T>{return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Kết nối quá thời gian. Hệ thống sẽ thử lại khi mở ứng dụng.')),ms);p.then(v=>{clearTimeout(timer);resolve(v)},e=>{clearTimeout(timer);reject(e)});});}
async function connect(uid:string){
  if(auth.currentUser?.uid!==uid||!enabled(uid))return;
  if(!('Notification' in window)||Notification.permission!=='granted')return;
  const {getMessaging,getToken,isSupported}=await messaging();
  if(!await isSupported())return;
  const vapidKey=import.meta.env.VITE_FIREBASE_VAPID_KEY;if(!vapidKey)throw Error('Chưa cấu hình VAPID');
  const reg=await timed('push.worker_ready',()=>bounded(registration()));
  const token=await timed('push.token',()=>bounded(getToken(getMessaging(),{vapidKey,serviceWorkerRegistration:reg})));
  if(!token)throw Error('FCM không trả về token');
  if(auth.currentUser?.uid!==uid||!enabled(uid))return;
  const old=localDevice();
  const result=await timed('push.register_device',()=>manage<{id:string}>({action:'register',token,previousId:old?.uid===uid?old.id:undefined,label:navigator.userAgent.includes('iPhone')?'iPhone':navigator.userAgent.includes('Android')?'Android':navigator.userAgent.includes('Windows')?'Windows – trình duyệt':'Trình duyệt'}));
  localStorage.setItem(key,JSON.stringify({uid,id:result.id}));
  return result.id;
}
export async function enablePush(){
  if(!FEATURES.pushNotifications)throw Error('Thông báo thiết bị chưa được mở.');
  const uid=auth.currentUser?.uid;if(!uid)throw Error('Cần đăng nhập');
  if(!window.isSecureContext||!('Notification' in window)||!('serviceWorker' in navigator))throw Error('Thiết bị chưa hỗ trợ thông báo');
  if(!import.meta.env.VITE_FIREBASE_VAPID_KEY)throw Error('Chưa cấu hình VITE_FIREBASE_VAPID_KEY');
  if(await bounded(Notification.requestPermission())!=='granted')throw Error('Chưa cấp quyền thông báo');
  localStorage.setItem(preference(uid),'yes');
  return serial(async()=>{const id=await connect(uid);if(!id)throw Error('Không thể đăng ký thiết bị. Kiểm tra quyền thông báo và đăng nhập.');return id;});
}
export async function removeDevice(id:string){
  const uid=auth.currentUser?.uid;
  if(uid&&localDevice()?.id===id)localStorage.setItem(preference(uid),'no');
  return serial(async()=>{await manage({action:'remove',id});if(localDevice()?.id===id)localStorage.removeItem(key);});
}
export async function logoutWithPush(){
  const uid=auth.currentUser?.uid;
  try{await serial(async()=>{const local=localDevice();if(local&&local.uid===uid){if(uid&&enabled(uid))localStorage.setItem(preference(uid),'yes');await manage({action:'remove',id:local.id});localStorage.removeItem(key);}await leavePresence();await signOut(auth);});}catch{alert('Không thể hủy nhận thông báo. Kiểm tra kết nối rồi đăng xuất lại.');return;}syncBadge(0);
}
let lastAttempt=0,lastUid='',pending=false;
let restoreTimer:number|undefined;
function cancelRestore(){if(restoreTimer!==undefined)window.clearTimeout(restoreTimer);restoreTimer=undefined;}
function scheduleRestore(){if(restoreTimer!==undefined)return;restoreTimer=window.setTimeout(()=>{restoreTimer=undefined;restore(true);},4000);}
function restore(force=false){if(!FEATURES.pushNotifications)return;const uid=auth.currentUser?.uid;if(!uid||!enabled(uid)||pending||(!force&&uid===lastUid&&Date.now()-lastAttempt<60000))return;lastUid=uid;lastAttempt=Date.now();pending=true;void timed('push.restore',()=>serial(()=>connect(uid))).catch(e=>console.warn('[HAEdu Push] restore',e)).finally(()=>{pending=false;});}
export function syncBadge(count:number){const n=navigator as Navigator&{setAppBadge?:(n:number)=>Promise<void>;clearAppBadge?:()=>Promise<void>};void (count?n.setAppBadge?.(count):n.clearAppBadge?.())?.catch(()=>{});}
// Explicit lifecycle: no timers or listeners on module import.
export function startPushLifecycle(uid:string):()=>void {
  if(!FEATURES.pushNotifications||auth.currentUser?.uid!==uid)return ()=>{};
  record('push.init',performance.now());
  let disposed=false;
  let stopForeground:(()=>void)|undefined;
  const valid=()=>!disposed&&auth.currentUser?.uid===uid;
  const visible=()=>{if(valid()&&document.visibilityState==='visible'&&restoreTimer===undefined)restore();};
  const online=()=>{if(valid()&&restoreTimer===undefined)restore(true);};
  scheduleRestore();
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('online',online);
  window.addEventListener('pageshow',visible);
  const foregroundTimer=window.setTimeout(()=>{void messaging().then(async ({isSupported,onMessage,getMessaging})=>{
    if(!await isSupported()||!valid())return;
    stopForeground=onMessage(getMessaging(),async payload=>{
      const local=localDevice();
      if(!valid()||local?.uid!==uid||!enabled(uid)||payload.data?.uid!==uid)return;
      if(document.visibilityState==='visible')return;
      const reg=(await navigator.serviceWorker.getRegistrations()).find(r=>r.scope===rootScope&&isOurWorker(r));
      if(!valid()||!reg?.active)return;
      await reg.showNotification('HAEdu',{body:'Bạn có thông báo mới. Mở HAEdu để xem.',icon:'/pwa-192.png',tag:payload.data?.id||payload.messageId||'ctedu',data:{id:payload.data?.id,uid}});
    });
  }).catch(e=>console.warn('[HAEdu Push] foreground setup',e));},4000);
  return ()=>{disposed=true;cancelRestore();window.clearTimeout(foregroundTimer);stopForeground?.();document.removeEventListener('visibilitychange',visible);window.removeEventListener('online',online);window.removeEventListener('pageshow',visible);};
}
