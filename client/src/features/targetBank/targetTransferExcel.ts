import type { Cell } from 'exceljs';
import { MAX_IMPORT_ROWS, type RawRow, type TransferField, type TransferTarget } from './targetTransferModel';

const SHEET = 'Mục tiêu';
const HEADERS = ['fieldId', 'fieldName', 'level', 'content', 'strategy', 'teachingMethod', 'status'] as const;
const REQUIRED = ['level', 'content'] as const;
const EXCEL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function getWorkbook() {
  const excel = await import('exceljs');
  // Vite dev and production can expose the CommonJS build differently.
  const Workbook = excel.Workbook ?? (excel as unknown as { default?: typeof excel }).default?.Workbook;
  if (!Workbook) throw new Error('Không thể tải thư viện Excel. Vui lòng thử lại.');
  return new Workbook();
}

function cellString(cell: Cell): string {
  const v = cell.value;
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (typeof v === 'object' && 'richText' in v) return v.richText.map(part => part.text).join('');
  throw new Error(`Ô ${cell.address}: chỉ chấp nhận văn bản hoặc số, không dùng công thức.`);
}

export async function readTargetsExcel(file: File): Promise<RawRow[]> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Vui lòng chọn file Excel .xlsx.');
  if (file.size > 15 * 1024 * 1024) throw new Error('File Excel tối đa 15 MB.');
  const workbook = await getWorkbook();
  await workbook.xlsx.load(await file.arrayBuffer() as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.getWorksheet(SHEET) ?? workbook.worksheets[0];
  if (!sheet) throw new Error('File không có trang tính.');
  const cols = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, col) => {
    const h = cellString(cell).trim().toLowerCase();
    if (HEADERS.some(name => name.toLowerCase() === h)) {
      if (cols.has(h)) throw new Error(`Trùng tên cột: ${h}.`);
      cols.set(h, col);
    }
  });
  if (REQUIRED.some(h => !cols.has(h)) || (!cols.has('fieldid') && !cols.has('fieldname')))
    throw new Error('Thiếu cột fieldId (hoặc fieldName), level hoặc content. Hãy tải file mẫu của HAEdu.');
  const data: RawRow[] = [];
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const entry: RawRow = { row: number, fieldId: '', fieldName: '', level: '', content: '', strategy: '', teachingMethod: '', status: '' };
    for (const header of HEADERS) {
      const col = cols.get(header.toLowerCase());
      if (!col) continue;
      try { entry[header] = cellString(row.getCell(col)); }
      catch (error) { entry.parseError ??= error instanceof Error ? error.message : String(error); }
    }
    if (!entry.parseError && !HEADERS.some(h => entry[h].trim())) return;
    data.push(entry);
    if (data.length > MAX_IMPORT_ROWS) throw new Error(`Tối đa ${MAX_IMPORT_ROWS.toLocaleString('vi-VN')} mục tiêu/file.`);
  });
  if (!data.length) throw new Error('File chưa có mục tiêu. Nhập dữ liệu từ dòng 2.');
  return data;
}

export async function downloadTargetsExcel(fields: TransferField[], targets: TransferTarget[], template = false) {
  const wb = await getWorkbook();
  const sheet = wb.addWorksheet(SHEET);
  const domains = wb.addWorksheet('Lĩnh vực');
  const help = wb.addWorksheet('Hướng dẫn');
  const sortedFields = [...fields].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'vi'));
  const labels = new Map(sortedFields.map(f => [f.id, f.name]));
  sheet.addRow([...HEADERS]);
  if (!template) {
    [...targets].sort((a, b) => a.fieldId.localeCompare(b.fieldId) || a.level - b.level || a.content.localeCompare(b.content, 'vi'))
      .forEach(t => sheet.addRow([t.fieldId, labels.get(t.fieldId) ?? '', t.level, t.content, t.strategy ?? '', t.teachingMethod ?? '', t.status]));
  }
  domains.addRow(['fieldId', 'fieldName', 'status']);
  sortedFields.forEach(f => domains.addRow([f.id, f.name, f.status]));
  help.addRows([
    ['Cột / thao tác', 'Hướng dẫn'],
    ['fieldId', 'Sao chép đúng mã lĩnh vực đang active trong sheet Lĩnh vực. Ưu tiên mã nếu có cả mã và tên.'],
    ['fieldName', 'Có thể để trống khi đã có fieldId. Nếu không có mã, nhập đúng tên duy nhất đang hoạt động.'],
    ['level', 'Số nguyên từ 1 đến 99.'],
    ['content', 'Nội dung mục tiêu, bắt buộc, tối đa 4.000 ký tự.'],
    ['strategy', 'Phương pháp / chiến lược, không bắt buộc, tối đa 8.000 ký tự.'],
    ['teachingMethod', 'Cách dạy, không bắt buộc, tối đa 8.000 ký tự. File mẫu V2 không có cột này vẫn nhập được.'],
    ['status', 'Để trống hoặc active để thêm; archived sẽ được bỏ qua khi nhập.'],
    ['Nhập dữ liệu', 'Điền từ dòng 2 của sheet Mục tiêu, giữ dòng tiêu đề. Tối đa 5.000 dòng dữ liệu/file (15 MB). Không dùng công thức.'],
    ['Trùng lặp', 'Cùng lĩnh vực + level + nội dung (bỏ qua khác biệt khoảng trắng và hoa/thường) sẽ bị bỏ qua, kể cả mục tiêu lưu trữ.'],
    ['An toàn', 'Chỉ thêm mới. Không sửa, xóa, khôi phục mục tiêu hay tạo lĩnh vực tự động. File xuất là bản dữ liệu nội dung, không phải bản sao lưu Firestore.'],
  ]);
  const widths = [[28, 28, 10, 78, 78, 78, 16], [30, 36, 18], [24, 100]];
  for (const [i, ws] of [sheet, domains, help].entries()) {
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    widths[i].forEach((width, index) => { ws.getColumn(index + 1).width = width; });
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF967025' } };
    header.height = 24;
    if (i !== 2) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: widths[i].length } };
    if (i === 0) {
      ws.getColumn(4).alignment = { wrapText: true, vertical: 'top' };
      ws.getColumn(5).alignment = { wrapText: true, vertical: 'top' };
      ws.getColumn(6).alignment = { wrapText: true, vertical: 'top' };
    }
    if (i === 2) {
      ws.getColumn(2).alignment = { wrapText: true, vertical: 'top' };
      ws.eachRow((row, n) => { if (n > 1) row.height = 32; });
    }
  }
  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([new Uint8Array(buffer)], { type: EXCEL_MIME }));
  const a = document.createElement('a');
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  a.href = url;
  a.download = template ? 'HAEdu-Mau-nhap-muc-tieu.xlsx' : `HAEdu-Ngan-hang-muc-tieu-${date}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
