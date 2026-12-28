export const MAX_IMPORT_ROWS = 5000;
export const IMPORT_BATCH_SIZE = 100;
// Split very long rows before a Firestore transaction becomes too large.
export const IMPORT_BATCH_MAX_BYTES = 3 * 1024 * 1024;
export const MAX_TEACHING_METHOD_LENGTH = 8000;

export type TransferField = { id: string; name: string; status: string; order: number };
export type TransferTarget = {
  id: string; fieldId: string; level: number; content: string; strategy: string; teachingMethod?: string; status: string;
};
export type RawRow = {
  row: number; fieldId: string; fieldName: string; level: string;
  content: string; strategy: string; teachingMethod: string; status: string; parseError?: string;
};
export type ReadyTarget = { fieldId: string; level: number; content: string; strategy: string; teachingMethod: string };
export type PreviewRow = RawRow & {
  state: 'ready' | 'duplicate' | 'archived' | 'error';
  message: string;
  target?: ReadyTarget;
};
export type ImportBatch = { fieldId: string; rows: Omit<ReadyTarget, 'fieldId'>[] };

// Keep in sync with functions/src/targetImportValidation.ts. Never strip Vietnamese accents.
export const normalizedText = (value: string) =>
  value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
export const duplicateKey = (fieldId: string, level: number, content: string) =>
  JSON.stringify([fieldId, level, normalizedText(content)]);

export function previewTargets(raw: RawRow[], fields: TransferField[], targets: TransferTarget[]): PreviewRow[] {
  const byId = new Map(fields.map(f => [f.id, f]));
  const byName = new Map<string, TransferField[]>();
  for (const f of fields) {
    const name = normalizedText(f.name);
    byName.set(name, [...(byName.get(name) ?? []), f]);
  }
  const known = new Set(targets.filter(t => typeof t.content === 'string').map(t => duplicateKey(t.fieldId, t.level, t.content)));
  const seen = new Set<string>();
  return raw.map(row => {
    const mark = (state: PreviewRow['state'], message: string, target?: ReadyTarget): PreviewRow =>
      ({ ...row, state, message, target });
    if (row.parseError) return mark('error', row.parseError);
    const status = row.status.trim().toLowerCase();
    if (status === 'archived') return mark('archived', 'Bỏ qua mục tiêu lưu trữ.');
    if (status && status !== 'active') return mark('error', 'status phải là active, archived hoặc để trống.');
    const id = row.fieldId.trim();
    const matches = byName.get(normalizedText(row.fieldName)) ?? [];
    const f = id ? byId.get(id) : matches.length === 1 ? matches[0] : undefined;
    if (!f) return mark('error', id ? 'fieldId không tồn tại trong HAEdu.' : 'Cần mã hoặc tên lĩnh vực duy nhất.');
    if (f.status !== 'active') return mark('error', 'Lĩnh vực đã lưu trữ.');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(f.id)) return mark('error', 'Mã lĩnh vực không hợp lệ.');
    const level = Number(row.level.trim());
    if (!/^\d+$/.test(row.level.trim()) || !Number.isInteger(level) || level < 1 || level > 99)
      return mark('error', 'Level phải là số nguyên từ 1 đến 99.');
    const content = row.content.trim(), strategy = row.strategy.trim(), teachingMethod = (row.teachingMethod ?? "").trim();
    if (!content || content.length > 4000) return mark('error', 'Nội dung bắt buộc, tối đa 4.000 ký tự.');
    if (strategy.length > 8000) return mark('error', 'Phương pháp tối đa 8.000 ký tự.');
    if (teachingMethod.length > MAX_TEACHING_METHOD_LENGTH) return mark('error', 'Cách dạy tối đa 8.000 ký tự.');
    const key = duplicateKey(f.id, level, content);
    if (known.has(key)) return mark('duplicate', 'Đã có trong ngân hàng (không ghi đè).');
    if (seen.has(key)) return mark('duplicate', 'Trùng với mục tiêu khác trong file.');
    seen.add(key);
    return mark('ready', 'Sẵn sàng nhập', { fieldId: f.id, level, content, strategy, teachingMethod });
  });
}

export function buildImportBatches(rows: ReadyTarget[]): ImportBatch[] {
  const grouped = new Map<string, ImportBatch['rows']>();
  for (const { fieldId, ...row } of rows) {
    const group = grouped.get(fieldId) ?? [];
    group.push(row);
    grouped.set(fieldId, group);
  }
  const batches: ImportBatch[] = [];
  const encoder = new TextEncoder();
  for (const [fieldId, items] of grouped) {
    let rows: ImportBatch['rows'] = [], bytes = 2;
    for (const row of items) {
      const size = encoder.encode(JSON.stringify(row)).byteLength + 1;
      if (rows.length && (rows.length >= IMPORT_BATCH_SIZE || bytes + size > IMPORT_BATCH_MAX_BYTES)) {
        batches.push({ fieldId, rows });
        rows = []; bytes = 2;
      }
      rows.push(row); bytes += size;
    }
    if (rows.length) batches.push({ fieldId, rows });
  }
  return batches;
}
