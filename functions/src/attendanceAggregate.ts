import type {DocumentSnapshot,DocumentData} from 'firebase-admin/firestore';
export function subAllocation(x:DocumentSnapshot){return {teacherId:String(x.get('toTeacherId')),teacherName:String(x.get('toTeacherName')??x.get('toTeacherId')),hours:Number(x.get('hours')),boarding:!!x.get('boarding')};}
export function summarize(rows:DocumentData[],subs:DocumentData[],expected:string[],covered:string[]){
 const byTeacher=new Map<string,{teacherId:string;teacherName:string;hours:number;boarding:boolean}>();
 for(const x of [...rows.filter(x=>['present','boarding'].includes(x.status)),...subs]){const id=String(x.teacherId),old=byTeacher.get(id);byTeacher.set(id,{teacherId:id,teacherName:String(x.teacherName??id),hours:(old?.hours??0)+Number(x.hours??0),boarding:!!old?.boarding||!!x.boarding});}
 const allocations=[...byTeacher.values()],total=allocations.reduce((n,x)=>n+x.hours,0),boarding=allocations.some(x=>x.boarding);
 const status=boarding?'boarding':total?'present':!expected.length&&!rows.length||expected.some(id=>!covered.includes(id)&&!rows.some(x=>x.teacherId===id&&x.status!=='unmarked'))?'unmarked':rows.length&&rows.every(x=>x.status==='excused')?'excused':'absent';
 return {allocations,total,boarding,status};
}
