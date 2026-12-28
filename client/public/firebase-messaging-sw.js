const config = {};
Object.assign(config, Object.fromEntries(new URL(self.location.href).searchParams));
// Build manifest is same-origin and contains public assets only.
try { importScripts('/ctedu-cache-manifest.js'); } catch (e) { console.warn('[HAEdu cache] manifest unavailable', e); }
const spec=self.CTEDU_CACHE;
const prefix='ctedu-shell-';
const cacheName=prefix+(spec?.version||'disabled');
self.addEventListener('install', event => event.waitUntil((async()=>{
  if(spec?.enabled){
    const cache=await caches.open(cacheName);
    await cache.addAll(spec.files.map(url=>new Request(url,{cache:'reload'})));
  }
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async()=>{
  // Retain older builds for open tabs; remove all on explicit rollback.
  if(!spec?.enabled)for(const key of await caches.keys())if(key.startsWith(prefix))await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event=>{
  if(!spec?.enabled||event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin)return;
  if(event.request.mode==='navigate'){
    event.respondWith((async()=>{try{const cache=await caches.open(cacheName);const hit=await cache.match('/index.html');if(hit)return hit;}catch{}return fetch(event.request);})());
    return;
  }
  if(!/^\/assets\/[A-Za-z0-9_.-]+\.(js|css|woff2?|png|webp|svg)$/.test(url.pathname)&&!spec.files.includes(url.pathname))return;
  if(url.search)return;
  event.respondWith((async()=>{
    try{
      const cache=await caches.open(cacheName);
      const hit=await cache.match(event.request);if(hit)return hit;
      // An open tab may still reference an older hashed chunk.
      if(url.pathname.startsWith('/assets/'))for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName){const old=await (await caches.open(key)).match(event.request);if(old)return old;}
      const response=await fetch(event.request);
      if(response.ok&&!response.redirected&&!response.headers.get('content-type')?.includes('text/html'))try{await cache.put(event.request,response.clone());}catch{}
      return response;
    }catch{return fetch(event.request);}
  })());
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { id, uid } = event.notification.data || {};
  const url = new URL("/", self.location.origin);
  if (id && uid) {
    url.searchParams.set("notice", id);
    url.searchParams.set("recipient", uid);
  }
  event.waitUntil(
    (async () => {
      const windows = await clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const existing = windows.find(
        (c) => new URL(c.url).origin === self.location.origin,
      );
      if (existing) {
        await existing.navigate(url.href);
        await existing.focus();
      } else await clients.openWindow(url.href);
    })(),
  );
});
if (config.projectId && config.apiKey && config.appId && config.messagingSenderId) {
try {
importScripts(
  "https://www.gstatic.com/firebasejs/11.0.0/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/11.0.0/firebase-messaging-compat.js",
);

firebase.initializeApp(config);
firebase.messaging().onBackgroundMessage((payload) => {
  console.info("[HAEdu Push] background received");
  if (payload.notification) return; // FCM already displays notification messages.
  const d = payload.data || {};
  return self.registration.showNotification("HAEdu", {
    body: "Bạn có thông báo mới. Mở HAEdu để xem.",
    icon: "/pwa-192.png",
    tag: d.id || "ctedu",
    data: { id: d.id, uid: d.uid },
  });
});

} catch (e) { console.error('[HAEdu Push] initialization failed',e); }
}
