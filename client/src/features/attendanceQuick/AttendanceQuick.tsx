import {Link} from 'react-router-dom';
import {LayoutGrid,House} from 'lucide-react';
import {Attendance} from '../attendance/Attendance';
import {useSubstitutes} from '../attendance/Substitutes';
import {useChildren} from '../children/useChildren';
import {UserAvatar} from '../../shared/components/UserIdentity';
import {useAttendanceMark} from '../../shared/performance/attendanceDiagnostics';
import './attendance-quick.css';
export function AttendanceQuick({name,avatar}:{name:string;avatar?:string}){
 const {rows,loading,error}=useChildren(true,false,true);
 const subs=useSubstitutes(true,false,false,rows);
 useAttendanceMark('attendance.children.ready',!loading,error?'error':'ok');
 return <div className="ct-att-quick"><header className="ct-aq-header"><div className="ct-aq-brand"><img src="/haan-logo.png" alt=""/><div><strong>HAEdu</strong><small>Can thiệp sớm Hạ An</small></div></div><nav aria-label="Không gian làm việc"><Link to="/launcher/"><LayoutGrid size={17}/> Không gian làm việc</Link><Link to="/workspace/"><House size={17}/> Trang chủ</Link></nav></header><main className="ct-aq-main"><div className="ct-aq-person"><UserAvatar name={name} avatarUrl={avatar}/><div><small>Không gian điểm danh</small><strong>{name}</strong></div></div>{subs.error&&<p role="alert">{subs.error}</p>}<Attendance rows={rows} loading={loading} error={error} substitutes={subs.rows} initialView="month"/></main></div>;
}
