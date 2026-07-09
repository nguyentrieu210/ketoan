import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";

/* ============================================================================
 * Danh mục đơn giản dùng chung — danh sách + form side-panel (Sheet phải), khớp
 * mô tả DanhMucHubPage "mỗi danh mục là danh sách + form side-panel". Dùng cho
 * 12/13 bảng ở lib/simpleLookup.ts (trừ Hợp đồng — bespoke vì nhiều field hơn).
 * Quyền theo RESOURCE "Voucher" (khớp backend simpleLookup.ts).
 * ========================================================================== */

export type LookupFieldOption = { value: string; label: string };
// FK động: nạp option từ 1 API khác (vd Tài khoản kho → /accounts). Khác "select" (tĩnh).
export type LookupLink = {
  api: string;
  params?: Record<string, string | number>;
  valueKey?: string; // khóa dùng làm value option (mặc định "id")
  optionLabel: (o: Record<string, unknown>) => string;
  filter?: (o: Record<string, unknown>) => boolean;
};
export type LookupField =
  | { key: string; label: string; kind: "text"; required?: boolean; placeholder?: string }
  | { key: string; label: string; kind: "number"; required?: boolean; suffix?: string }
  | { key: string; label: string; kind: "date"; required?: boolean }
  | { key: string; label: string; kind: "select"; required?: boolean; options: LookupFieldOption[] }
  | { key: string; label: string; kind: "checkbox"; required?: boolean }
  | { key: string; label: string; kind: "parent"; required?: boolean } // self-ref cây phân cấp (chọn cha)
  | { key: string; label: string; kind: "link"; required?: boolean; link: LookupLink }; // FK động sang API khác

type LinkOption = { id: string; label: string };

export type SimpleLookupPageProps = {
  title: string;
  crumb: string;
  apiPath: string;
  queryKey: string;
  codeLabel?: string;
  fields?: LookupField[];
  fixedValues?: Record<string, string>;
  addLabel?: string;
  emptyHint?: string;
};

type Row = { id: string; code: string; name: string; status: string; note: string | null; [k: string]: unknown };
type ListResp = { items: Row[]; total: number };

const th: CSSProperties = { position: "sticky", top: 0, background: "var(--tk-surface2)", padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap", zIndex: 1 };
const td: CSSProperties = { padding: "9px 12px", borderBottom: "1px solid var(--tk-border)" };
const iconBtn: CSSProperties = { display: "grid", placeItems: "center", width: 28, height: 28, border: "none", borderRadius: 6, background: "transparent", cursor: "pointer" };

export function SimpleLookupPage(props: SimpleLookupPageProps) {
  const { title, crumb, apiPath, queryKey, codeLabel = "Mã", fields = [], fixedValues = {}, addLabel, emptyHint } = props;
  const nav = useNavigate();
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);
  const canView = can(perms, "Voucher", "view");
  const canCreate = can(perms, "Voucher", "create");
  const canUpdate = can(perms, "Voucher", "update");
  const canDelete = can(perms, "Voucher", "delete");

  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ mode: "create" | "edit"; row: Row | null } | null>(null);
  const [delTarget, setDelTarget] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Tùy chỉnh cột (ẩn/hiện các cột phụ) — lưu localStorage per danh mục, giống MISA "tùy chỉnh giao diện".
  const colKey = `kt_lookup_hidden_${queryKey}`;
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try { const raw = localStorage.getItem(colKey); return new Set(raw ? (JSON.parse(raw) as string[]) : []); } catch { return new Set(); }
  });
  const [showColMenu, setShowColMenu] = useState(false);
  const visibleFields = fields.filter((f) => !hidden.has(f.key));
  function toggleCol(key: string) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      try { localStorage.setItem(colKey, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
  }

  const query = useQuery({
    queryKey: [queryKey, currentId, q.trim(), JSON.stringify(fixedValues)],
    enabled: !!currentId && canView,
    queryFn: () => api.get<ListResp>(apiPath, { q: q.trim() || undefined, limit: 500, ...fixedValues }),
  });
  const items = query.data?.items ?? [];
  const byId = new Map(items.map((r) => [r.id, r])); // resolve parent_id → tên (cây phân cấp)

  // Field kind "link" — nạp option FK động từ API khác (mỗi field 1 query độc lập).
  const linkFields = fields.filter((f): f is Extract<LookupField, { kind: "link" }> => f.kind === "link");
  const linkQueries = useQueries({
    queries: linkFields.map((f) => ({
      queryKey: ["lookup-link", f.link.api, JSON.stringify(f.link.params ?? {}), currentId],
      enabled: !!currentId && canView,
      queryFn: () => api.get<{ items: Record<string, unknown>[] }>(f.link.api, { limit: 500, ...(f.link.params ?? {}) }),
    })),
  });
  const linkOptions: Record<string, LinkOption[]> = {};
  const linkMaps: Record<string, Map<string, string>> = {};
  linkFields.forEach((f, i) => {
    const raw = (linkQueries[i].data?.items ?? []).filter(f.link.filter ?? (() => true));
    const opts = raw.map((o) => ({ id: String(o[f.link.valueKey ?? "id"]), label: f.link.optionLabel(o) }));
    linkOptions[f.key] = opts;
    linkMaps[f.key] = new Map(opts.map((o) => [o.id, o.label]));
  });

  // Xuất Excel (CSV UTF-8 BOM để Excel đọc tiếng Việt) — client-side, không cần backend.
  function exportCsv() {
    const cols: Array<{ h: string; get: (r: Row) => string }> = [
      { h: codeLabel, get: (r) => r.code },
      { h: "Tên", get: (r) => r.name },
      ...visibleFields.map((f) => ({ h: f.label, get: (r: Row) => formatFieldValue(f, r[f.key], byId, linkMaps) })),
      { h: "Trạng thái", get: (r) => (r.status === "active" ? "Đang dùng" : "Ngừng dùng") },
      { h: "Ghi chú", get: (r) => r.note ?? "" },
    ];
    const esc = (s: string) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const rows = [cols.map((c) => esc(c.h)).join(",")];
    for (const r of items) rows.push(cols.map((c) => esc(c.get(r))).join(","));
    const blob = new Blob(["﻿" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${queryKey}.csv`; a.click();
    URL.revokeObjectURL(url);
    toast.success(`Đã xuất ${items.length} dòng ra Excel.`);
  }

  async function doDelete() {
    if (!delTarget) return;
    setDeleting(true);
    try {
      await api.del(`${apiPath}/${delTarget.id}`);
      toast.success("Đã xóa.");
      setDelTarget(null);
      void qc.invalidateQueries({ queryKey: [queryKey] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không xóa được (có thể đang được sử dụng).");
    } finally { setDeleting(false); }
  }

  const state: "denied" | "loading" | "error" | "empty" | "data" = !canView ? "denied"
    : !currentId || query.isLoading ? "loading" : query.isError ? "error" : items.length === 0 ? "empty" : "data";
  const colCount = 4 + visibleFields.length;

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ maxWidth: 1080, margin: "0 auto", padding: "18px 24px 40px", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button onClick={() => nav("/danh-muc")} title="Quay lại Danh mục" style={{ display: "grid", placeItems: "center", width: 28, height: 28, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer" }}>
            <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 4l-6 6 6 6" /></svg>
          </button>
          <nav style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "12.5px", color: "var(--tk-faint)" }}>
            <span onClick={() => nav("/danh-muc")} style={{ color: "var(--tk-muted)", cursor: "pointer" }}>Danh mục</span>
            <span>/</span>
            <span style={{ color: "var(--tk-text)", fontWeight: 600 }}>{crumb}</span>
          </nav>
          <div style={{ flex: 1 }} />
          {canCreate && (
            <button onClick={() => setForm({ mode: "create", row: null })} style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>{addLabel ?? `Thêm ${title.toLowerCase()}`}
            </button>
          )}
        </div>

        {state === "denied" ? (
          <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", padding: "48px 24px", textAlign: "center" }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>Không có quyền xem danh mục này</div>
          </div>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7, height: 32, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", width: 260 }}>
                <svg viewBox="0 0 20 20" width={13} height={13} style={{ flex: "none", color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Tìm ${codeLabel.toLowerCase()} / tên`} style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", minWidth: 0 }} />
              </div>
              <div style={{ flex: 1 }} />
              {items.length > 0 && (
                <button onClick={exportCsv} title="Xuất Excel (CSV)" style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 11px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>
                  <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M10 3v9m0 0l-3-3m3 3l3-3M4 15.5h12" /></svg>Xuất Excel
                </button>
              )}
              {fields.length > 0 && (
                <div style={{ position: "relative" }}>
                  <button onClick={() => setShowColMenu((v) => !v)} title="Tùy chỉnh cột" style={{ display: "grid", placeItems: "center", width: 32, height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, background: showColMenu ? "var(--tk-surface2)" : "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer" }}>
                    <svg viewBox="0 0 20 20" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" /><path d="M10 2.5v2M10 15.5v2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M2.5 10h2M15.5 10h2M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" /></svg>
                  </button>
                  {showColMenu && (
                    <>
                      <div onClick={() => setShowColMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
                      <div style={{ position: "absolute", top: 36, right: 0, zIndex: 41, minWidth: 200, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 9, boxShadow: "var(--tk-shadow-lg)", padding: "8px 6px" }}>
                        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--tk-faint)", textTransform: "uppercase", letterSpacing: ".05em", padding: "2px 8px 6px" }}>Hiện cột</div>
                        {fields.map((f) => (
                          <label key={f.key} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 6, cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)" }} className="tk-hv2">
                            <input type="checkbox" checked={!hidden.has(f.key)} onChange={() => toggleCol(f.key)} style={{ width: 15, height: 15, accentColor: "var(--tk-primary)" }} />
                            {f.label}
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
              <button onClick={() => void query.refetch()} title="Tải lại" style={{ display: "grid", placeItems: "center", width: 32, height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer" }}>
                <svg viewBox="0 0 20 20" width={15} height={15} className={query.isFetching ? "animate-spin" : undefined} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M15.5 6.5A6 6 0 106.5 15M15.5 3v3.5H12" /></svg>
              </button>
            </div>

            <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
              <div style={{ overflow: "auto" }}>
                <table style={{ width: "100%", minWidth: 560, borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
                  <thead><tr>
                    <th style={{ ...th, width: 48 }}>STT</th>
                    <th style={{ ...th, width: 120 }}>{codeLabel}</th>
                    <th style={th}>Tên</th>
                    {visibleFields.map((f) => <th key={f.key} style={th}>{f.label}</th>)}
                    <th style={{ ...th, width: 120 }}>Trạng thái</th>
                    <th style={{ ...th, width: 84 }} />
                  </tr></thead>
                  <tbody>
                    {state === "loading" && Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i}><td colSpan={colCount} style={{ padding: "11px 12px", borderBottom: "1px solid var(--tk-border)" }}><div className="tk-skel" style={{ height: 12, borderRadius: 4 }} /></td></tr>
                    ))}
                    {state === "error" && (
                      <tr><td colSpan={colCount} style={{ padding: 40, textAlign: "center" }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--tk-danger)" }}>Không tải được danh sách</div>
                        <button onClick={() => void query.refetch()} style={{ marginTop: 12, height: 30, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Thử lại</button>
                      </td></tr>
                    )}
                    {state === "empty" && (
                      <tr><td colSpan={colCount} style={{ padding: 44, textAlign: "center" }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{q.trim() ? "Không tìm thấy" : `Chưa có ${title.toLowerCase()}`}</div>
                        {emptyHint && <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 4 }}>{emptyHint}</div>}
                      </td></tr>
                    )}
                    {state === "data" && items.map((r, i) => {
                      const active = r.status === "active";
                      return (
                        <tr key={r.id} className="tk-hv2" onClick={() => canUpdate && setForm({ mode: "edit", row: r })} style={{ cursor: canUpdate ? "pointer" : "default" }}>
                          <td style={{ ...td, color: "var(--tk-faint)", fontVariantNumeric: "tabular-nums" }}>{i + 1}</td>
                          <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>{r.code}</td>
                          <td style={{ ...td, fontWeight: 500 }}>{r.name}</td>
                          {visibleFields.map((f) => <td key={f.key} style={{ ...td, color: "var(--tk-muted)" }}>{formatFieldValue(f, r[f.key], byId, linkMaps)}</td>)}
                          <td style={td}>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 21, padding: "0 9px", borderRadius: 99, background: active ? "var(--tk-success-soft)" : "var(--tk-gray-soft)", color: active ? "var(--tk-success)" : "var(--tk-muted)", fontSize: 11, fontWeight: 600 }}>
                              <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{active ? "Đang dùng" : "Ngừng dùng"}
                            </span>
                          </td>
                          <td style={{ ...td, textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                            <span style={{ display: "inline-flex", gap: 2, justifyContent: "flex-end" }}>
                              {canUpdate && (
                                <button onClick={() => setForm({ mode: "edit", row: r })} title="Sửa" style={{ ...iconBtn, color: "var(--tk-muted)" }}>
                                  <svg viewBox="0 0 20 20" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M12.5 4.5l3 3M4 16l1-3.5 8-8 3 3-8 8L4 16z" /></svg>
                                </button>
                              )}
                              {canCreate && (
                                <button onClick={() => setForm({ mode: "create", row: { ...r, code: "" } })} title="Nhân bản" style={{ ...iconBtn, color: "var(--tk-faint)" }}>
                                  <svg viewBox="0 0 20 20" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M7 7V4.5h8.5V13H13M4.5 7H13v8.5H4.5z" /></svg>
                                </button>
                              )}
                              {canDelete && (
                                <button onClick={() => setDelTarget(r)} title="Xóa" style={{ ...iconBtn, color: "var(--tk-faint)" }}>
                                  <svg viewBox="0 0 20 20" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M5 6h10M8 6V4.5h4V6M6.5 6l.5 9.5h6L13.5 6" /></svg>
                                </button>
                              )}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {state === "data" && (
                <div style={{ padding: "8px 14px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "11.5px", color: "var(--tk-faint)" }}>{items.length} bản ghi.</div>
              )}
            </div>
          </>
        )}
      </div>

      <Sheet open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        {form && (
          <LookupForm
            title={title}
            codeLabel={codeLabel}
            apiPath={apiPath}
            fields={fields}
            fixedValues={fixedValues}
            mode={form.mode}
            row={form.row}
            parentOptions={items}
            linkOptions={linkOptions}
            onSaved={() => { setForm(null); void qc.invalidateQueries({ queryKey: [queryKey] }); }}
          />
        )}
      </Sheet>

      {delTarget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={() => !deleting && setDelTarget(null)}>
          <div style={{ width: "min(420px,94vw)", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>Xóa "{delTarget.name}"?</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-faint)" }}>Bản ghi sẽ chuyển sang ngừng dùng, không hiện lại trong danh sách.</div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button disabled={deleting} onClick={() => setDelTarget(null)} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Hủy</button>
              <button disabled={deleting} onClick={() => void doDelete()} style={{ height: 34, padding: "0 16px", border: "none", borderRadius: 8, background: "var(--tk-danger)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: deleting ? 0.6 : 1 }}>Xóa</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function formatFieldValue(f: LookupField, v: unknown, byId?: Map<string, Row>, linkMaps?: Record<string, Map<string, string>>): string {
  if (f.kind === "checkbox") return Number(v) === 1 ? "✓" : "—";
  if (v === null || v === undefined || v === "") return "—";
  if (f.kind === "parent") return byId?.get(String(v))?.name ?? "—";
  if (f.kind === "link") return linkMaps?.[f.key]?.get(String(v)) ?? "—";
  if (f.kind === "select") return f.options.find((o) => o.value === v)?.label ?? String(v);
  if (f.kind === "number") return `${Number(v).toLocaleString("vi-VN")}${f.suffix ? " " + f.suffix : ""}`;
  return String(v);
}

function LookupForm({ title, codeLabel, apiPath, fields, fixedValues, mode, row, parentOptions, linkOptions, onSaved }: {
  title: string; codeLabel: string; apiPath: string; fields: LookupField[]; fixedValues: Record<string, string>;
  mode: "create" | "edit"; row: Row | null; parentOptions: Row[]; linkOptions: Record<string, LinkOption[]>; onSaved: () => void;
}) {
  const [code, setCode] = useState(row?.code ?? "");
  const [name, setName] = useState(row?.name ?? "");
  const [note, setNote] = useState(row?.note ?? "");
  const [status, setStatus] = useState(row?.status ?? "active");
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(fields.map((f) => [f.key, row?.[f.key] != null ? String(row[f.key]) : ""])),
  );
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!code.trim()) return toast.error("Chưa nhập mã.");
    if (!name.trim()) return toast.error("Chưa nhập tên.");
    for (const f of fields) {
      if (f.required && !values[f.key]) return toast.error(`Chưa nhập ${f.label.toLowerCase()}.`);
    }
    setBusy(true);
    const payload: Record<string, unknown> = { code: code.trim(), name: name.trim(), status, note: note.trim() || null, ...fixedValues };
    for (const f of fields) {
      const raw = values[f.key];
      if (f.kind === "checkbox") payload[f.key] = Number(raw) === 1 ? 1 : 0;
      else payload[f.key] = raw === "" ? null : f.kind === "number" ? Number(raw) : raw;
    }
    try {
      if (mode === "create") await api.post(apiPath, payload);
      else await api.put(`${apiPath}/${row!.id}`, payload);
      toast.success(mode === "create" ? "Đã thêm." : "Đã lưu.");
      onSaved();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không lưu được.");
    } finally { setBusy(false); }
  }

  const label: CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
  const input: CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

  return (
    <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-md">
      <div style={{ padding: "18px 20px", borderBottom: "1px solid var(--tk-border)" }}>
        <SheetTitle style={{ fontSize: 16 }}>{mode === "create" ? `Thêm ${title.toLowerCase()}` : `Sửa ${title.toLowerCase()}`}</SheetTitle>
        <SheetDescription style={{ fontSize: "11.5px" }}>{codeLabel} là bắt buộc và duy nhất trong công ty.</SheetDescription>
      </div>
      <div style={{ padding: 20, display: "grid", gap: 12, flex: 1 }}>
        <div><label style={label}>{codeLabel} *</label><input value={code} onChange={(e) => setCode(e.target.value)} style={input} /></div>
        <div><label style={label}>Tên *</label><input value={name} onChange={(e) => setName(e.target.value)} style={input} /></div>
        {fields.map((f) => {
          if (f.kind === "checkbox") {
            return (
              <label key={f.key} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)" }}>
                <input type="checkbox" checked={Number(values[f.key]) === 1} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.checked ? "1" : "0" }))} style={{ width: 16, height: 16, accentColor: "var(--tk-primary)" }} />
                {f.label}
              </label>
            );
          }
          return (
            <div key={f.key}>
              <label style={label}>{f.label}{f.required ? " *" : ""}</label>
              {f.kind === "parent" && (
                <select value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} style={input}>
                  <option value="">— Không (cấp gốc) —</option>
                  {parentOptions.filter((o) => o.id !== row?.id).map((o) => <option key={o.id} value={o.id}>{o.code} - {o.name}</option>)}
                </select>
              )}
              {f.kind === "select" && (
                <select value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} style={input}>
                  <option value="">— Chọn —</option>
                  {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              )}
              {f.kind === "link" && (
                <select value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} style={input}>
                  <option value="">— Không gắn —</option>
                  {(linkOptions[f.key] ?? []).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              )}
              {(f.kind === "text" || f.kind === "number" || f.kind === "date") && (
                <input
                  type={f.kind === "number" ? "number" : f.kind === "date" ? "date" : "text"}
                  value={values[f.key]}
                  placeholder={f.kind === "text" ? f.placeholder : undefined}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  style={input}
                />
              )}
            </div>
          );
        })}
        <div><label style={label}>Ghi chú</label><textarea value={note ?? ""} onChange={(e) => setNote(e.target.value)} rows={2} style={{ ...input, height: "auto", padding: "8px 10px", resize: "vertical" }} /></div>
        <div>
          <label style={label}>Trạng thái</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} style={input}>
            <option value="active">Đang dùng</option>
            <option value="inactive">Ngừng dùng</option>
          </select>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "14px 20px", borderTop: "1px solid var(--tk-border)" }}>
        <button disabled={busy} onClick={() => void submit()} style={{ height: 36, padding: "0 20px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Lưu</button>
      </div>
    </SheetContent>
  );
}
