import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import PizZip from 'pizzip';
import {AlignmentType as Align, BorderStyle, Document, Footer, Header, HorizontalPositionRelativeFrom as H,
 ImageRun, PageNumber, Paragraph, Table, TableCell, TableLayoutType, TableRow, TextRun,
 VerticalAlign, VerticalPositionRelativeFrom as V, WidthType} from 'docx';
import {icons} from './icons/lucide';
import {selectTemplate} from '../exportTemplates';

type Icon=keyof typeof icons;
const blue='084E91', ink='253C51', pale='FFF9D9', gold='FFEA73', white='FFFFFF';
const width=10100, half=5050;
const value=(v:unknown)=>String(v??'').trim()||'—';
const date=(v:unknown)=>value(v).replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
const run=(text:string,size=21,bold=false,color=ink)=>new TextRun({text,size,bold,color,font:'Arial'});
const icon=(name:Icon,n=16)=>new ImageRun({type:'png',data:Buffer.from(icons[name],'base64'),transformation:{width:n,height:n}});
type Piece=ImageRun|TextRun;
const para=(children:Piece[],opts:{before?:number;after?:number;center?:boolean;keep?:boolean}={})=>
 new Paragraph({children,alignment:opts.center?Align.CENTER:Align.LEFT,keepNext:opts.keep,
 spacing:{before:opts.before??0,after:opts.after??0,line:255}});
const lines=(v:unknown,bold=false,color=ink)=>value(v).split(/\r?\n/).map(t=>para([run(t,20,bold,color)]));
const edge={style:BorderStyle.SINGLE,size:5,color:'D4E5ED'};
const none={style:BorderStyle.NONE,size:0,color:white};
function cell(w:number,children:Paragraph[],fill=white,pad=66){
 return new TableCell({width:{size:w,type:WidthType.DXA},children,shading:{fill},
  verticalAlign:VerticalAlign.TOP,margins:{left:125,right:125,top:pad,bottom:pad}});
}
const row=(children:TableCell[],head=false)=>new TableRow({children,tableHeader:head,cantSplit:head});
function table(columnWidths:number[],rows:TableRow[],border:typeof edge|typeof none=edge){
 return new Table({rows,columnWidths,layout:TableLayoutType.FIXED,width:{size:width,type:WidthType.DXA},
 borders:{top:border,bottom:border,left:border,right:border,insideHorizontal:border,insideVertical:border}});
}
const heading=(img:Icon,text:string)=>para([icon(img,19),run('  '+text,23,true,blue)],{before:145,after:70,keep:true});
const field=(img:Icon,label:string,v:unknown,w=half,fill='F5FAFE')=>cell(w,[para([icon(img,15),run('  '+label+'  ',19,true,blue),run(value(v),20)])],fill,68);
function wave(data:Buffer,top:boolean){
 const h=top?84:70;
 return new ImageRun({type:'png',data,transformation:{width:794,height:h},floating:{
  horizontalPosition:{relative:H.PAGE,offset:0},verticalPosition:{relative:V.PAGE,offset:top?0:10692000-h*9525},
  behindDocument:true,allowOverlap:true}});
}
export function assessmentWord(d:FirebaseFirestore.DocumentData,version:number,centerId:unknown){
 const {center,filename}=selectTemplate(centerId,'plans');
 const zip=new PizZip(readFileSync(join(__dirname,'../../templates',filename)));
 const media=(i:number)=>zip.file('word/media/image'+i+'.png')!.asNodeBuffer();
 const brand=center==='haAn'?'HẠ AN':'MẦM XANH';
 const logo=new ImageRun({type:'png',data:media(1),transformation:{width:center==='haAn'?67:60,height:60}});
 const c=d.childSnapshot??{},s=d.proposedSchedule??{};
 const b=new Date(c.birthDate),a=new Date(d.assessmentDate);
 const age=(a.getUTCFullYear()-b.getUTCFullYear())*12+a.getUTCMonth()-b.getUTCMonth()-(a.getUTCDate()<b.getUTCDate()?1:0);
 const gender=({male:'Nam',female:'Nữ',other:'Khác',unknown:'Chưa xác định'} as Record<string,string>)[c.gender];
 const widths=[2550,4540,3010];
 const domains:Record<string,string>[]=d.domains??[];
 const details=table(widths,[
  row(['LĨNH VỰC','GHI CHI TIẾT','KẾT LUẬN'].map((text,i)=>cell(widths[i],[para([run(text,20,true,blue)],{center:true,keep:true})],gold,85)),true),
  ...domains.map((x,i)=>row([cell(widths[0],lines(x.name,true,blue),i%2?'EAF5FD':'F3FAFF'),
   cell(widths[1],lines(x.detail),i%2?'F8FBFD':white),cell(widths[2],lines(x.conclusion),i%2?'FFF9DE':'FFFDF0')]))
 ]);
 const days:number[]=s.days??[];
 const minutes=s.dailyMinutes??0;
 const schedule=[
  row([field('UsersRound','Hình thức',s.mode),field('CalendarDays','Ngày học',days.map(n=>n===7?'CN':'T'+(n+1)).join(', '))]),
  ...(s.plannedMonth||s.startTime||s.endTime||s.minimumMonths||s.teacherName?[
   row([field('CalendarRange','Tháng dự kiến',value(s.plannedMonth).split('-').reverse().join('/'),half,white),
    field('Clock3','Khung giờ',s.startTime||s.endTime?value(s.startTime)+' – '+value(s.endTime):'',half,white)]),
   row([field('Timer','Thời gian tối thiểu',s.minimumMonths?s.minimumMonths+' tháng':''),field('UserRoundCheck','Giáo viên',s.teacherName)])
  ]:s.start||s.end?[row([field('CalendarRange','Từ ngày',date(s.start)),field('CalendarRange','Đến ngày',date(s.end))])]:[]),
  row([field('Clock3','Thời lượng',minutes+' phút/ngày',half,pale),field('Timer','Tổng thời gian',(days.length*minutes/60).toLocaleString('vi-VN')+' giờ/tuần',half,pale)])
 ];
 const footerText=(t:string)=>run(t,17,true,blue);
 return new Document({title:'Phiếu đánh giá đầu vào • '+brand,creator:brand,sections:[{
  properties:{page:{size:{width:11906,height:16838},margin:{top:1130,bottom:1130,left:903,right:903,header:0,footer:420}}},
  headers:{default:new Header({children:[para([wave(media(5),true)])]})},
  footers:{default:new Footer({children:[para([wave(media(6),false),footerText(brand+'    •    V'+version+'    /    Trang '),
   new TextRun({children:[PageNumber.CURRENT,' / ',PageNumber.TOTAL_PAGES],size:17,color:blue,font:'Arial'})],{center:true})]})},
  children:[
   para([logo],{center:true,keep:true}),
   para([run('TRUNG TÂM CAN THIỆP SỚM '+brand,23,true,blue)],{center:true,before:45,after:90,keep:true}),
   table([width],[row([cell(width,[para([run('PHIẾU ĐÁNH GIÁ ĐẦU VÀO',30,true,blue)],{center:true,keep:true})],gold,92)])],none),
   heading('ContactRound','I. THÔNG TIN CHUNG'),
   table([half,half],[
    row([field('Baby','Họ và tên trẻ',c.name,half,pale),field('CalendarDays','Ngày đánh giá',date(d.assessmentDate),half,pale)]),
    row([field('CalendarRange','Ngày sinh',date(c.birthDate)+(Number.isFinite(age)&&age>=0?'  ·  '+age+' tháng':'')),field('UserRoundCheck','Người đánh giá',d.assessor?.name)]),
    row([field('UsersRound','Giới tính',gender,half,white),field('School','Trường/lớp',c.school,half,white)]),
    row([field('UsersRound','Người đi cùng',c.companion),field('Phone','Điện thoại',c.phone)])
   ]),
   para([run('Lý do đánh giá   ',20,true,blue),...value(d.reason).split(/\r?\n/).map((text,i)=>new TextRun({text,break:i?1:0,font:'Arial',color:ink,size:21}))],{before:85}),
   heading('ClipboardList','II. CÔNG CỤ ĐÁNH GIÁ'),
   para([run((d.tools??[]).join('     •     ')||'—',21,true,ink)]),
   heading('ChartNoAxesCombined','III. ĐÁNH GIÁ CHUYÊN MÔN'),details,
   heading('BookOpenCheck','IV. ĐỀ XUẤT CAN THIỆP'),
   ...value(d.recommendation).split(/\r?\n/).map(t=>para([run(t)],{after:80})),
   table([half,half],schedule),
   para([icon('Info',14),run('  Phiếu đánh giá này chỉ mang tính chất chuyên môn, phục vụ cho việc xây dựng kế hoạch can thiệp phù hợp.',17,false,'48647B')],{before:120,after:100,keep:true}),
   table([half,half],[new TableRow({cantSplit:true,children:[cell(half,[para([])]),cell(half,[
    para([run('NGƯỜI ĐÁNH GIÁ',21,true,blue)],{center:true,keep:true}),
    para([run(value(d.assessor?.name),21,true,blue)],{center:true,before:620})]) ]})],none)
  ]
 }]});
}
