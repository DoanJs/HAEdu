/** Bulk import uses the same limits as saveBankEntry; no supplied IDs, status or audit metadata. */
import { HttpsError } from 'firebase-functions/v2/https';
import { teachingMethodPatch } from './targetTeachingMethod';

export const TARGET_IMPORT_BATCH_SIZE = 100;
export type ImportTarget = { level: number; content: string; strategy: string; teachingMethod?: string };
export const TARGET_IMPORT_MAX_BYTES = 3 * 1024 * 1024;

export function targetImportKey(level: number, content: string): string {
  return JSON.stringify([level, content.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase()]);
}

export function validateTargetImport(data: unknown): { fieldId: string; rows: ImportTarget[] } {
  const input = data as { fieldId?: unknown; rows?: unknown } | null;
  if (!input || typeof input.fieldId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.fieldId))
    throw new HttpsError('invalid-argument', 'Mã lĩnh vực không hợp lệ.');
  if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > TARGET_IMPORT_BATCH_SIZE)
    throw new HttpsError('invalid-argument', 'Mỗi lượt nhập phải có từ 1 đến 100 mục tiêu.');
  const rows = input.rows.map((value: unknown, i: number): ImportTarget => {
    const r = value as Partial<ImportTarget> | null;
    if (!r || typeof r.level !== 'number' || !Number.isInteger(r.level) || r.level < 1 || r.level > 99 ||
      typeof r.content !== 'string' || !r.content.trim() || r.content.trim().length > 4000 ||
      typeof r.strategy !== 'string' || r.strategy.trim().length > 8000) {
      throw new HttpsError('invalid-argument', `Mục tiêu thứ ${i + 1} trong lượt nhập không hợp lệ.`);
    }
    return { level: r.level, content: r.content.trim(), strategy: r.strategy.trim(), ...teachingMethodPatch(r.teachingMethod) };
  });
  // Preserve the existing V2 payload contract; V3 callers split long rows by byte size.
  if (rows.some(row => row.teachingMethod !== undefined) &&
      Buffer.byteLength(JSON.stringify(rows), 'utf8') > TARGET_IMPORT_MAX_BYTES)
    throw new HttpsError('invalid-argument', 'Lượt nhập có quá nhiều nội dung. Hãy chọn lại file để hệ thống chia lượt nhỏ hơn.');
  return { fieldId: input.fieldId, rows };
}

export function planTargetImport(rows: ImportTarget[], existing: Iterable<{ level: unknown; content: unknown }>) {
  const seen = new Set<string>();
  for (const old of existing) {
    if (typeof old.level === 'number' && typeof old.content === 'string')
      seen.add(targetImportKey(old.level, old.content));
  }
  const additions: ImportTarget[] = [];
  for (const row of rows) {
    const key = targetImportKey(row.level, row.content);
    if (!seen.has(key)) {
      additions.push(row);
      seen.add(key);
    }
  }
  return { additions, skipped: rows.length - additions.length };
}
