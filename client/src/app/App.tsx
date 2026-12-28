import {Navigate,useLocation} from 'react-router-dom';
import {StartupShell} from '../features/auth/StartupShell';
import {useStartupMark} from '../shared/performance/startup';
import {timed,record} from "../shared/performance/monitor";
import {FEATURES} from '../config/features';
import {ParentPortalDisabled} from '../features/parent/ParentPortalDisabled';
import {Eye,EyeOff,Mail,LockKeyhole,LogIn,LoaderCircle,ShieldCheck,AlertCircle} from 'lucide-react';
import {LoginScenery} from '../features/auth/LoginScenery';
import '../features/auth/login-welcome.css';
import {ConnectionScreen} from '../features/auth/ConnectionScreen';
import {PushLifecycle} from '../features/push/PushLifecycle';
async function logoutWithPush(){try{await (await import('../features/push/push')).logoutWithPush();}catch{alert('Không thể tải chức năng đăng xuất. Vui lòng thử lại.');}}

import {lazy,Suspense,useState,useEffect,type FormEvent} from 'react';
import {ModuleBoundary} from '../shared/performance/ModuleBoundary';
import {signInWithEmailAndPassword} from 'firebase/auth';
import {httpsCallable} from 'firebase/functions';
import {auth,functions} from './firebase';
import {useAuth} from '../features/auth/AuthProvider';
function shareModule<T>(load:()=>Promise<T>){let pending:Promise<T>|undefined;return ()=>pending??(pending=load().catch(e=>{pending=undefined;throw e;}));}
const loadStudio=shareModule(()=>import('../layouts/Studio'));
const loadCheckin=shareModule(()=>import('../features/checkin/Checkin'));
const loadAttendanceQuick=shareModule(()=>import('../features/attendanceQuick/AttendanceQuick'));
const attendancePreloadEnabled=import.meta.env.VITE_CTEDU_ATTENDANCE_PRELOAD!=='false';
const ChildrenPreload=lazy(()=>import('../features/launcher/ChildrenPreload').then(m=>({default:m.ChildrenPreload})).catch(()=>{record('launcher.preload.children',0,'module_error');return {default:()=>null};}));
let staffResource:typeof import('../features/staffAttendance/StaffAttendancePage')|undefined;
const loadStaffResource=shareModule(()=>import('../features/staffAttendance/StaffAttendancePage').then(m=>(staffResource=m))); 
const staffPreloadEnabled=import.meta.env.VITE_CTEDU_STAFF_PRELOAD!=='false';
function useStaffPreload(scope:string,uid:string,launcher:boolean){
 useEffect(()=>{if(!staffPreloadEnabled)return;staffResource?.setStaffPreloadScope(scope);},[scope]);
 useEffect(()=>{if(!staffPreloadEnabled||!preloadEnabled||!scope||!uid||!launcher)return;let cancelled=false;
 const timer=window.setTimeout(()=>{const c=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection;if(document.visibilityState!=='visible'||!navigator.onLine||c?.saveData||['slow-2g','2g'].includes(c?.effectiveType??''))return;
 void loadStaffResource().then(m=>{if(cancelled||document.visibilityState!=='visible')return;m.setStaffPreloadScope(scope);return timed('launcher.preload.staffOverview',()=>m.preloadStaffOverview(uid,scope));}).catch(()=>{});},500);
 return()=>{cancelled=true;window.clearTimeout(timer);};},[scope,uid,launcher]);
}
const preloadEnabled=import.meta.env.VITE_CTEDU_LAUNCHER_PRELOAD!=='false';
function useLauncherPreload(scope:string,launcher:boolean,workspace:boolean,checkinEnabled:boolean,attendanceEnabled:boolean){
 const [held,H]=useState('');
 useEffect(()=>{
  if(!scope||!preloadEnabled){H('');return;}
  if(!launcher){if(!workspace){H('');return;}const timer=window.setTimeout(()=>H(''),5000);return ()=>window.clearTimeout(timer);}
  let cancelled=false;let expiry:number|undefined;let attendanceTimer:number|undefined;
  const eligible=()=>{const c=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection;return document.visibilityState==='visible'&&navigator.onLine&&!c?.saveData&&!['slow-2g','2g'].includes(c?.effectiveType??'');};
  const start=()=>{if(cancelled||!eligible())return;H(scope);record('launcher.preload.start',0,'ok');void timed('launcher.preload.Studio',loadStudio).catch(()=>{});if(checkinEnabled)void timed('launcher.preload.Checkin',loadCheckin).catch(()=>{});if(attendanceEnabled&&attendancePreloadEnabled)attendanceTimer=window.setTimeout(()=>{if(!cancelled&&eligible())void timed('launcher.preload.AttendanceQuick',loadAttendanceQuick).catch(()=>{});},300);expiry=window.setTimeout(()=>H(''),30000);};
  const timer=window.setTimeout(start,400);
  const hide=()=>{if(document.visibilityState!=='visible'){cancelled=true;H('');}};
  document.addEventListener('visibilitychange',hide);
  return ()=>{cancelled=true;window.clearTimeout(timer);window.clearTimeout(expiry);window.clearTimeout(attendanceTimer);document.removeEventListener('visibilitychange',hide);};
 },[scope,launcher,workspace,checkinEnabled,attendanceEnabled]);
 return !!scope&&held===scope&&(launcher||workspace)&&preloadEnabled;
}
const Studio=lazy(()=>timed('module.Studio',loadStudio).then(m=>({default:m.Studio})));
const ParentPortal = lazy(() => timed("module.ParentPortal", () => import("../features/parent/ParentPortal")).then(m => ({ default: m.ParentPortal })));
const Checkin=lazy(()=>timed('module.Checkin',loadCheckin).then(m=>({default:m.Checkin})));
const AttendanceQuick=lazy(()=>timed('module.AttendanceQuick',loadAttendanceQuick).then(m=>({default:m.AttendanceQuick})));
const Launcher=lazy(()=>timed('module.Launcher',()=>import('../features/launcher/Launcher')).then(m=>({default:m.Launcher})));
export function App(){const {user,profile,loading,error,serverVerified}=useAuth();const {pathname,search,hash}=useLocation();const root=pathname==='/';const noticeParams=new URLSearchParams(search);const noticeEntry=root&&!!noticeParams.get('notice')&&!!noticeParams.get('recipient');const checkin=FEATURES.staffAttendance&&/^\/checkin\/?$/.test(pathname);const launcher=/^\/launcher\/?$/.test(pathname);const attendanceQuick=FEATURES.studentAttendance&&/^\/attendance-quick\/?$/.test(pathname);const staff=!!profile?.roleIds?.some(r=>r==='teacher'||r==='admin');const [email,E]=useState(''),[password,P]=useState(''),[message,M]=useState(''),[busy,B]=useState(false),[showPassword,setShowPassword]=useState(false);
useEffect(()=>{if(FEATURES.fastBootstrap&&user&&loading&&!checkin&&!launcher&&!attendanceQuick&&(!root||noticeEntry))void loadStudio().catch(()=>{});},[user,loading,checkin,launcher,attendanceQuick,root,noticeEntry]);
const preloadScope=user&&profile?.status==='active'&&serverVerified&&staff&&!loading&&!(profile.roleIds?.includes('parent')&&!profile.roleIds.includes('teacher')&&!profile.globalPermissions?.includes('users.manage'))?JSON.stringify([user.uid,[...(profile.globalPermissions??[])].sort(),[...(profile.roleIds??[])].sort()]):'';
useStaffPreload(FEATURES.staffAttendance?preloadScope:'',user?.uid??'',launcher);
const preload=useLauncherPreload(preloadScope,launcher,(/^\/workspace\/?$/.test(pathname)||attendanceQuick),FEATURES.staffAttendance,FEATURES.studentAttendance&&!!(profile?.roleIds?.includes('teacher')||profile?.globalPermissions?.includes('users.manage')));
const preloadNode=preload&&FEATURES.sharedRealtime?<Suspense fallback={null}><ChildrenPreload key={preloadScope} attendance={FEATURES.studentAttendance&&attendancePreloadEnabled&&import.meta.env.VITE_CTEDU_ATTENDANCE_DATA_PRELOAD!=='false'&&!!(profile?.roleIds?.includes('teacher')||profile?.globalPermissions?.includes('users.manage'))&&(launcher||attendanceQuick)}/></Suspense>:null;
useStartupMark('app.auth_ready',!loading,undefined,user&&!profile?'error':user?'ok':'signed_out');
async function login(e:FormEvent){e.preventDefault();B(true);M('');try{await signInWithEmailAndPassword(auth,email,password);P('');}catch{M('Đăng nhập thất bại. Kiểm tra thông tin tài khoản.');}finally{B(false);}}
if(loading)return FEATURES.instantShell ? <StartupShell/> : <ConnectionScreen/>;
if(user&&profile&&profile.roleIds?.includes('parent')&&!profile.roleIds.includes('teacher')&&!profile.globalPermissions?.includes('users.manage'))return FEATURES.parentPortal ? <ModuleBoundary key={user.uid}><Suspense fallback={<ConnectionScreen/>}><ParentPortal key={user.uid}/><PushLifecycle uid={user.uid}/></Suspense></ModuleBoundary> : <ParentPortalDisabled key={user.uid}/>;
if(user&&profile&&!FEATURES.parentPortal&&!profile.roleIds?.some(r=>r==='teacher'||r==='admin')&&!profile.globalPermissions?.includes('users.manage'))return <ParentPortalDisabled key={user.uid}/>;
// Keep legacy push entry URLs working; NotificationCenter verifies recipient and resolves the target.
if(user&&profile&&serverVerified&&staff&&root)return <Navigate to={{pathname:noticeEntry?'/workspace/':'/launcher/',search,hash}} replace/>;
if(launcher&&user&&profile&&serverVerified&&staff)return <>{preloadNode}<ModuleBoundary key={user.uid+':launcher'}><Suspense fallback={<ConnectionScreen/>}><Launcher name={profile.fullName||profile.displayName} avatar={profile.avatarUrl} checkinEnabled={FEATURES.staffAttendance} attendanceEnabled={FEATURES.studentAttendance&&!!(profile.roleIds?.includes('teacher')||profile.globalPermissions?.includes('users.manage'))} logout={logoutWithPush}/></Suspense></ModuleBoundary></>;
if(launcher&&user&&profile)return <Navigate to="/" replace/>;
if(checkin&&user&&profile&&serverVerified&&profile.roleIds?.some(r=>r==='teacher'||r==='admin'))return <ModuleBoundary key={user.uid+':checkin'}><Suspense fallback={<ConnectionScreen/>}><Checkin key={user.uid} name={profile.fullName||profile.displayName} avatar={profile.avatarUrl}/></Suspense></ModuleBoundary>;
if(attendanceQuick&&user&&profile){
 if(!serverVerified||profile.status!=='active')return <ConnectionScreen/>;
 if(!profile.roleIds?.includes('teacher')&&!profile.globalPermissions?.includes('users.manage'))return <Navigate to="/workspace/" replace/>;
 return <>{preloadNode}<ModuleBoundary key={user.uid+':attendance-quick'}><Suspense fallback={<ConnectionScreen/>}><AttendanceQuick key={preloadScope||user.uid} name={profile.fullName||profile.displayName} avatar={profile.avatarUrl}/></Suspense></ModuleBoundary></>;
}
if(user&&profile)return <>{preloadNode}<ModuleBoundary key={user.uid}><Suspense fallback={<ConnectionScreen/>}><Studio key={user.uid} name={profile.fullName||profile.displayName} preview={profile.globalPermissions?.includes('users.manage')===true} logout={()=>void logoutWithPush()} check={async()=>{try{await httpsCallable(functions,'getSession')();return 'Kết nối server thành công';}catch{return 'Kiểm tra server thất bại';}}}/><PushLifecycle uid={user.uid}/></Suspense></ModuleBoundary></>;
return <main className="hh-welcome"><div className="hh-welcome-shell"><section className="hh-welcome-scene"><div className="hh-welcome-brand"><img src="/haan-logo.png" alt="Logo Hạ An"/><span>HAEdu · Hạ An</span></div><h2>Mỗi bước nhỏ,<br/>một hành trình lớn.</h2><p>{FEATURES.parentPortal?'Đồng hành cùng sự phát triển của trẻ, kết nối gia đình và giáo viên.':'Đồng hành cùng sự phát triển của trẻ, kết nối đội ngũ giáo viên và quản lý.'}</p><LoginScenery/></section><section className="hh-welcome-panel"><div className="hh-welcome-heading"><img src="/haan-logo.png" alt="Logo Hạ An"/><h1>Trung Tâm Hỗ Trợ và Phát Triển Giáo Dục <strong>Hạ An</strong></h1><p>Chào mừng bạn trở lại!</p></div>{user?<><p role="alert">{error}</p><button className="hh-welcome-submit" onClick={()=>void logoutWithPush()}>Đăng xuất</button></>:<form onSubmit={login}><label htmlFor="hh-email">Email</label><div className="hh-welcome-field"><Mail size={19} aria-hidden="true"/><input id="hh-email" type="email" autoComplete="username" placeholder="Nhập email của bạn" required value={email} onChange={e=>E(e.target.value)}/></div><label htmlFor="hh-password">Mật khẩu</label><div className="hh-welcome-field"><LockKeyhole size={19} aria-hidden="true"/><input id="hh-password" type={showPassword?'text':'password'} autoComplete="current-password" placeholder="Nhập mật khẩu" required value={password} onChange={e=>P(e.target.value)}/><button type="button" className="hh-welcome-eye" aria-label={showPassword?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff size={19}/>:<Eye size={19}/>}</button></div>{message&&<div className="hh-welcome-error" role="alert"><AlertCircle size={18}/>{message}</div>}<button className="hh-welcome-submit" disabled={busy}>{busy?<LoaderCircle className="hh-welcome-spin" size={19}/>:<LogIn size={19}/>} {busy?'Đang đăng nhập…':'Đăng nhập'}</button></form>}<div className="hh-welcome-foot"><ShieldCheck size={16}/> Hệ thống quản lý giáo dục Hạ An</div></section></div></main>}
