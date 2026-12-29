import {internalAccess} from './features';
import {getFirestore} from 'firebase-admin/firestore';
import {HttpsError} from 'firebase-functions/v2/https';
import type {Permission} from './permissions';
export async function activeUser(uid:string){const s=await getFirestore().doc(`users/${uid}`).get();const u=s.data();if(!u || u.status!=='active'||!internalAccess(u))throw new HttpsError('permission-denied','Inactive account');return u;}
// Resolve privilege only from a server-read users document.
export function isSuperAdmin(u:FirebaseFirestore.DocumentData|undefined):boolean{
 return !!u && u.status==='active' && u.roleIds?.includes('admin')===true && u.globalPermissions?.includes('roles.manage')===true;
}
// Only for document metadata and rendering. Never use for mutation endpoints.
export async function requireDocumentView(uid:string,permission:Permission,childId:string){
 const u=await activeUser(uid);
 if(u.roleIds?.includes('admin') && u.globalPermissions?.includes('roles.manage') && u.globalPermissions.includes('children.read') && u.globalPermissions.includes(permission))return;
 return checkPermission(uid,permission,u,childId);
}
export async function requirePermission(uid:string,permission:Permission,childId?:string){return checkPermission(uid,permission,await activeUser(uid),childId);}
async function checkPermission(uid:string,permission:Permission,u:FirebaseFirestore.DocumentData,childId?:string){const db=getFirestore();if(childId && !isSuperAdmin(u) && (u.roleIds?.includes('admin')||u.globalPermissions?.includes('children.read')) && (await db.doc(`children/${childId}`).get()).get('createdBy')!==uid)throw new HttpsError('permission-denied','Không có quyền');
 if(u.globalPermissions?.includes(permission))return;
 if(childId){const child=await db.doc(`children/${childId}`).get();if(child.exists){const centerId=child.get('centerId');if(typeof centerId==='string' && (await db.doc(`users/${uid}/centerGrants/${centerId}`).get()).data()?.permissions?.includes(permission))return;
 const grant=(await db.doc(`users/${uid}/childGrants/${childId}`).get()).data();if(grant?.status==='active' && grant.permissions?.includes(permission))return;}}
 throw new HttpsError('permission-denied','Missing permission');}
