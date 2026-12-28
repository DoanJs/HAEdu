import {LayoutGrid, House, ShieldCheck, UserRound, ScanFace} from 'lucide-react';
import {Link} from 'react-router-dom';
import {StaffAttendancePage} from '../staffAttendance/StaffAttendancePage';
import './checkin.css';
export function Checkin({name,avatar}:{name:string;avatar?:string}) {
 return <div className="ct-checkin"><header className="ct-checkin-header"><div className="ct-checkin-brand"><img src="/haan-logo.png" alt=""/><div><strong>HAEdu</strong><small>Can thiệp sớm Hạ An</small></div></div><nav className="ct-checkin-nav" aria-label="Không gian làm việc"><Link to="/launcher/" className="ct-checkin-back"><LayoutGrid size={17}/> Không gian làm việc</Link><Link to="/workspace/" className="ct-checkin-back"><House size={17}/> Trang chủ</Link></nav></header><main className="ct-checkin-main"><div className="ct-checkin-person"><div className="ct-checkin-avatar">{avatar?<img src={avatar} alt="" onError={e=>{e.currentTarget.style.display='none';}}/>:null}<UserRound size={23}/></div><div><small>Không gian chấm công</small><strong>{name}</strong></div><ScanFace className="ct-checkin-symbol" size={28}/></div><StaffAttendancePage/></main><footer><ShieldCheck size={16}/> HAEdu · GPS · Passkey · Face AI</footer></div>;
}
