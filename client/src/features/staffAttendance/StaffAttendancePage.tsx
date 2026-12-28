import {useAttendanceMark} from '../../shared/performance/attendanceDiagnostics';
import {useStartupMark} from '../../shared/performance/startup';
import {timed,record,span} from '../../shared/performance/monitor';
import {createPortal} from 'react-dom';
import {useEffect,useRef,useState} from 'react';
import {httpsCallable} from 'firebase/functions';
import {startRegistration,startAuthentication} from '@simplewebauthn/browser';
import {CalendarClock,ScanFace,Smartphone,MapPin,RefreshCw,CheckCircle2,X,LoaderCircle,XCircle,Lock,LogIn,LogOut,Clock} from 'lucide-react';
import {auth,functions} from '../../app/firebase';
import {onAuthStateChanged} from 'firebase/auth';
import {toast} from '../../shared/components/OperationFeedback';
import './staff-attendance-page.css';
// Rollback: set VITE_CTEDU_STAFF_FAST_CAPTURE=false and rebuild.
const CAPTURE_DELAY=import.meta.env.VITE_CTEDU_STAFF_FAST_CAPTURE==='false'?1300:500;
type Shift={id:string;siteName:string;startMinute:number;endMinute:number};
type Overview={enabled:boolean;assigned:boolean;day:string;device:string;face:string;shifts:Shift[];events:{id:string;action:string;shiftId:string}[]};
const overview=()=>httpsCallable<object,Overview>(functions,'startStaffAttendance')({action:'overview'});
// Display-only memory cache. Never authorizes a punch or device registration.
const TTL=60_000;
const localDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let cached:{uid:string;data:Overview;at:number}|null=null;
let pendingOverview:{uid:string;day:string;promise:ReturnType<typeof overview>}|null=null;
let generation=0;
let prepared:{uid:string;at:number;data:Overview}|null=null;
let preloadScope='';
export function setStaffPreloadScope(scope:string){if(scope!==preloadScope){preloadScope=scope;invalidateOverview();}}
export async function preloadStaffOverview(uid:string,scope:string){
 if(!uid||auth.currentUser?.uid!==uid||!scope||scope!==preloadScope)return;
 if(prepared?.uid===uid&&prepared.data.day===localDay()&&Date.now()-prepared.at<15000)return;
 const request=requestOverview(uid);
 const requestVersion=generation;
 const r=await request;
 if(scope===preloadScope&&auth.currentUser?.uid===uid&&generation===requestVersion&&r.data.day===localDay())prepared={uid,at:Date.now(),data:r.data};
}
function takePrepared(uid:string){const p=prepared;return p?.uid===uid&&p.data.day===localDay()&&Date.now()-p.at<15000?p.data:null;}

function invalidateOverview(){generation++;cached=null;pendingOverview=null;prepared=null;}
let observedUid=auth.currentUser?.uid??'';
onAuthStateChanged(auth,user=>{const uid=user?.uid??'';if(uid!==observedUid){observedUid=uid;invalidateOverview();}});
function readOverview(uid:string){return cached?.uid===uid&&cached.data.day===localDay()&&Date.now()-cached.at<TTL?cached.data:null;}
function requestOverview(uid:string,force=false){
 const day=localDay();
 if(force)prepared=null;
 if(!force&&pendingOverview?.uid===uid&&pendingOverview.day===day){record('staff.overview.reuse',0,'inflight');return pendingOverview.promise;}
 prepared=null;
 const version=++generation;
 const promise=timed('staff.overview',overview);
 pendingOverview={uid,day,promise};
 void promise.then(r=>{if(version===generation&&auth.currentUser?.uid===uid&&r.data.day===localDay())cached={uid,data:r.data,at:Date.now()};},()=>{}).finally(()=>{if(pendingOverview?.promise===promise)pendingOverview=null;});
 return promise;
}
const device=(data:object)=>httpsCallable(functions,'manageStaffPasskey')(data);
const gps=()=>new Promise<{lat:number;lng:number;accuracy:number}>((resolve,reject)=>navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy}),()=>reject(new Error('Không lấy được vị trí. Hãy bật GPS và cấp quyền vị trí.')),{enableHighAccuracy:true,maximumAge:0,timeout:15000}));
const time=(m:number)=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
export function StaffAttendancePage(){
 const uid=auth.currentUser?.uid??'';
 const [verified,V]=useState(false),[refreshing,F]=useState(true),[overviewError,OE]=useState(false);
 const [data,D]=useState<Overview|null>(()=>readOverview(uid)),[busy,B]=useState(false),[message,M]=useState(''),[error,E]=useState(false),[camera,C]=useState(false),[modal,Q]=useState(false),[ready,R]=useState(false),[success,U]=useState(false);
 useAttendanceMark('staff.first_frame',true);
 useAttendanceMark('staff.first_content',!!data||overviewError,data?'ok':'error');
 useStartupMark('app.ready',!!data||overviewError,'/staff-attendance',data?'ok':'error');
 const transactionEnd=useRef<ReturnType<typeof span>|null>(null);
 const cameraEnd=useRef<ReturnType<typeof span>|null>(null);
 const endAttempt=(outcome:string)=>{cameraEnd.current?.(outcome);cameraEnd.current=null;transactionEnd.current?.(outcome);transactionEnd.current=null;};
 useEffect(()=>()=>{cameraEnd.current?.('unmount');transactionEnd.current?.('unmount');},[]);
 const attemptLocation=useRef<{value:Awaited<ReturnType<typeof gps>>;at:number}|null>(null);
 const active=useRef<{shiftId:string;action:'checkIn'|'checkOut'}|null>(null);
 const notified=useRef(false);
 useEffect(()=>{if(modal||busy||!message||notified.current||(!error&&!success&&!message.startsWith('Đã đăng ký')))return;notified.current=true;toast(error?'error':success?'success':'info',message);},[modal,busy,message,error,success]);
 const captureRef=useRef<()=>void>(()=>{}),lock=useRef(false),video=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null),session=useRef(''),alive=useRef(true);
 const stop=()=>{stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;};
 const overviewSequence=useRef(0);
 const dayRef=useRef(localDay());
 useEffect(()=>{alive.current=true;void refresh(false,true);const resume=()=>{if(document.visibilityState==='visible'&&!lock.current)void refresh();};document.addEventListener('visibilitychange',resume);const timer=window.setInterval(()=>{if(!lock.current&&dayRef.current!==localDay()){D(null);void refresh(true);}},1000);return()=>{alive.current=false;overviewSequence.current++;document.removeEventListener('visibilitychange',resume);window.clearInterval(timer);stop();};},[uid]);
 async function refresh(force=false,initial=false){const sequence=++overviewSequence.current;dayRef.current=localDay();D(old=>old?.day===dayRef.current?old:null);V(false);F(true);OE(false);if(!uid){F(false);OE(true);return;}try{const ready=initial&&!force?takePrepared(uid):null;if(ready)record('staff.overview.reuse',0,'prepared');const r=ready??(await requestOverview(uid,force)).data;if(!alive.current||sequence!==overviewSequence.current||auth.currentUser?.uid!==uid)return;if(r.day!==localDay()){D(null);OE(true);return;}D(r);V(true);}catch(e){if(alive.current&&sequence===overviewSequence.current){OE(true);const code=(e as {code?:string})?.code;if(code==='functions/permission-denied'||code==='functions/unauthenticated'){invalidateOverview();D(null);}}}finally{if(alive.current&&sequence===overviewSequence.current)F(false);}}
 async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;notified.current=false;B(true);E(false);try{await fn();}catch(e){endAttempt('error');E(true);M(e instanceof Error?e.message:'Thao tác chưa hoàn tất.');stop();C(false);R(false);session.current='';attemptLocation.current=null;}finally{lock.current=false;B(false);}}
 const register=()=>{if(!verified||data?.day!==localDay())return;return run(async()=>{U(false);M('Đang chuẩn bị đăng ký thiết bị…');const r=(await device({action:'start'})).data as {sessionId:string;options:Parameters<typeof startRegistration>[0]['optionsJSON']};const response=await startRegistration({optionsJSON:r.options});await device({action:'finish',sessionId:r.sessionId,response});M('Đã đăng ký. Vui lòng chờ quản lý phê duyệt.');invalidateOverview();await refresh(true);});};
 const begin=(shift:string,action:'checkIn'|'checkOut')=>{if(!verified||data?.day!==localDay())return;return run(async()=>{transactionEnd.current=span('staff.transaction.total');attemptLocation.current=null;active.current={shiftId:shift,action};Q(true);U(false);R(false);M('Đang kiểm tra vị trí…');const location=await timed('staff.gps',gps);attemptLocation.current={value:location,at:Date.now()};const r=(await timed('staff.start',()=>httpsCallable<object,{sessionId:string;options:Parameters<typeof startAuthentication>[0]['optionsJSON']}>(functions,'startStaffAttendance')({action,shiftId:shift,location}))).data;M('Vui lòng xác thực trên thiết bị…');const response=await timed('staff.passkey.device',()=>startAuthentication({optionsJSON:r.options}));await timed('staff.passkey.server',()=>httpsCallable(functions,'verifyStaffPasskey')({sessionId:r.sessionId,response}));session.current=r.sessionId;M('Đưa khuôn mặt vào camera.');const media=await timed('staff.camera.open',()=>navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false}));if(!alive.current){media.getTracks().forEach(t=>t.stop());return;}cameraEnd.current=span('staff.camera.stream_to_playing');stream.current=media;C(true);});};
 useEffect(()=>{if(!modal)return;const previous=document.body.style.overflow;document.body.style.overflow="hidden";return()=>{document.body.style.overflow=previous;};},[modal]);
 useEffect(()=>{if(!modal||busy||camera||(!success&&!error))return;const timer=window.setTimeout(()=>{stop();C(false);R(false);Q(false);session.current='';attemptLocation.current=null;},2000);return()=>window.clearTimeout(timer);},[modal,busy,camera,success,error]);
 useEffect(()=>{if(camera&&video.current&&stream.current){video.current.srcObject=stream.current;void video.current.play().catch(()=>{});}},[camera]);
 const capture=()=>run(async()=>{const target=active.current;if(!target)throw new Error('Không có lượt chấm công.');const {shiftId:shift,action}=target;const v=video.current;if(!v||!v.videoWidth)throw new Error('Camera chưa sẵn sàng.');const encodeEnd=span('staff.capture.encode');const canvas=document.createElement('canvas');const scale=Math.min(1,640/Math.max(v.videoWidth,v.videoHeight));canvas.width=Math.round(v.videoWidth*scale);canvas.height=Math.round(v.videoHeight*scale);const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Không thể chụp ảnh.');ctx.drawImage(v,0,0,canvas.width,canvas.height);const image=canvas.toDataURL('image/jpeg',.82);encodeEnd();stop();C(false);R(false);M('Đang xác thực khuôn mặt và lưu chấm công…');const fix=attemptLocation.current;attemptLocation.current=null;if(!fix||Date.now()-fix.at>60000)throw new Error('Vị trí đã hết hiệu lực. Vui lòng thực hiện lại lượt chấm công.');const location=fix.value;await timed('staff.finish',()=>httpsCallable(functions,'finishStaffAttendance')({sessionId:session.current,image,location}));session.current='';attemptLocation.current=null;endAttempt('ok');M('Chấm công thành công.');U(true);D(old=>old?{...old,events:[...old.events,{id:`${shift}_${action}`,shiftId:shift,action}]}:old);invalidateOverview();void refresh(true);});
 captureRef.current=capture;
 useEffect(()=>{if(!camera||!ready||busy||!modal)return;const delayEnd=span('staff.capture.delay');const timer=window.setTimeout(()=>{delayEnd();captureRef.current();},CAPTURE_DELAY);return()=>{window.clearTimeout(timer);};},[camera,ready,busy,modal]);
 useEffect(()=>{if(!camera||ready||busy)return;const timer=window.setTimeout(()=>{stop();C(false);R(false);E(true);endAttempt('camera-timeout');M('Camera không hiển thị hình ảnh. Vui lòng thử lại.');session.current='';attemptLocation.current=null;},15000);return()=>window.clearTimeout(timer);},[camera,ready,busy]);
 const has=(id:string,a:string)=>!!data?.events.some(e=>e.shiftId===id&&e.action===a);
 const shifts=[...(data?.shifts??[])].sort((a,b)=>a.startMinute-b.startMinute||a.id.localeCompare(b.id)),missingIn=shifts.filter(s=>!has(s.id,'checkIn')).length,missingOut=shifts.filter(s=>!has(s.id,'checkOut')).length,total=shifts.length*2,marked=total-missingIn-missingOut;
 const available=verified&&data?.day===localDay()&&!!data?.enabled&&!!data.assigned&&data.device==='approved'&&data.face==='validated'&&marked<total;
 const next=shifts.flatMap(s=>(['checkIn','checkOut'] as const).map(action=>({shiftId:s.id,action}))).find(e=>!has(e.shiftId,e.action));
 return <section className="staff-clock"><div className="sc-heading"><CalendarClock/><h2>Chấm công nhân sự</h2><button disabled={busy||camera||modal||refreshing} onClick={()=>void refresh(true)} aria-label="Tải lại"><RefreshCw size={18}/></button></div>{!data?<p role={overviewError?"alert":"status"}>{overviewError?"Không tải được thông tin chấm công. Vui lòng nhấn Tải lại.":"Đang tải thông tin chấm công…"}</p>:<>{refreshing&&<p role="status">Đang cập nhật thông tin chấm công…</p>}{overviewError&&<p role="alert">Chưa xác nhận được dữ liệu mới. Vui lòng tải lại trước khi chấm công.</p>}<div className="sc-card"><strong>{data.day.split('-').reverse().join('/')}</strong><p>{data.enabled?'Chấm công đang hoạt động':'Đang chuẩn bị · Chưa kích hoạt chấm công'}</p><div className="sc-readiness"><p className={"sc-status "+(data.device==='approved'?'sc-ok':data.device==='revoked'?'sc-bad':'sc-wait')}><Smartphone size={18}/> Thiết bị: {({missing:'Chưa đăng ký',pending:'Chờ phê duyệt',approved:'Đã phê duyệt',revoked:'Đã thu hồi'} as Record<string,string>)[data.device]??data.device}</p><p className={"sc-status "+(data.face==='validated'?'sc-ok':'sc-wait')}><ScanFace size={18}/> Khuôn mặt: {data.face==='validated'?'Đã xác thực':'Chưa xác thực'}</p></div>{available&&<p className="sc-status sc-ok"><CheckCircle2 size={18}/> Sẵn sàng chấm công</p>}{['missing','revoked'].includes(data.device)&&<button disabled={busy||!verified||!data.assigned||data.day!==localDay()} onClick={register}>Đăng ký thiết bị cá nhân</button>}{!data.assigned&&<p>Liên hệ quản lý để được phân công lịch làm việc.</p>}</div><div className="sc-card sc-progress"><div className="sc-progress-heading"><strong>Tiến độ hôm nay</strong><b>{marked}/{total} lượt</b></div><progress aria-label="Tiến độ chấm công hôm nay" value={marked} max={total||1}/><div className="sc-progress-caption"><span>{total?`Chưa vào: ${missingIn} · Chưa ra: ${missingOut}`:'Không có ca làm việc hôm nay'}</span><span>{total?Math.round(marked/total*100):0}%</span></div></div><div className="sc-sequence">{shifts.map((s,i)=>{const count=Number(has(s.id,'checkIn'))+Number(has(s.id,'checkOut'));return <div className="sc-card sc-shift" key={s.id}><div className="sc-shift-title"><Clock size={20}/><div><strong>Ca {i+1} · {time(s.startMinute)} – {time(s.endMinute)}</strong><p><MapPin size={14}/>{s.siteName}</p></div><span className={count===2?'sc-ok':'sc-wait'}>{count}/2 lượt</span></div>{(['checkIn','checkOut'] as const).map((a,j)=>{const done=has(s.id,a),current=next?.shiftId===s.id&&next.action===a,enabled=current&&available&&!busy&&!camera&&!modal;const Icon=done?CheckCircle2:current?(a==='checkIn'?LogIn:LogOut):Lock;return <button key={a} className={'sc-step '+(done?'sc-step-done':current?'sc-step-next':'sc-step-locked')} disabled={!enabled} onClick={()=>begin(s.id,a)}><Icon size={21}/><span><strong>{String(i*2+j+1).padStart(2,'0')}. {a==='checkIn'?'Vào làm':'Ra về'}</strong><small>{done?'Đã chấm công':current?(available?'Chấm công ngay':'Chưa đủ điều kiện'):'Chờ hoàn thành lượt trước'}</small></span>{current&&available&&<ScanFace size={23}/>}</button>})}</div>})}{total>0&&marked===total&&<p className="sc-status sc-ok"><CheckCircle2 size={18}/> Đã hoàn thành chấm công hôm nay</p>}</div></>}{modal&&createPortal(<div className="sc-scan-overlay"><div className="sc-scan-dialog" role="dialog" aria-modal="true" aria-label="Xác thực khuôn mặt"><div className="sc-scan-top"><strong>Xác thực chấm công</strong><button aria-label="Đóng" disabled={busy} onClick={()=>{endAttempt('cancelled');stop();C(false);R(false);Q(false);session.current='';attemptLocation.current=null;}}><X/></button></div><h2>{success?'Chấm công thành công':camera?'Đưa khuôn mặt vào khung':error?'Chưa hoàn tất':'Đang xác thực'}</h2><div className={'sc-scan-ring '+(busy||camera?'sc-spinning ':'')+(error?'sc-failed':success?'sc-succeeded':'')}><div className="sc-scan-inner">{camera?<video ref={video} autoPlay playsInline muted onPlaying={()=>{cameraEnd.current?.();cameraEnd.current=null;R(true);}}/>:success?<CheckCircle2 size={76}/>:error?<XCircle size={76}/>:<LoaderCircle className="sc-loader" size={64}/>}</div></div><p role={error?'alert':'status'}>{message}</p>{!busy&&!camera&&<button className="sc-scan-confirm" onClick={()=>{Q(false);}}>Quay về trang chấm công</button>}{!busy&&!camera&&(success||error)&&<div className="sc-return"><span>Tự động quay về sau 2 giây</span><div className="sc-return-track"><i/></div></div>}<small><ScanFace size={15}/> GPS · Passkey · Face AI</small></div></div>,document.body)}</section>;
}
