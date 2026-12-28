import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { collection, getDocsFromServer } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, ChevronLeft, ChevronRight, FileSpreadsheet, LoaderCircle, RefreshCw } from 'lucide-react';
import { db, functions } from '../../app/firebase';
import { toast } from '../../shared/components/OperationFeedback';
import { BankFooter, BankHeader, BankModal } from './BankModal';
import {
  buildImportBatches, previewTargets, MAX_IMPORT_ROWS,
  type ImportBatch, type PreviewRow, type TransferField, type TransferTarget,
} from './targetTransferModel';
import { downloadTargetsExcel, readTargetsExcel } from './targetTransferExcel';
import './target-transfer.css';

type Progress = { next: number; processed: number; created: number; skipped: number };
const initialProgress: Progress = { next: 0, processed: 0, created: 0, skipped: 0 };
const PAGE_SIZE = 15;
const labels: Record<PreviewRow['state'], string> = {
  ready: 'Mới', duplicate: 'Trùng', archived: 'Lưu trữ', error: 'Lỗi',
};
const format = (n: number) => n.toLocaleString('vi-VN');
const errorMessage = (e: unknown) => e instanceof Error ? e.message : String(e);
const carriesFiles = (data: DataTransfer | null) => !!data &&
  (Array.from(data.types).includes('Files') || data.files.length > 0);

async function readFields() {
  const snapshot = await getDocsFromServer(collection(db, 'fields'));
  return snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as TransferField);
}
async function readBank() {
  const [fields, snapshot] = await Promise.all([
    readFields(), getDocsFromServer(collection(db, 'targets')),
  ]);
  return { fields, targets: snapshot.docs.map(d => ({ ...d.data(), id: d.id }) as TransferTarget) };
}

export function TargetTransferModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'import' | 'export'>('import');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [filename, setFilename] = useState('');
  const [draggingFile, setDraggingFile] = useState(false);
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const [fields, setFields] = useState<TransferField[]>([]);
  const [filter, setFilter] = useState<'all' | PreviewRow['state']>('all');
  const [page, setPage] = useState(0);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [progress, setProgress] = useState<Progress>(initialProgress);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [complete, setComplete] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const locked = useRef(false);
  const dragDepth = useRef(0);
  const fileDisabled = !!busy || (started && !complete);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (tab !== 'import' || fileDisabled) {
      dragDepth.current = 0;
      setDraggingFile(false);
    }
  }, [tab, fileDisabled]);
  // Ngăn trình duyệt mở file khi người dùng lỡ thả ra ngoài vùng chọn trong modal.
  useEffect(() => {
    const preventFileNavigation = (event: globalThis.DragEvent) => {
      if (carriesFiles(event.dataTransfer)) event.preventDefault();
      if (event.type === 'drop') {
        dragDepth.current = 0;
        setDraggingFile(false);
      }
    };
    window.addEventListener('dragover', preventFileNavigation);
    window.addEventListener('drop', preventFileNavigation);
    return () => {
      window.removeEventListener('dragover', preventFileNavigation);
      window.removeEventListener('drop', preventFileNavigation);
    };
  }, []);
  useEffect(() => {
    if (!started || complete) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [started, complete]);
  const counts = useMemo(() => {
    const result = { ready: 0, duplicate: 0, archived: 0, error: 0 };
    preview.forEach(r => result[r.state]++);
    return result;
  }, [preview]);
  const visible = useMemo(() => filter === 'all' ? preview : preview.filter(r => r.state === filter), [preview, filter]);
  const names = useMemo(() => new Map(fields.map(f => [f.id, f.name])), [fields]);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);

  function resetSelection(name = '') {
    setFilename(name);
    setPreview([]); setBatches([]); setFields([]); setPage(0); setFilter('all');
    setProgress(initialProgress); setStarted(false); setFailed(false); setComplete(false); setError('');
  }

  async function choose(file?: File) {
    if (!file || fileDisabled || tab !== 'import' || locked.current) return;
    dragDepth.current = 0; setDraggingFile(false);
    locked.current = true;
    setBusy('Đang đọc file và đối chiếu ngân hàng...');
    resetSelection(file.name);
    try {
      const raw = await readTargetsExcel(file);
      const bank = await readBank();
      if (!active.current) return;
      const checked = previewTargets(raw, bank.fields, bank.targets);
      setFields(bank.fields);
      setPreview(checked);
      setBatches(buildImportBatches(checked.flatMap(r => r.target ? [r.target] : [])));
      setFilter(checked.some(r => r.state === 'error') ? 'error' : 'all');
    } catch (e) {
      if (active.current) setError(errorMessage(e));
    } finally {
      locked.current = false;
      if (active.current) setBusy('');
    }
  }

  function dragEnter(event: DragEvent<HTMLDivElement>) {
    if (!carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    if (fileDisabled || locked.current) return;
    dragDepth.current += 1;
    setDraggingFile(true);
  }

  function dragOver(event: DragEvent<HTMLDivElement>) {
    if (!carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = fileDisabled || locked.current ? 'none' : 'copy';
  }

  function dragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDraggingFile(false);
  }

  function dropFile(event: DragEvent<HTMLDivElement>) {
    if (!carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth.current = 0; setDraggingFile(false);
    if (fileDisabled || locked.current || tab !== 'import') return;
    const files = event.dataTransfer.files;
    if (!files.length) return;
    if (files.length !== 1) {
      resetSelection();
      setError('Mỗi lần chỉ nhập một file Excel .xlsx. Vui lòng kéo thả một file.');
      return;
    }
    void choose(files[0]);
  }

  async function exportFile(template: boolean) {
    if (locked.current) return;
    locked.current = true;
    setBusy(template ? 'Đang chuẩn bị file mẫu...' : 'Đang xuất ngân hàng mục tiêu...');
    setError(''); setExportNotice('');
    try {
      const bank = template ? { fields: await readFields(), targets: [] } : await readBank();
      if (!active.current) return;
      const targets = includeArchived ? bank.targets : bank.targets.filter(t => t.status === 'active');
      await downloadTargetsExcel(bank.fields, targets, template);
      if (!active.current) return;
      const message = template ? 'Đã tạo file mẫu kèm mã lĩnh vực.' : `Đã xuất ${format(targets.length)} mục tiêu.`;
      setExportNotice(message);
      toast('success', message);
    } catch (e) {
      if (active.current) setError(errorMessage(e));
    } finally {
      locked.current = false;
      if (active.current) setBusy('');
    }
  }

  async function importAll() {
    if (locked.current || !batches.length || counts.error || complete) return;
    locked.current = true;
    setStarted(true); setFailed(false); setError(''); setBusy('Đang nhập mục tiêu...');
    const call = httpsCallable<ImportBatch, { created: number; skipped: number }>(
      functions, 'importTargetBankBatch', { timeout: 135_000 },
    );
    let current = { ...progress };
    try {
      for (let i = current.next; i < batches.length && active.current; i++) {
        const batch = batches[i];
        const result = await call(batch);
        current = {
          next: i + 1,
          processed: current.processed + batch.rows.length,
          created: current.created + result.data.created,
          skipped: current.skipped + result.data.skipped,
        };
        if (active.current) setProgress(current);
      }
      if (!active.current) return;
      setComplete(true);
      toast('success', `Đã xử lý ${format(current.processed)} mục tiêu.`);
    } catch (e) {
      if (active.current) {
        setFailed(true);
        setError(errorMessage(e));
      }
    } finally {
      locked.current = false;
      if (active.current) setBusy('');
    }
  }

  const close = () => {
    if (!locked.current && (!started || complete || window.confirm(
      'Một số lượt có thể đã được lưu. Đóng cửa sổ sẽ hủy phần chưa gửi; bạn có thể chọn lại file để đối chiếu và nhập tiếp. Tiếp tục đóng?',
    ))) onClose();
  };

  return (
    <BankModal busy={!!busy} onClose={close} className="ct-transfer-modal">
      <BankHeader icon={FileSpreadsheet} title="Nhập / Xuất dữ liệu" subtitle="Ngân hàng mục tiêu · Excel" busy={!!busy} onClose={close} />
      <div className="ct-transfer-tabs" role="group" aria-label="Chế độ nhập xuất">
        <button type="button" aria-pressed={tab === 'import'} disabled={!!busy || (started && !complete)} onClick={() => { setTab('import'); setError(''); }}>
          <ArrowUpFromLine size={17} /> Nhập mục tiêu
        </button>
        <button type="button" aria-pressed={tab === 'export'} disabled={!!busy || (started && !complete)} onClick={() => { setTab('export'); setError(''); }}>
          <ArrowDownToLine size={17} /> Xuất dữ liệu
        </button>
      </div>
      <div className="hh-bank-body ct-transfer-body">
        {tab === 'import' ? <>
          <div className="ct-transfer-description">
            <span>Thêm hàng loạt tối đa {format(MAX_IMPORT_ROWS)} mục tiêu/file. Dữ liệu hiện có không bị sửa hoặc xóa.</span>
            <button type="button" disabled={!!busy || (started && !complete)} onClick={() => void exportFile(true)}>
              <ArrowDownToLine size={16} /> Tải Excel mẫu
            </button>
          </div>
          <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden ref={input}
            aria-label="Chọn file Excel" disabled={fileDisabled} onChange={e => {
              const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void choose(file);
            }} />
          <div className={'ct-transfer-file' + (draggingFile ? ' is-dragging' : '') + (fileDisabled ? ' is-disabled' : '')}
            role="group" aria-label="Khu vực kéo thả file Excel" aria-disabled={fileDisabled}
            onDragEnter={dragEnter} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={dropFile}>
            <FileSpreadsheet size={32} aria-hidden="true" />
            <div>
              <strong>{draggingFile ? 'Thả file Excel tại đây' : filename || 'Kéo thả file Excel vào đây'}</strong>
              <small>{fileDisabled ? 'Vui lòng đợi xử lý hoặc hoàn tất lượt nhập.' : filename
                ? 'Kéo thả file khác hoặc bấm Đổi file để kiểm tra lại.'
                : 'Hoặc bấm Chọn file · chỉ .xlsx · tối đa 15 MB'}</small>
            </div>
            <button type="button" disabled={fileDisabled} onClick={() => input.current?.click()}>{filename ? 'Đổi file' : 'Chọn file'}</button>
          </div>
          {!!preview.length && <>
            <div className="ct-transfer-summary" aria-label="Kết quả kiểm tra">
              {([
                ['all', 'Tổng số dòng', preview.length],
                ['ready', 'Có thể nhập', counts.ready],
                ['duplicate', 'Trùng lặp', counts.duplicate],
                ['archived', 'Lưu trữ', counts.archived],
                ['error', 'Dòng lỗi', counts.error],
              ] as const).map(([key, label, value]) => (
                <button type="button" key={key} className={`ct-transfer-stat stat-${key}`} aria-pressed={filter === key} onClick={() => { setFilter(key); setPage(0); }}>
                  <small>{label}</small><strong>{format(value)}</strong>
                </button>
              ))}
            </div>
            {counts.error > 0 && <p className="ct-transfer-warning">Sửa các dòng lỗi trong Excel rồi chọn lại file. Chưa có dữ liệu nào được ghi.</p>}
            {counts.duplicate > 0 && <p className="ct-transfer-hint">Bỏ qua nội dung trùng trong cùng lĩnh vực và level, kể cả mục tiêu lưu trữ; không cập nhật phương pháp hay cách dạy cũ.</p>}
            <div className="ct-transfer-preview">
              <div className="ct-transfer-preview-heading">
                <strong>Xem trước dữ liệu</strong>
                <label aria-label="Lọc kết quả"><select aria-label="Lọc kết quả" value={filter} onChange={e => { setFilter(e.target.value as typeof filter); setPage(0); }}>
                  <option value="all">Tất cả dòng</option><option value="ready">Có thể nhập</option>
                  <option value="duplicate">Trùng lặp</option><option value="archived">Lưu trữ</option><option value="error">Dòng lỗi</option>
                </select></label>
              </div>
              <div className="ct-transfer-rows">
                {visible.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE).map(r => (
                  <article className="ct-transfer-row" key={r.row}>
                    <div className="ct-transfer-row-meta"><b>Dòng {r.row}</b><span className={`ct-transfer-pill pill-${r.state}`}>{labels[r.state]}</span></div>
                    <div className="ct-transfer-row-content">
                      <small>{r.target ? names.get(r.target.fieldId) : names.get(r.fieldId) ?? (r.fieldName || r.fieldId || 'Chưa có lĩnh vực')} · Level {r.level || '—'}</small>
                      <strong>{r.content || 'Chưa có nội dung'}</strong>
                      {!!r.strategy && <details><summary>Phương pháp / Chiến lược</summary><p>{r.strategy}</p></details>}
                      <details><summary>Cách dạy</summary><p>{r.teachingMethod?.trim() || "Chưa bổ sung"}</p></details>
                      {r.state !== 'ready' && <small className={`ct-transfer-message message-${r.state}`}>{r.message}</small>}
                    </div>
                  </article>
                ))}
                {!visible.length && <p className="ct-transfer-hint">Không có dòng nào trong nhóm này.</p>}
              </div>
              <div className="ct-transfer-paging">
                <small>{format(visible.length)} dòng · Trang {safePage + 1}/{pages}</small>
                <button type="button" aria-label="Trang trước" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}><ChevronLeft size={17}/></button>
                <button type="button" aria-label="Trang sau" disabled={safePage + 1 >= pages} onClick={() => setPage(safePage + 1)}><ChevronRight size={17}/></button>
              </div>
            </div>
          </>}
          {started && <div className={`ct-transfer-progress ${complete ? 'is-complete' : ''}`} role="status" aria-live="polite">
            <strong>{complete ? <CheckCircle2 size={18}/> : busy ? <LoaderCircle size={18} className="ct-transfer-spinner"/> : <RefreshCw size={18}/>}
              {complete ? 'Đã hoàn tất nhập dữ liệu' : failed ? 'Tạm dừng — có thể thử lại' : 'Đang nhập dữ liệu'}</strong>
            <progress max={counts.ready || 1} value={progress.processed} aria-label="Tiến độ nhập"/>
            <span>Đã xác nhận {format(progress.processed)}/{format(counts.ready)} mục tiêu · Lượt {progress.next}/{batches.length}</span>
            <small>Thêm mới: {format(progress.created)} · Trùng khi ghi: {format(progress.skipped)} · Bỏ qua lúc kiểm tra: {format(counts.duplicate + counts.archived)}</small>
            {failed && <small>Các lượt đã xác nhận được giữ lại; thử lại sẽ tiếp tục từ lượt chưa xác nhận và kiểm tra trùng trên máy chủ. Nếu lượt mất phản hồi đã được ghi, mục tiêu sẽ được tính là trùng khi thử lại.</small>}
          </div>}
        </> : <>
          <div className="ct-transfer-export-card">
            <FileSpreadsheet size={35}/>
            <div><strong>Xuất ngân hàng mục tiêu</strong><p>Tải dữ liệu của tất cả lĩnh vực từ máy chủ. File gồm nội dung, level, phương pháp, cách dạy, mã lĩnh vực và trạng thái.</p></div>
          </div>
          <label className="ct-transfer-check"><input type="checkbox" checked={includeArchived} disabled={!!busy} onChange={e => setIncludeArchived(e.target.checked)}/>
            <span>Bao gồm mục tiêu đã lưu trữ</span>
          </label>
          <p className="ct-transfer-hint">Có thể chỉnh sửa file để thêm các mục tiêu mới. Nhập lại không ghi đè dữ liệu hiện có.</p>
          {exportNotice && <div className="ct-transfer-success" role="status"><CheckCircle2 size={17}/> {exportNotice}</div>}
        </>}
        {busy && (!started || complete || tab === 'export') && <div role="status" className="ct-transfer-busy"><LoaderCircle className="ct-transfer-spinner" size={17}/> {busy}</div>}
        {error && <p role="alert" className="ct-transfer-error">{error}</p>}
      </div>
      <BankFooter>
        <button type="button" disabled={!!busy} onClick={close}>{complete ? 'Hoàn tất' : 'Đóng'}</button>
        {tab === 'import' && !complete && <button type="button" className="primary" disabled={!!busy || !counts.ready || !!counts.error} onClick={() => void importAll()}>
          {failed ? <RefreshCw size={17}/> : <ArrowUpFromLine size={17}/>} {busy && started ? 'Đang nhập...' : failed ? 'Thử lại lượt còn lại' : `Nhập ${format(counts.ready)} mục tiêu`}
        </button>}
        {tab === 'export' && <button type="button" className="primary" disabled={!!busy} onClick={() => void exportFile(false)}><ArrowDownToLine size={17}/> Xuất Excel</button>}
      </BankFooter>
    </BankModal>
  );
}
