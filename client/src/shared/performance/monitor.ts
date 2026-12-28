type Entry={name:string;ms:number;outcome:string};
const entries:Entry[]=[];
export const enabled=()=>import.meta.env.VITE_DEBUG_PERFORMANCE==='true'||sessionStorageSafe();
function sessionStorageSafe(){try{return localStorage.getItem('ctedu:perf')==='1';}catch{return false;}}
export function record(name:string,ms:number,outcome='ok'){if(!enabled())return;const entry={name,ms:Math.round(ms),outcome};entries.push(entry);if(entries.length>300)entries.shift();console.info('[HAEdu perf]',entry);}
export function span(name:string){const start=performance.now();let done=false;return (outcome='ok')=>{if(!done){done=true;record(name,performance.now()-start,outcome);}};}
export async function timed<T>(name:string,fn:()=>Promise<T>):Promise<T>{const end=span(name);try{const result=await fn();end();return result;}catch(e){end('error');throw e;}}
export function installMonitor(){const api={enable(){try{localStorage.setItem('ctedu:perf','1');}catch{}},disable(){try{localStorage.removeItem('ctedu:perf');}catch{}},clear(){entries.length=0;},report(){return entries.slice();},print(){console.table(entries);}};Object.assign(window,{HAEduPerf:api});record('app.entry',performance.now());
for(const name of ['ctedu.html.head','ctedu.html.inline']){
 const mark=performance.getEntriesByName(name,'mark')[0];if(mark)record(name,mark.startTime);
}
const head=performance.getEntriesByName('ctedu.html.head','mark')[0];
if(head)record('startup.head_to_entry',performance.now()-head.startTime);
const capture=()=>{const n=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;if(n){for(const [name,ms] of Object.entries({workerStart:n.workerStart,fetchStart:n.fetchStart,requestStart:n.requestStart,responseStart:n.responseStart,responseEnd:n.responseEnd,domInteractive:n.domInteractive,loadEventEnd:n.loadEventEnd}))record('nav.'+name,ms);record('nav.ttfb',n.responseStart-n.requestStart);
if(n.workerStart>0&&n.responseStart>=n.workerStart)record('nav.worker_to_response',n.responseStart-n.workerStart);
record('nav.response_download',n.responseEnd-n.responseStart);}
for(const p of performance.getEntriesByType('paint'))record('paint.'+p.name,p.startTime);
record('pwa.controlled',0,navigator.serviceWorker?.controller?'yes':'no');
// Only public same-origin build assets; never log URL query strings or user data.
const assets=(performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(r=>{
 try{const u=new URL(r.name);return u.origin===location.origin&&/^\/assets\/[A-Za-z0-9_.-]+\.(js|css|mjs)$/.test(u.pathname);}catch{return false;}
});
record('startup.assets.count',assets.length,'count');
for(const r of assets.sort((a,b)=>b.duration-a.duration).slice(0,8)){
 const file=new URL(r.name).pathname.split('/').pop();
 record('asset.duration.'+file,r.duration,r.workerStart>0?'worker':'direct');
 record('asset.start.'+file,r.startTime);
}
};
if(document.readyState==='complete')setTimeout(capture,0);else window.addEventListener('load',()=>setTimeout(capture,0),{once:true});
}
