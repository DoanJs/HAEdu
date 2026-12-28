import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { planTargetImport, validateTargetImport } from './targetImportValidation';

/**
 * Each invocation imports at most 100 goals for one field in a transaction.
 * Querying all statuses prevents accidentally reviving archived or duplicate goals.
 * Existing target documents are never updated or deleted.
 */
export const importTargetBankBatch = onCall(
  { region: 'asia-southeast1', timeoutSeconds: 120, memory: '512MiB' },
  async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Cần đăng nhập.');
    const db = getFirestore();
    const { fieldId, rows } = validateTargetImport(request.data);
    return db.runTransaction(async tx => {
      const account = await tx.get(db.doc(`users/${uid}`));
      const roles = account.get('roleIds');
      const permissions = account.get('globalPermissions');
      if (account.get('status') !== 'active' || !Array.isArray(roles) || !roles.includes('admin') ||
          !Array.isArray(permissions) || !permissions.includes('targets.read') || !permissions.includes('targets.create'))
        throw new HttpsError('permission-denied', 'Chỉ quản trị viên có quyền tạo mục tiêu mới được nhập dữ liệu.');
      const field = await tx.get(db.doc(`fields/${fieldId}`));
      if (!field.exists || field.get('status') !== 'active')
        throw new HttpsError('failed-precondition', 'Lĩnh vực không tồn tại hoặc đã lưu trữ.');
      const existing = await tx.get(db.collection('targets').where('fieldId', '==', fieldId).select('level', 'content'));
      const { additions, skipped } = planTargetImport(rows, existing.docs.map(doc => ({
        level: doc.get('level'), content: doc.get('content'),
      })));
      const stamp = FieldValue.serverTimestamp();
      for (const row of additions) {
        tx.create(db.collection('targets').doc(), {
          fieldId, ...row, status: 'active',
          createdBy: uid, updatedBy: uid, createdAt: stamp, updatedAt: stamp,
        });
      }
      if (additions.length > 0) {
        tx.create(db.collection('auditLogs').doc(), {
          action: 'targets.import', entityId: fieldId, actorId: uid,
          created: additions.length, skipped, createdAt: stamp,
        });
      }
      return { created: additions.length, skipped };
    });
  },
);
