import {sharedQuery} from '../../shared/realtime/sharedSnapshot';
import {readBank,writeBank,clearBank} from "../../shared/cache/cacheStore";
import {
  BankModal,
  BankHeader,
  BankFooter,
  FieldIconPicker,
} from "./BankModal";
import { Shapes, Save, X as XIcon, ArrowDownUp } from "lucide-react";
import { TargetTransferModal } from "./TargetTransferModal";
import {
  beginOperation,
  toast,
  operationError,
} from "../../shared/components/OperationFeedback";
import {
  Search,
  Layers,
  Target,
  Lightbulb,
  BookOpen,
  ListChecks,
  ShoppingBasket,
} from "lucide-react";
import "../workspace.css";
import "./bank-mobile.css";
import "./domain-icons.css";
import { domainArtUrl, resolveDomainArt } from "./domainArt";
import { DomainProgress } from "./DomainProgress";
import { AppIcon } from "../../shared/components/AppIcon";
import { useConfirm } from "../../shared/components/ConfirmDialog";
import { Contributions } from "./Contributions";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { collection, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../../app/firebase";
import { useAuth } from "../auth/AuthProvider";
type Field = {
  id: string;
  name: string;
  icon: string;
  order: number;
  status: string;
};
type Target = {
  id: string;
  fieldId: string;
  level: number;
  content: string;
  strategy: string;
  teachingMethod?: string;
  status: string;
};
type Edit = {
  kind: "fields" | "targets";
  id?: string;
  name: string;
  icon: string;
  order: number;
  fieldId: string;
  level: number;
  content: string;
  strategy: string;
  teachingMethod?: string;
  status: string;
};
const colors = [
  "#ffe4ed",
  "#f9e5f5",
  "#fff3cc",
  "#eee5ff",
  "#e6f5d8",
  "#ffe8d9",
  "#dff3ff",
];
const blank: Edit = {
  kind: "fields",
  name: "",
  icon: "ct-art-9",
  order: 1,
  fieldId: "",
  level: 1,
  content: "",
  strategy: "",
  teachingMethod: "",
  status: "active",
};
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
export function TargetBank({ childId }: { childId: string }) {
  const { profile, user, serverVerified } = useAuth();
  const confirm = useConfirm();
  const seedPending = useRef(false);
  const cartPending = useRef(false);
  const selectionSlot = useRef<HTMLDivElement>(null);
  const selectionBar = useRef<HTMLDivElement>(null);
  const perms = profile?.globalPermissions || [],
    all = perms.includes("targets.read"),
    create = perms.includes("targets.create"),
    update = perms.includes("targets.update"),
    archive = perms.includes("targets.archive");
  const canTransfer = !!serverVerified && profile?.status === "active" && !!profile.roleIds?.includes("admin") && all && create;
  const [transferOpen, setTransferOpen] = useState(false);
  const [fields, F] = useState<Field[]>([]),
    [targets, T] = useState<Target[]>([]),
    [field, S] = useState(""),
    [q, Q] = useState(""),
    [level, L] = useState("all"),
    [arch, A] = useState(false),
    [edit, E] = useState<Edit | null>(null),
    [busy, B] = useState(false),
    [error, Err] = useState(""),
    [loaded, Loaded] = useState([false, false]),
    [selected, Select] = useState<string[]>([]),
    [expanded, X] = useState<string[]>([]);
  useEffect(() => {
    F([]);
    T([]);
    Loaded([false, false]);
    Err("");
    const source = (name: string) =>
      all
        ? collection(db, name)
        : query(collection(db, name), where("status", "==", "active"));
    let alive = true;
    let fieldsFresh = false, targetsFresh = false;
    const uid = user?.uid;
    const canCache = !!uid && !!serverVerified && profile?.status === "active" && (all || profile.roleIds?.includes("teacher"));
    if (canCache && uid) {
      void readBank<Field>(uid,"fieldsCache").then(data=>{if(alive&&!fieldsFresh&&data){F(data);Loaded(v=>[true,v[1]]);}});
      void readBank<Target>(uid,"targetsCache").then(data=>{if(alive&&!targetsFresh&&data){T(data);Loaded(v=>[v[0],true]);}});
    }
    const fail = (e: Error) => { if(!alive)return; fieldsFresh=true;targetsFresh=true;F([]);T([]);Err(e.message);if(uid)void clearBank(uid); };
    const a = sharedQuery(
      uid || "", source("fields"),
      (s) => {
        if(!alive || s.metadata.fromCache || s.metadata.hasPendingWrites)return;
        fieldsFresh=true;
        const data=s.docs.map((d) => ({ ...d.data(), id: d.id }) as Field);
        F(data);
        if(canCache&&uid)void writeBank(uid,"fieldsCache",data.filter(d=>d.status==="active").map(({id,name,icon,order,status})=>({id,name,icon,order,status})));
        Loaded((v) => [true, v[1]]);
      },
      fail,
    );
    const b = sharedQuery(
      uid || "", source("targets"),
      (s) => {
        if(!alive || s.metadata.fromCache || s.metadata.hasPendingWrites)return;
        targetsFresh=true;
        const data=s.docs.map((d) => ({ ...d.data(), id: d.id }) as Target);
        T(data);
        if(canCache&&uid)void writeBank(uid,"targetsCache",data.filter(d=>d.status==="active").map(({id,fieldId,level,content,strategy,teachingMethod,status})=>({id,fieldId,level,content,strategy,...(typeof teachingMethod==="string"?{teachingMethod}:{}),status})));
        Loaded((v) => [v[0], true]);
      },
      fail,
    );
    return () => {
      alive=false;
      a();
      b();
    };
  }, [all,user?.uid,serverVerified,profile?.status,profile?.roleIds?.includes("teacher")]);
  const visible = fields
    .filter((f) => arch || f.status === "active")
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "vi"));
  const current = visible.find((f) => f.id === field) || visible[0];
  const rows = targets
    .filter(
      (t) =>
        t.fieldId === current?.id &&
        (arch || t.status === "active") &&
        (level === "all" || String(t.level) === level) &&
        normalize(t.content + " " + t.strategy + " " + (t.teachingMethod ?? "")).includes(normalize(q)),
    )
    .sort(
      (a, b) => a.level - b.level || a.content.localeCompare(b.content, "vi"),
    );
  const levels = [
    ...new Set(
      targets.filter((t) => t.fieldId === current?.id).map((t) => t.level),
    ),
  ].sort((a, b) => a - b);
  const chosen = rows.filter((t) => selected.includes(t.id));
  const hasSelection = chosen.length > 0;
  const addBlockedReason = chosen.length > 50
    ? "Mỗi lần chỉ thêm tối đa 50 mục tiêu."
    : hasSelection && (current?.status !== "active" || chosen.some((t) => t.status !== "active"))
      ? "Không thể thêm mục tiêu hoặc lĩnh vực đã lưu trữ."
      : "";
  const canAdd = hasSelection && !addBlockedReason && !busy;

  // Reserve the exact floating bar height at the end of the list and keep it
  // above the mobile navigation (including its real safe-area/label height).
  useEffect(() => {
    const slot = selectionSlot.current, bar = selectionBar.current;
    if (!hasSelection || !slot || !bar) return;
    const nav = slot.closest(".ct-shell")?.querySelector<HTMLElement>(".bottom-nav");
    const measure = () => {
      slot.style.setProperty("--ct-bank-selection-height", `${Math.ceil(bar.getBoundingClientRect().height)}px`);
      if (nav) slot.style.setProperty("--ct-bank-nav-height", `${Math.ceil(nav.getBoundingClientRect().height)}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(bar);
    if (nav) observer?.observe(nav);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [hasSelection]);
  async function run(name: string, data: unknown) {
    B(true);
    Err("");
    const finish = beginOperation("Đang xử lý mục tiêu...");
    try {
      await httpsCallable(functions, name)(data);
      E(null);
      toast("success", "Đã xử lý mục tiêu.");
    } catch (e) {
      operationError(e);
      Err(e instanceof Error ? e.message : String(e));
    } finally {
      finish();
      B(false);
    }
  }
  async function seedFields() {
    if (busy || !create || seedPending.current) return;
    seedPending.current = true;
    try {
      const accepted = await confirm({
        title: "Khởi tạo 9 lĩnh vực?",
        message: "Hệ thống chỉ bổ sung những lĩnh vực mặc định còn thiếu. Các lĩnh vực và mục tiêu hiện có sẽ không bị sửa đổi hoặc ghi đè.",
        confirmLabel: "Khởi tạo",
      });
      if (accepted) await run("seedTargetFields", {});
    } finally {
      seedPending.current = false;
    }
  }
  async function add() {
    if (!canAdd || cartPending.current) return;
    cartPending.current = true;
    B(true);
    Err("");
    const finish = beginOperation("Đang xử lý mục tiêu...");
    try {
      const result = await httpsCallable<unknown, { changed: number }>(
        functions,
        "mutateCart",
      )({ childId, action: "add", targetIds: chosen.map((t) => t.id) });
      Select([]);
      toast("success", `Đã thêm ${result.data.changed} mục tiêu mới vào giỏ.`);
    } catch (e) {
      operationError(e);
      Err(e instanceof Error ? e.message : String(e));
    } finally {
      finish();
      cartPending.current = false;
      B(false);
    }
  }
  function save(e: FormEvent) {
    e.preventDefault();
    if (edit) {
      // A goal loaded from an older cache may not have this optional field. Do not erase it on save.
      const { teachingMethod, ...rest } = edit;
      void run("saveBankEntry", edit.kind === "targets" && teachingMethod !== undefined
        ? { ...rest, teachingMethod } : rest);
    }
  }
  return (
    <section className="hh-workspace hh-bank-workspace">
      <div className="toolbar hh-work-head">
        <h2>
          <AppIcon symbol="◎" /> Ngân hàng mục tiêu
        </h2>
        <label className="hh-work-search">
          <Search size={17} />
          <input
            aria-label="Tìm mục tiêu"
            className="search"
            placeholder="Tìm mục tiêu..."
            value={q}
            onChange={(e) => Q(e.target.value)}
          />
        </label>
        <select
          aria-label="Lọc Level"
          value={level}
          onChange={(e) => L(e.target.value)}
        >
          <option value="all">Tất cả Level</option>
          {levels.map((l) => (
            <option key={l} value={l}>
              Level {l}
            </option>
          ))}
        </select>
      </div>
      <div className="toolbar">
        <Contributions fields={fields} />
        {canTransfer && (
          <button type="button" disabled={busy} onClick={() => setTransferOpen(true)}>
            <ArrowDownUp size={17} /> Nhập / Xuất
          </button>
        )}
        {create && (
          <>
            <button
              type="button"
              className="yellow"
              disabled={busy}
              onClick={() => void seedFields()}
            >
              Khởi tạo 9 lĩnh vực
            </button>
            <button onClick={() => E({ ...blank })}>
              <AppIcon symbol="＋" /> Lĩnh vực
            </button>
            <button
              className="primary"
              disabled={!current || current.status !== "active"}
              onClick={() =>
                E({ ...blank, kind: "targets", fieldId: current!.id })
              }
            >
              <AppIcon symbol="＋" /> Mục tiêu
            </button>
          </>
        )}
        {all && (
          <label>
            <input
              type="checkbox"
              checked={arch}
              onChange={(e) => A(e.target.checked)}
            />{" "}
            Hiện lưu trữ
          </label>
        )}
        {update && current && (
          <button onClick={() => E({ ...blank, ...current, kind: "fields" })}>
            Sửa lĩnh vực
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!loaded.every(Boolean) && <p>Đang tải ngân hàng...</p>}
      <div className="domains">
        {visible.map((f, i) => (
          <button
            key={f.id}
            style={{ background: colors[i % colors.length] }}
            aria-pressed={current?.id === f.id}
            className={"domain " + (current?.id === f.id ? "active" : "")}
            onClick={() => {
              S(f.id);
              L("all");
              Select([]);
            }}
          >
            <span className="ct-domain-art">
              <img src={domainArtUrl(resolveDomainArt(f.icon, f.id))} alt="" width={384} height={384} />
            </span>
            <b>
              {f.name}
              {f.status === "archived" ? " (Lưu trữ)" : ""}
            </b>
            <small>
              {
                targets.filter(
                  (t) => t.fieldId === f.id && t.status === "active",
                ).length
              }{" "}
              mục tiêu
            </small>
            <DomainProgress total={targets.filter(t => t.fieldId === f.id && t.status === "active").length} achieved={null} />
          </button>
        ))}
      </div>
      <div className="table-wrap">
        <table className={`hh-bank-table${update ? " ct-bank-editable" : ""}`}>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả"
                  checked={!!rows.length && chosen.length === rows.length}
                  onChange={(e) =>
                    Select(e.target.checked ? rows.map((t) => t.id) : [])
                  }
                />
              </th>
              <th>STT</th>
              <th>
                <Layers size={15} /> Level
              </th>
              <th>
                <Target size={15} /> Mục tiêu
              </th>
              <th className="strategy">
                <Lightbulb size={15} /> Phương pháp / Chiến lược
              </th>
              <th className="ct-bank-method">
                <BookOpen size={15} /> Cách dạy
              </th>
              {update && <th className="ct-bank-actions-head">Thao tác</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((t, i) => (
              <tr
                key={t.id}
                className={"ct-selectable-row " + (selected.includes(t.id) ? "hh-selected" : "")}
                onClick={(e) => {
                  if ((e.target as Element).closest("button,input,a,select,textarea,label,[role=button]")) return;
                  if (window.getSelection()?.toString()) return;
                  Select(v => v.includes(t.id) ? v.filter(x => x !== t.id) : [...v, t.id]);
                }}
              >
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Chọn mục tiêu ${i + 1}`}
                    checked={selected.includes(t.id)}
                    onChange={(e) =>
                      Select((v) =>
                        e.target.checked
                          ? [...v, t.id]
                          : v.filter((x) => x !== t.id),
                      )
                    }
                  />
                </td>
                <td>{i + 1}</td>
                <td>
                  <span className="level">L{t.level}</span>
                </td>
                <td>
                  <span className="hh-bank-goal-label">
                    <Target size={14} /> Mục tiêu
                  </span>
                  {t.content}
                  {t.status === "archived" && " (Lưu trữ)"}
                  <button
                    className="mobile-detail"
                    onClick={() =>
                      X((v) =>
                        v.includes(t.id)
                          ? v.filter((x) => x !== t.id)
                          : [...v, t.id],
                      )
                    }
                  >
                    Chi tiết <AppIcon symbol="›" />
                  </button>
                  {expanded.includes(t.id) && (
                    <p className="mobile-strategy">{t.strategy}</p>
                  )}
                </td>
                <td className="strategy">{t.strategy}</td>
                <td className="ct-bank-method">
                  <span className="ct-bank-method-label"><BookOpen size={14} /> Cách dạy</span>
                  {typeof t.teachingMethod === "string" && t.teachingMethod.trim() ? <div className="ct-bank-method-text">{t.teachingMethod}</div> : <span className="ct-bank-method-empty">Chưa bổ sung</span>}
                </td>
                {update && (
                  <td>
                    <button
                      onClick={() => E({ ...blank, ...t, teachingMethod: typeof t.teachingMethod === "string" ? t.teachingMethod : undefined, kind: "targets" })}
                    >
                      <AppIcon symbol="✎" /> Sửa
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {loaded.every(Boolean) && !rows.length && (
          <p className="empty">Chưa có mục tiêu phù hợp.</p>
        )}
      </div>
      {hasSelection && (
        <div className="ct-bank-selection-slot" ref={selectionSlot}>
          <div className="ct-bank-selection-bar" ref={selectionBar} role="region" aria-label="Thao tác mục tiêu đã chọn">
            <div className="ct-bank-selection-summary" role="status" aria-live="polite">
              <span className="ct-bank-selection-icon"><ListChecks size={21} aria-hidden="true" /></span>
              <div><small>Đã chọn</small><strong>{chosen.length} mục tiêu</strong></div>
            </div>
            <div className="ct-bank-selection-actions">
              <button type="button" className="ct-bank-selection-clear" disabled={busy} onClick={() => Select([])}>
                <XIcon size={16} /> Bỏ chọn
              </button>
              <button type="button" className="primary ct-bank-selection-add" disabled={!canAdd} onClick={() => void add()}>
                <ShoppingBasket size={18} /> {busy ? "Đang xử lý..." : "Thêm vào giỏ"}
              </button>
            </div>
            {addBlockedReason && <p className="ct-bank-selection-warning" role="status">{addBlockedReason}</p>}
          </div>
        </div>
      )}
      {canTransfer && transferOpen && <TargetTransferModal onClose={() => setTransferOpen(false)} />}
      {edit && (
        <BankModal onClose={() => E(null)} busy={busy}>
          <form className="hh-bank-form" onSubmit={save}>
            <BankHeader
              icon={edit.kind === "fields" ? Shapes : Target}
              title={`${edit.id ? "Chỉnh sửa" : "Thêm mới"} ${edit.kind === "fields" ? "lĩnh vực" : "mục tiêu"}`}
              subtitle="Ngân hàng mục tiêu can thiệp"
              onClose={() => E(null)}
              busy={busy}
            />
            <div className="hh-bank-body">
              {edit.kind === "fields" ? (
                <>
                  <div className="hh-bank-pair">
                    <label>
                      Tên lĩnh vực
                      <input
                        required
                        value={edit.name}
                        onChange={(e) => E({ ...edit, name: e.target.value })}
                      />
                    </label>
                    <label>
                      Thứ tự
                      <input
                        type="number"
                        min="0"
                        max="9999"
                        value={edit.order}
                        onChange={(e) =>
                          E({ ...edit, order: Number(e.target.value) })
                        }
                      />
                    </label>
                  </div>
                  <FieldIconPicker
                    value={edit.icon}
                    fieldId={edit.id}
                    name={edit.name}
                    onChange={(icon) => E({ ...edit, icon })}
                  />
                </>
              ) : (
                <>
                  <div className="hh-bank-pair">
                    <label>
                      Lĩnh vực
                      <select
                        value={edit.fieldId}
                        onChange={(e) =>
                          E({ ...edit, fieldId: e.target.value })
                        }
                      >
                        {fields
                          .filter(
                            (f) =>
                              f.status === "active" || f.id === edit.fieldId,
                          )
                          .map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Level
                      <input
                        type="number"
                        min="1"
                        max="99"
                        value={edit.level}
                        onChange={(e) =>
                          E({ ...edit, level: Number(e.target.value) })
                        }
                      />
                    </label>
                  </div>
                  <label>
                    <span>
                      <Target size={16} /> Nội dung mục tiêu *
                    </span>
                    <textarea
                      required
                      maxLength={4000}
                      value={edit.content}
                      onChange={(e) => E({ ...edit, content: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>
                      <Lightbulb size={16} /> Phương pháp / Chiến lược
                    </span>
                    <textarea
                      maxLength={8000}
                      value={edit.strategy}
                      onChange={(e) => E({ ...edit, strategy: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>
                      <BookOpen size={16} /> Cách dạy
                    </span>
                    <textarea
                      maxLength={8000}
                      value={edit.teachingMethod ?? ""}
                      placeholder="Hướng dẫn cách tổ chức hoạt động, gợi ý và hỗ trợ trẻ..."
                      onChange={(e) => E({ ...edit, teachingMethod: e.target.value })}
                    />
                  </label>
                </>
              )}
              {edit.id && archive && (
                <label>
                  Trạng thái
                  <select
                    value={edit.status}
                    onChange={(e) => E({ ...edit, status: e.target.value })}
                  >
                    <option value="active">Hoạt động</option>
                    <option value="archived">Lưu trữ</option>
                  </select>
                </label>
              )}
              {error && <p role="alert">{error}</p>}
            </div>
            <BankFooter>
              <button type="button" disabled={busy} onClick={() => E(null)}>
                <XIcon size={16} /> Hủy
              </button>
              <button className="primary" disabled={busy}>
                <Save size={16} /> {busy ? "Đang lưu..." : "Lưu"}
              </button>
            </BankFooter>
          </form>
        </BankModal>
      )}
    </section>
  );
}
