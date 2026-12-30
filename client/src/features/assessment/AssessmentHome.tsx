import {AssessmentEditor} from "./AssessmentEditor";
import {AssessmentBank,assessmentIcons} from "./AssessmentBank";
import {useCallback,useEffect,useState,useRef} from 'react';
import {httpsCallable} from 'firebase/functions';
import {functions} from '../../app/firebase';
import {Activity,AudioLines,Brain,ClipboardCheck,ClipboardList,Ear,Focus,HandHeart,MessageCircle,UsersRound,Search,RefreshCw,Database,FileText,Clock,CircleCheck,AlertCircle,LibraryBig,Settings2,ChevronDown,ChevronUp,CalendarDays,UserRoundCheck,FilePenLine,ArrowUpRight,Eye,Plus, type LucideIcon} from 'lucide-react';
import './assessment.css';
type Domain={id:string;name:string;icon:string;color:string;isActive:boolean;order:number};
type Row={id:string;childName:string;assessmentDate:string;status:string;assessorName:string};
type Data={domains:Domain[];rows:Row[];counts:{total:number;draft:number;completed:number}};
const icons:Record<string,LucideIcon>={ear:Ear,'message-circle':MessageCircle,brain:Brain,activity:Activity,focus:Focus,'users-round':UsersRound,'audio-lines':AudioLines,'hand-heart':HandHeart};
function AssessmentCard({row,onOpen}:{row:Row;onOpen:()=>void}){
 const done=row.status==='completed';
 const words=row.childName.trim().split(/\s+/);
 const initials=(words.length>1?words[0][0]+words[words.length-1][0]:words[0].slice(0,2)).toLocaleUpperCase('vi');
 const action=done?'Xem phiếu':'Tiếp tục';
 const StatusIcon=done?CircleCheck:Clock;
 const ActionIcon=done?Eye:FilePenLine;
 const date=row.assessmentDate.split('-').reverse().join('/');
 return <article className="ct-assess-card" data-state={done?'done':'draft'}>
  <div className="ha-sheet-name">
   <span className="ha-sheet-avatar" aria-hidden="true">{initials||'—'}</span>
   <div><strong>{row.childName||'Chưa có tên'}</strong>
    <span className="ha-sheet-date"><CalendarDays size={15} aria-hidden="true"/><time dateTime={row.assessmentDate}>{date||'Chưa có ngày'}</time></span>
   </div>
  </div>
  <div className="ha-assessor"><UserRoundCheck size={17} aria-hidden="true"/><span>Người đánh giá</span><b>{row.assessorName||'Chưa cập nhật'}</b></div>
  <div className="ha-sheet-actions">
   <span><StatusIcon size={14} aria-hidden="true"/>{done?'Hoàn thành':'Bản nháp'}</span>
   <button type="button" onClick={onOpen} aria-label={action+' · '+row.childName+' · '+date}>
    <ActionIcon size={16} aria-hidden="true"/>{action}<ArrowUpRight size={14} aria-hidden="true"/>
   </button>
  </div>
 </article>;
}

export function AssessmentHome(){const [tab,setTab]=useState<"list"|"config">("list");const [overview,setOverview]=useState(false);const modal=useRef<HTMLDialogElement>(null);const [editor,setEditor]=useState<string|null>(null);const [data,setData]=useState<Data|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState('all');
const load=useCallback(async()=>{setBusy(true);setError('');try{const result=await httpsCallable<unknown,Data>(functions,'listAssessmentFoundation')({});setData(result.data);}catch(e){setError(e instanceof Error?e.message:'Không tải được dữ liệu');}finally{setBusy(false);}},[]);
useEffect(()=>{void load();},[load]);
async function seed(){setBusy(true);setError('');setNotice('');try{const r=await httpsCallable<unknown,{created:number}>(functions,'seedAssessmentDomains')({});setNotice(`Đã bổ sung ${r.data.created} lĩnh vực mặc định.`);await load();}catch(e){setError(e instanceof Error?e.message:'Không khởi tạo được lĩnh vực');}finally{setBusy(false);}}
const rows=(data?.rows??[]).filter(r=>(status==='all'||r.status===status)&&r.childName.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
useEffect(()=>{if(editor!==null&&!modal.current?.open)modal.current?.showModal();else if(editor===null&&modal.current?.open)modal.current.close();},[editor]);
return <section className="ct-assess"><div className="ct-assess-heading"><div><h2><ClipboardCheck/> Đánh giá đầu vào</h2><p>Quản lý hồ sơ và kết quả đánh giá trẻ</p></div><button disabled={busy} onClick={()=>void load()}><RefreshCw size={17}/> Làm mới</button></div>{error&&<div role="alert" className="ct-assess-error"><AlertCircle size={18}/>{error}</div>}{notice&&<div role="status" className="ct-assess-notice">{notice}</div>}<nav className="ct-assess-tabs" aria-label="Đánh giá đầu vào"><button aria-pressed={tab==='list'} onClick={()=>setTab('list')}><ClipboardList size={18}/> <span>Danh sách</span></button><button aria-pressed={tab==='config'} onClick={()=>setTab('config')}><Settings2 size={18}/> <span>Cấu hình</span></button></nav>{tab==='list'?<><div className="ct-assess-stats">{[{label:'Tổng hồ sơ',value:data?.counts.total,Icon:ClipboardList,color:'blue'},{label:'Bản nháp',value:data?.counts.draft,Icon:Clock,color:'amber'},{label:'Hoàn thành',value:data?.counts.completed,Icon:CircleCheck,color:'green'}].map(({label,value,Icon,color})=><div key={label} className={`ct-assess-tile ${color}`}><Icon size={23}/><strong>{value??'—'}</strong><span>{label}</span></div>)}</div><div className="ct-assess-panel"><div className="ct-assess-heading"><h3><FileText size={20}/> Danh sách đánh giá</h3><button disabled={!data||busy} onClick={()=>setEditor("")}><Plus size={18}/> Tạo phiếu đánh giá</button></div><div className="ct-assess-filters"><label><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tìm tên trẻ" aria-label="Tìm tên trẻ"/></label><select aria-label="Trạng thái" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">Tất cả trạng thái</option><option value="draft">Bản nháp</option><option value="completed">Hoàn thành</option></select></div>{busy&&!data?<p>Đang tải…</p>:rows.length?<div className="ct-assess-cards">{rows.map(r=><AssessmentCard key={r.id} row={r} onOpen={()=>setEditor(r.id)}/>)}</div>:<div className="ct-assess-empty"><ClipboardList size={36}/><p>{error?'Chưa tải được danh sách': 'Không có phiếu đánh giá phù hợp'}</p></div>}{(data?.counts.total??0)>100&&<p className="ct-assess-muted">Hiển thị tối đa 100 phiếu mới nhất; bộ lọc áp dụng trên danh sách này.</p>}</div></>:<><div className="ct-assess-panel"><div className="ct-assess-heading"><div><h3><LibraryBig size={20}/> Tổng quan lĩnh vực</h3><p>{data?.domains.length??0} lĩnh vực · {data?.domains.filter(d=>d.isActive).length??0} đang sử dụng · {data?.domains.filter(d=>!d.isActive).length??0} ngừng sử dụng</p></div><button aria-expanded={overview} onClick={()=>setOverview(v=>!v)}>{overview?<ChevronUp size={17}/>:<ChevronDown size={17}/>} {overview?"Thu gọn":"Xem tổng quan"}</button></div>{overview&&<><div className="ct-assess-domains">{data?.domains.map(d=>{const Icon=assessmentIcons[d.icon]??icons[d.icon]??ClipboardCheck;return <div key={d.id} className={`ct-assess-domain ${['blue','purple','amber','green','teal','rose'].includes(d.color)?d.color:'blue'}`}><Icon size={23}/><div><strong>{d.name}</strong><small>{d.isActive?'Đang sử dụng':'Ngừng sử dụng'}</small></div></div>;})}</div><button disabled={busy||!data} onClick={()=>void seed()}><Database size={17}/> Khởi tạo mặc định</button></>}</div><AssessmentBank key={data?.domains.length??0} onChange={()=>void load()}/></>}<dialog ref={modal} className="ct-assess-editor-modal" aria-label="Phiếu đánh giá đầu vào" onCancel={e=>e.preventDefault()}>{editor!==null&&<AssessmentEditor key={editor} id={editor||undefined} onClose={()=>setEditor(null)} onSaved={()=>{setEditor(null);setNotice("Đã cập nhật phiếu đánh giá");void load();}}/>}</dialog></section>;
}
