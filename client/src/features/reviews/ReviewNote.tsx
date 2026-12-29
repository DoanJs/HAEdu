import {MessageSquareWarning,UserRound} from 'lucide-react';
import {UserAvatar} from '../../shared/components/UserIdentity';
import type {Person} from './useHistoryPeople';
import './review-note.css';

export function ReviewNote({status,note,reviewer}:{status:string;note?:string;reviewer?:Person}){
 const text=note?.trim();
 if(!text)return null;
 if(status!=='revision_required')return <p>{text}</p>;
 return <div className="ha-review-note" role="note" aria-label="Yêu cầu chỉnh sửa">
   {reviewer?<UserAvatar key={reviewer.id} name={reviewer.name} id={reviewer.id} avatarUrl={reviewer.avatarUrl??undefined}/>:
     <span className="hh-avatar hh-avatar-0"><UserRound size={21} aria-hidden="true"/></span>}
   <div className="ha-review-body">
    <div className="ha-review-by">
     <strong>{reviewer?.name||'Yêu cầu chỉnh sửa'}</strong>
     {reviewer?.role&&<span>{reviewer.role}</span>}
    </div>
    <div className="ha-review-text"><MessageSquareWarning size={18} strokeWidth={2.2} aria-hidden="true"/><span>{text}</span></div>
   </div>
 </div>;
}
