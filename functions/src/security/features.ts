// Keep in sync with client/src/config/features.ts and firestore.rules.
export const PARENT_PORTAL_ENABLED: boolean = false;
export function internalAccess(u: {roleIds?: string[]; globalPermissions?: string[]} | undefined): boolean {
 return !!u && (PARENT_PORTAL_ENABLED || !!u.roleIds?.some(r=>r==='teacher'||r==='admin') || !!u.globalPermissions?.includes('users.manage'));
}
