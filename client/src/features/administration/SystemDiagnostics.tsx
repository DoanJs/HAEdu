import {useState} from 'react';
export function SystemDiagnostics({check}:{check:()=>Promise<string>}){
 const [busy,B]=useState(false),[result,R]=useState('');
 async function run(){B(true);R('');const start=performance.now();try{R(`${await check()} · ${Math.round(performance.now()-start)} ms`);}catch{R('Kiểm tra server thất bại');}finally{B(false);}}
 return <section className="admin-card"><h3>Chẩn đoán hệ thống</h3><p>Kiểm tra kết nối Cloud Functions và phiên đăng nhập (getSession).</p><button className="primary" disabled={busy} onClick={()=>void run()}>{busy?'Đang kiểm tra…':'Kiểm tra kết nối server'}</button><p role="status">{result}</p></section>;
}
