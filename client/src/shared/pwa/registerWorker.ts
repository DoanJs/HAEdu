import { getApp } from 'firebase/app';
import { record } from '../performance/monitor';
export const rootScope=new URL('/',location.origin).href;
const workerPath='/firebase-messaging-sw.js';
export const isOurWorker=(r:ServiceWorkerRegistration)=>[r.active,r.waiting,r.installing].some(w=>w&&new URL(w.scriptURL).pathname===workerPath);
export function workerURL(){
  const {apiKey,appId,projectId,messagingSenderId}=getApp().options;
  if(projectId!=='haedu-754c5'||!apiKey||!appId||!messagingSenderId||appId==='1:123:web:demo')throw Error('Thiếu Firebase Web Config thực tế');
  return workerPath+'?'+new URLSearchParams({apiKey,appId,projectId,messagingSenderId,v:'09.9.2'});
}
let pending:Promise<ServiceWorkerRegistration|undefined>|undefined;
export function registerWorker(){
  if(!('serviceWorker' in navigator)||!window.isSecureContext)return Promise.resolve(undefined);
  if(pending)return pending;
  const start=performance.now();
  pending=(async()=>{
    const url=workerURL();
    const existing=(await navigator.serviceWorker.getRegistrations()).find(r=>r.scope===rootScope);
    if(existing&&!isOurWorker(existing))throw Error('Đã có Service Worker khác tại scope /');
    return navigator.serviceWorker.register(url,{scope:'/',updateViaCache:'none'});
  })().then(reg=>{record('pwa.register',performance.now()-start);return reg;},e=>{record('pwa.register',performance.now()-start,'error');throw e;}).finally(()=>{pending=undefined;});
  return pending;
}
export function scheduleWorker(){
  if(!import.meta.env.PROD)return;
  const run=()=>{void registerWorker().catch(e=>console.warn('[HAEdu PWA]',e));};
  if(document.readyState==='complete')setTimeout(run,0);
  else window.addEventListener('load',run,{once:true});
}
