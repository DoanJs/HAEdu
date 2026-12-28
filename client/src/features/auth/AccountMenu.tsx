import {lazy,Suspense,useEffect,useRef,useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {Bell,ChevronDown,KeyRound,LogOut,UserRound,X} from 'lucide-react';
import {EmailAuthProvider,reauthenticateWithCredential,updatePassword} from 'firebase/auth';
import {useLocation} from 'react-router-dom';
import {auth} from '../../app/firebase';
import {UserAvatar} from '../../shared/components/UserIdentity';
import {useAuth} from './AuthProvider';
import './account-menu-v2.css';
const PushSettings=lazy(()=>import('../push/PushSettings').then(m=>({default:m.PushSettings})));
type Panel='profile'|'push'|'password';
function PasswordForm({close}:{close:()=>void}){
 const {user}=useAuth();
 const [old,O]=useState(''),[next,N]=useState(''),[repeat,R]=useState(''),[show,V]=useState(false),[busy,B]=useState(false),[message,M]=useState(''),[success,S]=useState(false);
 const lock=useRef(false);
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current)return;M('');
  if(!user?.email||auth.currentUser?.uid!==user.uid||!user.providerData.some(p=>p.providerId==='password')){M('Tài khoản không hỗ trợ đổi mật khẩu tại đây.');return;}
  if(next.length<8||next!==repeat||next===old){M('Mật khẩu mới phải từ 8 ký tự, khác mật khẩu cũ và khớp xác nhận.');return;}
  lock.current=true;B(true);
  try{await reauthenticateWithCredential(user,EmailAuthProvider.credential(user.email,old));if(auth.currentUser?.uid!==user.uid)throw new Error('session-changed');await updatePassword(user,next);O('');N('');R('');S(true);M('Đổi mật khẩu thành công.');}
  catch(e){const code=(e as {code?:string})?.code;M(code==='auth/wrong-password'||code==='auth/invalid-credential'||code==='auth/invalid-login-credentials'?'Mật khẩu hiện tại không đúng.':code==='auth/weak-password'||code==='auth/password-does-not-meet-requirements'?'Mật khẩu mới chưa đáp ứng chính sách bảo mật.':code==='auth/too-many-requests'?'Quá nhiều lần thử. Vui lòng thử lại sau.':code==='auth/network-request-failed'?'Mất kết nối mạng. Vui lòng thử lại.':'Không thể đổi mật khẩu. Vui lòng đăng nhập lại và thử lại.');}
  finally{lock.current=false;B(false);}
 }
 return <form className="ctam-form" onSubmit={save}>{!success&&<><label>Mật khẩu hiện tại<input required autoComplete="current-password" type={show?'text':'password'} value={old} onChange={e=>O(e.target.value)} disabled={busy}/></label><label>Mật khẩu mới<input required minLength={8} autoComplete="new-password" type={show?'text':'password'} value={next} onChange={e=>N(e.target.value)} disabled={busy}/></label><label>Xác nhận mật khẩu mới<input required autoComplete="new-password" type={show?'text':'password'} value={repeat} onChange={e=>R(e.target.value)} disabled={busy}/></label><label className="ctam-show"><input type="checkbox" checked={show} onChange={e=>V(e.target.checked)}/> Hiện mật khẩu</label></>}{message&&<p className={success?'ctam-success':'ctam-error'} role={success?'status':'alert'}>{message}</p>}<div className="ctam-actions"><button type="button" disabled={busy} onClick={close}>{success?'Đóng':'Hủy'}</button>{!success&&<button className="primary" disabled={busy}>{busy?'Đang lưu…':'Lưu mật khẩu mới'}</button>}</div></form>;
}
export function AccountMenu({name,logout}:{name:string;logout:()=>void}){
 const {profile,user}=useAuth();const [open,O]=useState(false),[panel,P]=useState<Panel|null>(null);const root=useRef<HTMLDivElement>(null);const trigger=useRef<HTMLButtonElement>(null);const dialog=useRef<HTMLDialogElement>(null);const loc=useLocation();
 const avatar=profile?.avatarUrl||user?.photoURL||undefined;const role=profile?.globalPermissions.includes('users.manage')||profile?.roleIds?.includes('admin')?'Quản trị viên':'Giáo viên can thiệp';
 useEffect(()=>{O(false);P(null);},[loc.pathname]);
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!root.current?.contains(e.target))O(false);};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){O(false);trigger.current?.focus();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key);};},[open]);
 useEffect(()=>{if(panel&&dialog.current&&!dialog.current.open)dialog.current.showModal();},[panel]);
 function close(){P(null);trigger.current?.focus();}function select(p:Panel){O(false);P(p);}
 return <div className="ctam" ref={root}><button type="button" className="ctam-trigger" ref={trigger} aria-label="Tài khoản" aria-expanded={open} onClick={()=>O(v=>!v)}><UserAvatar name={name} id={user?.uid} avatarUrl={avatar}/><span className="ctam-name">{name}</span><ChevronDown size={15}/></button>{open&&<div className="ctam-menu"><div className="ctam-person"><UserAvatar name={name} id={user?.uid} avatarUrl={avatar}/><div><strong>{name}</strong><small>{role}</small></div></div><button onClick={()=>select('profile')}><UserRound size={18}/> Thông tin cá nhân</button><button onClick={()=>select('push')}><Bell size={18}/> Cài đặt thông báo</button><button onClick={()=>select('password')}><KeyRound size={18}/> Đổi mật khẩu</button><button className="ctam-logout" onClick={()=>{O(false);logout();}}><LogOut size={18}/> Đăng xuất</button></div>}{panel&&createPortal(<dialog ref={dialog} className="ctam-dialog" aria-labelledby="ctam-title" onCancel={e=>{e.preventDefault();if(panel!=='password')close();}}><div className="ctam-heading"><h2 id="ctam-title">{panel==='profile'?'Thông tin cá nhân':panel==='push'?'Cài đặt thông báo':'Đổi mật khẩu'}</h2>{panel!=='password'&&<button aria-label="Đóng" onClick={close}><X size={20}/></button>}</div><div className="ctam-body">{panel==='profile'?<div className="ctam-profile"><UserAvatar name={name} id={user?.uid} avatarUrl={avatar}/><strong>{name}</strong><span>{user?.email||'Chưa cập nhật email'}</span><span>{role}</span></div>:panel==='push'?<Suspense fallback={<p>Đang tải…</p>}><PushSettings/></Suspense>:<PasswordForm close={close}/>}</div></dialog>,document.body)}</div>;
}
