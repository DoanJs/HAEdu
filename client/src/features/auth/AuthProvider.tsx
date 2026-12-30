import {useRealtimePresence} from '../presence/pulse';
import {clearBank} from '../../shared/cache/cacheStore';
import {record,span} from '../../shared/performance/monitor';
import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {onAuthStateChanged,type User} from 'firebase/auth';
import {doc,onSnapshot} from 'firebase/firestore';
import {auth,db} from '../../app/firebase';
export interface Profile {displayName:string; fullName?:string; avatarUrl?:string; status:'active'|'inactive'; globalPermissions:string[]; roleIds?:string[];}
type Session={serverVerified?:boolean;user:User|null;profile:Profile|null;loading:boolean;error:string|null};
const Context=createContext<Session>({user:null,profile:null,loading:true,error:null});
export function AuthProvider({children}:{children:ReactNode}){
 const [session,setSession]=useState<Session>({user:null,profile:null,loading:true,error:null});
 useRealtimePresence(session.serverVerified&&session.profile?session.user?.uid:undefined);
 useEffect(()=>{
  const authEnd=span('auth.initial');
  const authStart=performance.now();
  let alive=true, generation=0;
  let stop=()=>{};
  let previousUid:string|undefined, previousPermissions:string|undefined;
  let cancelProfileTimer=()=>{};
  const authTimer=window.setTimeout(()=>record('auth.initial.pending',performance.now()-authStart,'pending'),10000);
  const unsubscribe=onAuthStateChanged(auth,user=>{
   if(!alive)return;
   window.clearTimeout(authTimer);authEnd();
   const current=++generation;
   stop();cancelProfileTimer();
   if(previousUid&&previousUid!==user?.uid)void clearBank(previousUid);
   if(previousUid!==user?.uid)previousPermissions=undefined;
   previousUid=user?.uid;
   setSession({user,profile:null,loading:!!user,error:null});
   if(!user)return;
   const profileEnd=span('auth.profile');
   const firstEnd=span('auth.profile.first_snapshot');
   const start=performance.now();
   let pending=true;
   const timer=window.setTimeout(()=>{
    if(alive&&generation===current&&pending)record('auth.profile.pending',performance.now()-start,'pending');
   },10000);
   cancelProfileTimer=()=>{pending=false;window.clearTimeout(timer);};
   const valid=()=>alive&&generation===current;
   stop=onSnapshot(doc(db,'users',user.uid),{includeMetadataChanges:true},snap=>{
    if(!valid())return;
    firstEnd(snap.metadata.hasPendingWrites?'pending_writes':snap.metadata.fromCache?'cache':'server');
    if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
    cancelProfileTimer();profileEnd('server');
    const p=snap.data() as Profile|undefined;
    const permissions=JSON.stringify([p?.status,[...(p?.globalPermissions??[])].sort(),[...(p?.roleIds??[])].sort()]);
    if(p?.status!=='active'||(previousPermissions!==undefined&&previousPermissions!==permissions))void clearBank(user.uid);
    previousPermissions=permissions;
    setSession({serverVerified:true,user,profile:p?.status==='active'?p:null,loading:false,error:p?.status==='active'?null:'Tài khoản chưa được cấp quyền hoặc đã bị khóa'});
   },()=>{
    if(!valid())return;
    cancelProfileTimer();firstEnd('error');profileEnd('error');void clearBank(user.uid);
    setSession({user,profile:null,loading:false,error:'Không đọc được hồ sơ tài khoản'});
   });
  });
  return()=>{alive=false;generation++;window.clearTimeout(authTimer);cancelProfileTimer();unsubscribe();stop();};
 },[]);
 return <Context.Provider value={session}>{children}</Context.Provider>;
}
export const useAuth=()=>useContext(Context);
