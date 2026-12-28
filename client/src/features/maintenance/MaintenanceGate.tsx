import {useEffect, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {doc, onSnapshot} from 'firebase/firestore';
import {signInWithEmailAndPassword} from 'firebase/auth';
import {AlertCircle, ArrowLeft, CalendarClock, Clock3, LockKeyhole, LogIn, Pause, Play, RefreshCw, ShieldCheck, Wrench} from 'lucide-react';
import {auth, db} from '../../app/firebase';
import {FEATURES} from '../../config/features';
import {useAuth} from '../auth/AuthProvider';
import {ConnectionScreen} from '../auth/ConnectionScreen';
import {MAINTENANCE_PATH, formatMaintenanceTime, maintenancePhase, nextMaintenanceCheck, parseMaintenance, verifiedMaintenanceAdmin, type MaintenanceConfig} from './maintenanceModel';
import './maintenance.css';

type ReadState = {status: 'checking' | 'ready' | 'unavailable'; config: MaintenanceConfig | null};

function useMaintenanceStatus() {
  const [state, setState] = useState<ReadState>({status: 'checking', config: null});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState(s => ({...s, status: 'checking'}));
    // Auth is checked in parallel by the enclosing AuthProvider.
    const timeout = window.setTimeout(() => {
      if (alive) setState(s => s.status === 'checking' ? {...s, status: 'unavailable'} : s);
    }, 8000);
    const stop = onSnapshot(doc(db, ...MAINTENANCE_PATH), {includeMetadataChanges: true}, snap => {
      if (!alive || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
      window.clearTimeout(timeout);
      const config = parseMaintenance(snap.exists() ? snap.data() : undefined);
      // Don't interpret malformed config or an unverified cached off as reopening.
      setState(s => config ? {status: 'ready', config} : {...s, status: 'unavailable'});
    }, () => {
      if (!alive) return;
      window.clearTimeout(timeout);
      setState(s => ({...s, status: 'unavailable'}));
    });
    return () => {alive = false; window.clearTimeout(timeout); stop();};
  }, [attempt]);
  return {state, retry: () => setAttempt(v => v + 1)};
}

function useMaintenanceClock(config: MaintenanceConfig | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      const delay = nextMaintenanceCheck(config, Date.now());
      if (delay !== null) timer = window.setTimeout(refresh, Math.max(1, delay));
    };
    function refresh() { tick(v => v + 1); schedule(); }
    schedule();
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [config]);
  return Date.now();
}

function MaintenanceBanner({config, active, unavailable = false}: {config: MaintenanceConfig | null; active: boolean; unavailable?: boolean}) {
  const [paused, setPaused] = useState(false);
  const schedule = config?.startsAtMs !== null && config?.startsAtMs !== undefined
    ? formatMaintenanceTime(config.startsAtMs) : '';
  const text = unavailable
    ? 'Chưa xác minh được trạng thái bảo trì. Chỉ quản trị viên đã xác thực được vào hệ thống.'
    : active
      ? 'Hệ thống đang bảo trì · Chế độ quản trị. Giáo viên đang tạm ngừng truy cập.'
      : `Hệ thống sẽ bảo trì lúc ${schedule} (giờ Việt Nam). ${config?.message || 'Các cô vui lòng lưu công việc trước thời gian này.'}`;
  if (active || unavailable) return <div className="ct-maint-banner ct-maint-banner-admin" role="status">
    <ShieldCheck size={18} aria-hidden="true"/><span>{text}</span>
  </div>;
  return <div className="ct-maint-banner" role="region" aria-label="Thông báo bảo trì">
    <span className="ct-maint-banner-label"><CalendarClock size={19} aria-hidden="true"/><span>Thông báo</span></span>
    <div className={`ct-maint-banner-window${paused ? ' paused' : ''}`}>
      <span className="ct-maint-sr-only" role="status">{text}</span>
      <div className="ct-maint-banner-track" aria-hidden="true"><span>{text}</span><span>{text}</span></div>
    </div>
    <button type="button" className="ct-maint-pause" onClick={() => setPaused(v => !v)} aria-label={paused ? 'Tiếp tục chạy thông báo' : 'Tạm dừng chạy thông báo'}>
      {paused ? <Play size={16}/> : <Pause size={16}/>}
    </button>
  </div>;
}

function AdminSignIn({onBack}: {onBack: () => void}) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try { await signInWithEmailAndPassword(auth, email.trim(), password); setPassword(''); }
    catch { setError('Đăng nhập thất bại. Vui lòng kiểm tra thông tin tài khoản.'); }
    finally { setBusy(false); }
  }
  return <form className="ct-maint-admin-form" onSubmit={signIn}>
    <button type="button" className="ct-maint-back" disabled={busy} onClick={onBack}><ArrowLeft size={16}/> Quay lại</button>
    <h2><LockKeyhole size={17}/> Đăng nhập quản trị</h2>
    <p>Chỉ tài khoản Admin đang hoạt động mới được truy cập khi bảo trì.</p>
    <label>Email<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
    <label>Mật khẩu<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
    {error && <p className="ct-maint-error" role="alert">{error}</p>}
    <button className="ct-maint-primary" disabled={busy}><LogIn size={18}/>{busy ? 'Đang đăng nhập...' : 'Đăng nhập'}</button>
  </form>;
}

function MaintenanceScreen({config, unavailable, retry, checking}: {config: MaintenanceConfig | null; unavailable: boolean; retry: () => void; checking: boolean}) {
  const {user, loading} = useAuth();
  const [adminLogin, setAdminLogin] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState('');
  async function switchAccount() {
    if (switching) return;
    setSwitching(true); setSwitchError('');
    try {
      if (user) {
        await (await import('../push/push')).logoutWithPush();
        if (auth.currentUser) throw new Error('Logout incomplete');
      }
      setAdminLogin(true);
    } catch { setSwitchError('Không thể đổi tài khoản. Vui lòng thử lại.'); }
    finally { setSwitching(false); }
  }
  return <main className="ct-maint-screen">
    <div className="ct-maint-shell">
      <div className="ct-maint-brand"><img src="/haan-logo.png" alt="Logo Hạ An" width={52} height={52}/><div><strong>HAEdu</strong><small>Trung Tâm Hỗ Trợ và Phát Triển Giáo Dục Hạ An</small></div></div>
      <section className="ct-maint-card" aria-labelledby="ct-maint-heading">
        <div className="ct-maint-emblem" aria-hidden="true">{unavailable ? <AlertCircle size={44} strokeWidth={1.7}/> : <Wrench size={44} strokeWidth={1.7}/>}</div>
        <h1 id="ct-maint-heading">{unavailable ? 'Chưa kiểm tra được trạng thái hệ thống' : 'Hệ thống đang bảo trì'}</h1>
        <p className="ct-maint-message">{unavailable
          ? 'Vui lòng kiểm tra kết nối mạng và thử lại. Hệ thống cần xác minh trạng thái trước khi tiếp tục.'
          : config?.message || 'HAEdu đang được cập nhật để phục vụ các cô tốt hơn. Các cô vui lòng quay lại sau. Xin cảm ơn sự thông cảm!'}</p>
        {!unavailable && config?.expectedEndAtMs !== null && config?.expectedEndAtMs !== undefined &&
          <div className="ct-maint-time"><Clock3 size={21} aria-hidden="true"/><div><small>Dự kiến hoàn tất</small><strong>{formatMaintenanceTime(config.expectedEndAtMs)}</strong></div></div>}
        {!unavailable && <p className="ct-maint-reopen"><ShieldCheck size={16} aria-hidden="true"/> Hệ thống sẽ tự mở lại khi IT hoàn tất.</p>}
        <button type="button" className="ct-maint-retry" disabled={checking} onClick={retry}><RefreshCw size={17}/>{checking ? 'Đang kiểm tra...' : 'Kiểm tra lại'}</button>
        <div className="ct-maint-admin-access">
          {loading ? <small role="status">Đang xác thực tài khoản...</small> : !user && adminLogin
            ? <AdminSignIn onBack={() => setAdminLogin(false)}/>
            : <button type="button" className="ct-maint-admin-link" disabled={switching} onClick={() => void switchAccount()}>
                <LockKeyhole size={15}/>{switching ? 'Đang đổi tài khoản...' : user ? 'Đổi sang tài khoản quản trị' : 'Dành cho quản trị viên'}
              </button>}
          {!loading && user && !switching && <small>Chỉ tài khoản Admin được vào hệ thống lúc này.</small>}
          {switchError && <p className="ct-maint-error" role="alert">{switchError}</p>}
        </div>
      </section>
      <footer>HAEdu · Hạ An</footer>
    </div>
  </main>;
}

// A build may have been deployed during maintenance. Let the existing PWA
// worker check for an update, then reload once; never clear user caches or
// change the normal service-worker strategy. A slow worker cannot block reopening.
async function prepareMaintenanceReopen() {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  const old = sw.controller;
  const abort = new AbortController();
  let timer: number | undefined;
  try {
    await Promise.race([
      (async () => {
        const registration = await sw.getRegistration();
        if (!registration || abort.signal.aborted) return;
        await registration.update();
        if (abort.signal.aborted || !old || sw.controller !== old || (!registration.installing && !registration.waiting)) return;
        await new Promise<void>(resolve => {
          const done = () => resolve();
          sw.addEventListener('controllerchange', done, {once: true, signal: abort.signal});
          abort.signal.addEventListener('abort', done, {once: true});
          if (sw.controller !== old) done();
        });
      })(),
      new Promise<void>(resolve => {timer = window.setTimeout(resolve, 5000);}),
    ]);
  } catch {
    // Ordinary reload is still safe if update is unavailable.
  } finally {
    window.clearTimeout(timer);
    abort.abort();
  }
}

function MaintenanceReopening() {
  return <main className="ct-maint-screen"><section className="ct-maint-card ct-maint-resume" role="status">
    <div className="ct-maint-emblem"><ShieldCheck size={44} strokeWidth={1.7}/></div>
    <h1>Đã hoàn tất bảo trì</h1>
    <p className="ct-maint-message">HAEdu đang mở lại và kiểm tra phiên bản mới...</p>
  </section></main>;
}

function ActiveMaintenanceGate({children}: {children: ReactNode}) {
  const session = useAuth();
  const admin = verifiedMaintenanceAdmin(session);
  const {state, retry} = useMaintenanceStatus();
  const now = useMaintenanceClock(state.config);
  const activeLatch = useRef(false);
  const phase = state.config ? maintenancePhase(state.config, now, activeLatch.current) : 'off';
  useEffect(() => {
    if (phase === 'active') activeLatch.current = true;
    else if (state.status === 'ready' && state.config?.mode === 'off') activeLatch.current = false;
  }, [phase, state.status, state.config?.mode]);
  const locked = phase === 'active';
  const unavailable = state.status !== 'ready';
  const wasLocked = useRef(false);
  const reopening = !admin && !locked && !unavailable && wasLocked.current;
  useEffect(() => {
    if (admin) {wasLocked.current = false; return;}
    if (locked) {wasLocked.current = true; return;}
    if (!reopening) return;
    let cancelled = false;
    void prepareMaintenanceReopen().then(() => {if (!cancelled) window.location.reload();});
    return () => {cancelled = true;};
  }, [admin, locked, reopening]);
  // Preserve AuthProvider/session. Only unmount business routes, dialogs and app
  // listeners while maintenance is active; Admin stays mounted for IT checks.
  if (!admin) {
    if (reopening) return <MaintenanceReopening/>;
    if (locked) return <MaintenanceScreen config={state.config} unavailable={false} checking={state.status === 'checking'} retry={retry}/>;
    if (unavailable) return state.status === 'checking'
      ? <ConnectionScreen/>
      : <MaintenanceScreen config={null} unavailable checking={false} retry={retry}/>;
  }
  const banner = locked || phase === 'scheduled' || (admin && unavailable && state.status === 'unavailable');
  return <>
    {banner ? <MaintenanceBanner config={state.config} active={locked} unavailable={!locked && admin && unavailable && state.status === 'unavailable'}/> : null}
    {children}
  </>;
}

export function MaintenanceGate({children}: {children: ReactNode}) {
  return FEATURES.maintenanceMode ? <ActiveMaintenanceGate>{children}</ActiveMaintenanceGate> : <>{children}</>;
}
