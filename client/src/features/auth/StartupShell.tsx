import {useEffect,useState} from 'react';
import {ConnectionScreen} from './ConnectionScreen';
import './startup-shell.css';
export function StartupShell(){
 const [slow,setSlow]=useState(false);
 useEffect(()=>{const t=setTimeout(()=>setSlow(true),2500);return()=>clearTimeout(t);},[]);
 if(slow)return <ConnectionScreen/>;
 return <main className="ct-startup" aria-busy="true" aria-label="Đang xác thực tài khoản">
  <header><img src="/haan-logo.png" alt="" width="42" height="42"/><strong>HAEdu · Hạ An</strong></header>
  <div className="ct-startup-body"><aside aria-hidden="true">{Array.from({length:5},(_,i)=><i key={i}/>)}</aside><section><p role="status">Đang chuẩn bị không gian làm việc…</p><div className="ct-startup-grid" aria-hidden="true">{Array.from({length:6},(_,i)=><i key={i}/>)}</div></section></div>
 </main>;
}
