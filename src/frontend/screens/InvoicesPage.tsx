import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, todayIso, deburr, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Hóa đơn bán ra / mua vào — dùng chung 1 màn theo `direction`. Design Toka
 * (inline-style + --tk-*, base 13.5px). Wiring REST KeToan:
 *   GET  /invoices?direction&status&from&to&q&limit → {items,total,has_more}
 *   POST /invoices/:id/post · /:id/cancel {cancel_reason}
 * ========================================================================== */

export type InvoiceRow = {
  id: string; direction: string; invoice_no: string | null; posting_date: string;
  party_name: string | null; party_tax_code: string | null;
  invoice_symbol: string | null; invoice_number: string | null;
  net_amount: number; tax_amount: number; total_amount: number; paid_amount: number; status: string;
};
type ListResp = { items: InvoiceRow[]; total: number; has_more: boolean };

const ST_MAP: Record<string, { l: string; cl: string; bg: string }> = {
  draft: { l: "Nháp", cl: "var(--tk-muted)", bg: "var(--tk-gray-soft)" },
  posted: { l: "Đã ghi sổ", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  cancelled: { l: "Đã hủy", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
};
const KY_OPTS = [
  { k: "thisMonth", label: "Tháng này" }, { k: "lastMonth", label: "Tháng trước" },
  { k: "thisQuarter", label: "Quý này" }, { k: "thisYear", label: "Năm nay" }, { k: "all", label: "Tất cả" },
];
function rangeOf(k: string): { from?: string; to?: string } {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const pad = (n: number) => String(n).padStart(2, "0");
  const f = (x: Date) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  if (k === "thisMonth") return { from: f(new Date(y, m, 1)), to: f(new Date(y, m + 1, 0)) };
  if (k === "lastMonth") return { from: f(new Date(y, m - 1, 1)), to: f(new Date(y, m, 0)) };
  if (k === "thisQuarter") { const q = Math.floor(m / 3); return { from: f(new Date(y, q * 3, 1)), to: f(new Date(y, q * 3 + 3, 0)) }; }
  if (k === "thisYear") return { from: `${y}-01-01`, to: `${y}-12-31` };
  return {};
}
const fmt = (n: number): string => { const v = Math.round(Number(n) || 0); return v === 0 ? "" : v.toLocaleString("vi-VN"); };
const fmtAll = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");

export default function InvoicesPage({ direction }: { direction: "sales" | "purchase" }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const isSales = direction === "sales";
  const objLabel = isSales ? "Khách hàng" : "Nhà cung cấp";
  const listKey = ["invoices", direction, currentId] as const;

  const [ky, setKy] = useState("thisMonth");
  const [status, setStatus] = useState<string>("all");
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);
  const [busy, setBusy] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<InvoiceRow | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [payTarget, setPayTarget] = useState<InvoiceRow | null>(null);

  const cashQuery = useQuery({
    queryKey: ["accounts-cash", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Array<{ id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null }> }>("/accounts", { limit: 1000 }),
  });
  const cashAccounts = (cashQuery.data?.items ?? []).filter((a) => a.is_group === 0 && a.status === "active" && !a.deleted_at && /^11[12]/.test(a.account_number ?? ""));

  const range = rangeOf(ky);
  const listQuery = useQuery({
    queryKey: [...listKey, ky, status, limit],
    enabled: !!currentId,
    queryFn: () => api.get<ListResp>("/invoices", {
      direction, ...(status !== "all" ? { status } : {}), from: range.from, to: range.to, limit, offset: 0,
    }),
  });

  const all = listQuery.data?.items ?? [];
  const rows = useMemo(() => {
    const nq = deburr(q.trim()).toLowerCase();
    return all.filter((r) => !nq || deburr(`${r.invoice_no ?? ""} ${r.invoice_number ?? ""} ${r.party_name ?? ""}`).toLowerCase().includes(nq));
  }, [all, q]);

  const totNet = rows.reduce((a, r) => a + r.net_amount, 0);
  const totTax = rows.reduce((a, r) => a + r.tax_amount, 0);
  const totAll = rows.reduce((a, r) => a + r.total_amount, 0);

  async function post1(id: string) {
    setBusy(true);
    try { await api.post(`/invoices/${id}/post`, {}); toast.success("Đã ghi sổ hóa đơn."); void qc.invalidateQueries({ queryKey: listKey }); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không ghi sổ được.")); } finally { setBusy(false); }
  }
  async function doCancel() {
    if (!cancelTarget || !cancelReason.trim()) return;
    setBusy(true);
    try {
      await api.post(`/invoices/${cancelTarget.id}/cancel`, { cancel_reason: cancelReason.trim() });
      toast.success("Đã hủy hóa đơn (bút toán đảo)."); setCancelTarget(null); setCancelReason("");
      void qc.invalidateQueries({ queryKey: listKey });
    } catch (e) { toast.error(voucherErrorMessage(e, "Không hủy được.")); } finally { setBusy(false); }
  }
  function exportCsv() {
    const head = ["Số HĐ", "Ngày", "Ký hiệu", "Số HĐ GTGT", objLabel, "MST", "Tiền hàng", "Thuế GTGT", "Tổng", "Trạng thái"];
    const lines = rows.map((r) => [r.invoice_no ?? "", formatDateVN(r.posting_date), r.invoice_symbol ?? "", r.invoice_number ?? "", r.party_name ?? "", r.party_tax_code ?? "", r.net_amount, r.tax_amount, r.total_amount, ST_MAP[r.status]?.l ?? r.status].map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","));
    const blob = new Blob(["﻿" + [head.join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `hoa-don-${direction}-${todayIso()}.csv`; a.click();
  }

  const metrics = [
    { label: "Tổng tiền hàng", value: fmtAll(totNet), sub: `${rows.length} hóa đơn`, cl: "var(--tk-text)" },
    { label: "Tổng thuế GTGT", value: fmtAll(totTax), sub: isSales ? "đầu ra" : "đầu vào được khấu trừ", cl: "var(--tk-warning)" },
    { label: "Tổng thanh toán", value: fmtAll(totAll), sub: "tiền hàng + thuế", cl: "var(--tk-primary)" },
  ];

  const th: React.CSSProperties = { position: "sticky", top: 0, background: "var(--tk-surface2)", padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const menuBtn: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 11px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit" };
  const caret = <svg viewBox="0 0 20 20" width={12} height={12} fill="none" stroke="var(--tk-faint)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 8l4 4 4-4" /></svg>;
  const showState: "loading" | "error" | "empty" | "data" = listQuery.isLoading ? "loading" : listQuery.isError ? "error" : rows.length === 0 ? "empty" : "data";
  const tdBase: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)" };

  return (
    <div style={{ flex: 1, overflow: "auto" }} onClick={() => setMenu(null)}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1440, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 14 }}>
          {metrics.map((m) => (
            <div key={m.label} style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "13px 16px", boxShadow: "var(--tk-shadow)" }}>
              <span style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--tk-muted)" }}>{m.label}</span>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 6 }}>
                <span style={{ fontSize: 21, fontWeight: 600, fontVariantNumeric: "tabular-nums", letterSpacing: "-.01em", color: m.cl }}>{m.value}</span>
                <span style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>{m.sub}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Toolbar */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, flexWrap: "wrap", position: "relative", zIndex: 30 }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => nav(`/hoa-don/moi?direction=${direction}`)} style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 13px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
            <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>
            {isSales ? "Lập hóa đơn bán" : "Nhập hóa đơn mua"}
          </button>
          <div style={{ width: 1, height: 20, background: "var(--tk-border)", margin: "0 2px" }} />
          <div style={{ position: "relative" }}>
            <button onClick={() => setMenu(menu === "ky" ? null : "ky")} style={menuBtn}><span style={{ color: "var(--tk-faint)" }}>Kỳ:</span> {KY_OPTS.find((o) => o.k === ky)?.label} {caret}</button>
            {menu === "ky" && (
              <div style={{ position: "absolute", top: 36, left: 0, width: 180, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow-lg)", padding: 5, zIndex: 80 }}>
                {KY_OPTS.map((o) => <button key={o.k} onClick={() => { setKy(o.k); setMenu(null); }} style={{ display: "block", width: "100%", padding: "7px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)", textAlign: "left", fontWeight: ky === o.k ? 600 : 400, fontFamily: "inherit" }}>{o.label}</button>)}
              </div>
            )}
          </div>
          <div style={{ position: "relative" }}>
            <button onClick={() => setMenu(menu === "st" ? null : "st")} style={menuBtn}><span style={{ color: "var(--tk-faint)" }}>Trạng thái:</span> {status === "all" ? "Tất cả" : ST_MAP[status]?.l} {caret}</button>
            {menu === "st" && (
              <div style={{ position: "absolute", top: 36, left: 0, width: 180, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow-lg)", padding: 5, zIndex: 80 }}>
                {[{ k: "all", label: "Tất cả", dot: "var(--tk-border2)" }, ...Object.keys(ST_MAP).map((k) => ({ k, label: ST_MAP[k].l, dot: ST_MAP[k].cl }))].map((o) => (
                  <button key={o.k} onClick={() => { setStatus(o.k); setMenu(null); }} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "7px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)", textAlign: "left", fontWeight: status === o.k ? 600 : 400, fontFamily: "inherit" }}>
                    <span style={{ width: 7, height: 7, borderRadius: 99, background: o.dot, flex: "none" }} />{o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 7, height: 32, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", width: 260 }}>
            <svg viewBox="0 0 20 20" width={13} height={13} style={{ flex: "none", color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Tìm số HĐ, ${objLabel.toLowerCase()}`} style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", minWidth: 0 }} />
          </div>
          <div style={{ flex: 1 }} />
          <button onClick={exportCsv} style={{ ...menuBtn, color: "var(--tk-muted)", fontWeight: 500 }}>
            <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 12V3M6 8.5L10 12.5l4-4M4 16.5h12" /></svg>Xuất Excel
          </button>
        </div>

        {/* Bảng */}
        <div style={{ marginTop: 12, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 384px)", minHeight: 300 }}>
            <table style={{ width: "100%", minWidth: 1080, borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
              <thead><tr>
                <th style={th}>Số HĐ</th><th style={th}>Ngày HT</th><th style={th}>Số HĐ GTGT</th><th style={th}>{objLabel}</th><th style={th}>MST</th>
                <th style={{ ...th, textAlign: "right" }}>Tiền hàng</th><th style={{ ...th, textAlign: "right" }}>Thuế GTGT</th><th style={{ ...th, textAlign: "right" }}>Tổng</th>
                <th style={th}>Trạng thái</th><th style={{ ...th, width: 100 }} />
              </tr></thead>
              <tbody>
                {showState === "loading" && Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}><td colSpan={10} style={{ padding: "11px 12px", borderBottom: "1px solid var(--tk-border)" }}><div className="tk-skel" style={{ height: 12, borderRadius: 4 }} /></td></tr>
                ))}
                {showState === "error" && <tr><td colSpan={10} style={{ padding: 34, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Không tải được danh sách hóa đơn</div><button onClick={() => void listQuery.refetch()} style={{ marginTop: 12, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>Thử lại</button></td></tr>}
                {showState === "empty" && <tr><td colSpan={10} style={{ padding: 34, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>{q ? `Không tìm thấy "${q}"` : "Chưa có hóa đơn trong kỳ này"}</div><button onClick={() => nav(`/hoa-don/moi?direction=${direction}`)} style={{ marginTop: 12, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ {isSales ? "Lập hóa đơn bán" : "Nhập hóa đơn mua"}</button></td></tr>}
                {showState === "data" && rows.map((r) => {
                  const m = ST_MAP[r.status] ?? ST_MAP.draft;
                  return (
                    <tr key={r.id} onClick={() => nav(`/hoa-don/${r.id}`)} style={{ cursor: "pointer" }} className="tk-row">
                      <td style={tdBase}><span style={{ fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>{r.invoice_no ?? "(nháp)"}</span></td>
                      <td style={{ ...tdBase, color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px", whiteSpace: "nowrap" }}>{formatDateVN(r.posting_date)}</td>
                      <td style={{ ...tdBase, color: "var(--tk-muted)", fontSize: "12.5px", whiteSpace: "nowrap" }}>{[r.invoice_symbol, r.invoice_number].filter(Boolean).join(" · ") || "—"}</td>
                      <td style={{ ...tdBase, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 500, color: r.status === "cancelled" ? "var(--tk-faint)" : "var(--tk-text)", textDecoration: r.status === "cancelled" ? "line-through" : "none" }}>{r.party_name ?? "—"}</td>
                      <td style={{ ...tdBase, color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>{r.party_tax_code ?? "—"}</td>
                      <td style={{ ...tdBase, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{fmt(r.net_amount)}</td>
                      <td style={{ ...tdBase, textAlign: "right", fontVariantNumeric: "tabular-nums", color: "var(--tk-warning)" }}>{fmt(r.tax_amount)}</td>
                      <td style={{ ...tdBase, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>
                        {fmt(r.total_amount)}
                        {r.status === "posted" && r.paid_amount > 0 && (
                          <div style={{ fontSize: "10.5px", fontWeight: 500, color: r.paid_amount >= r.total_amount ? "var(--tk-success)" : "var(--tk-warning)" }}>
                            {r.paid_amount >= r.total_amount ? "Đã tất toán" : `còn ${fmt(r.total_amount - r.paid_amount)}`}
                          </div>
                        )}
                      </td>
                      <td style={tdBase}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, background: m.bg, color: m.cl, fontSize: "11.5px", fontWeight: 600, whiteSpace: "nowrap" }}><span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{m.l}</span></td>
                      <td style={{ padding: "4px 10px", borderBottom: "1px solid var(--tk-border)", textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                        {r.status === "draft" && <button disabled={busy} onClick={() => void post1(r.id)} title="Ghi sổ" style={{ height: 26, padding: "0 8px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-success)", fontSize: "11px", fontWeight: 600, cursor: "pointer" }}>Ghi sổ</button>}
                        {r.status === "posted" && r.total_amount > r.paid_amount && <button disabled={busy} onClick={() => setPayTarget(r)} title={isSales ? "Thu tiền" : "Trả tiền"} style={{ height: 26, padding: "0 8px", marginRight: 4, border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-primary)", fontSize: "11px", fontWeight: 600, cursor: "pointer" }}>{isSales ? "Thu" : "Trả"}</button>}
                        {r.status === "posted" && <button disabled={busy} onClick={() => setCancelTarget(r)} title="Hủy" style={{ height: 26, padding: "0 8px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-danger)", fontSize: "11px", fontWeight: 600, cursor: "pointer" }}>Hủy</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "9px 16px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "12.5px" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--tk-muted)" }}>
              <span>{rows.length} hóa đơn</span>
              {listQuery.data?.has_more && <button onClick={() => setLimit((l) => l + 50)} style={{ height: 24, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "11.5px", fontWeight: 500, cursor: "pointer" }}>Tải thêm</button>}
            </span>
            <span style={{ display: "flex", gap: 18, fontVariantNumeric: "tabular-nums" }}>
              <span style={{ color: "var(--tk-muted)" }}>Tiền hàng: <b style={{ fontWeight: 600 }}>{fmtAll(totNet)}</b></span>
              <span style={{ color: "var(--tk-muted)" }}>Thuế: <b style={{ fontWeight: 600, color: "var(--tk-warning)" }}>{fmtAll(totTax)}</b></span>
              <span style={{ color: "var(--tk-muted)" }}>Tổng: <b style={{ fontWeight: 600, color: "var(--tk-primary)" }}>{fmtAll(totAll)}</b></span>
            </span>
          </div>
        </div>
      </div>

      {cancelTarget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={() => setCancelTarget(null)}>
          <div style={{ width: 420, background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Hủy hóa đơn {cancelTarget.invoice_no}</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 4 }}>Hủy = sinh bút toán đảo (giữ vết). Nhập lý do:</div>
            <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} rows={2} placeholder="Lý do hủy (bắt buộc)" style={{ width: "100%", marginTop: 10, border: "1px solid var(--tk-border)", borderRadius: 8, padding: 9, fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", resize: "vertical" }} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
              <button onClick={() => setCancelTarget(null)} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
              <button disabled={busy || !cancelReason.trim()} onClick={() => void doCancel()} style={{ height: 34, padding: "0 16px", border: "none", borderRadius: 7, background: "var(--tk-danger)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy || !cancelReason.trim() ? 0.6 : 1 }}>Xác nhận hủy</button>
            </div>
          </div>
        </div>
      )}

      {payTarget && (
        <PaymentModal invoice={payTarget} isSales={isSales} cashAccounts={cashAccounts} onClose={() => setPayTarget(null)} onDone={() => { setPayTarget(null); void qc.invalidateQueries({ queryKey: listKey }); }} />
      )}
    </div>
  );
}

/** Modal thu/chi tiền theo hóa đơn. */
function PaymentModal({ invoice, isSales, cashAccounts, onClose, onDone }: {
  invoice: InvoiceRow; isSales: boolean;
  cashAccounts: Array<{ id: string; account_number: string | null; account_name: string }>;
  onClose: () => void; onDone: () => void;
}) {
  const remaining = invoice.total_amount - invoice.paid_amount;
  const [amount, setAmount] = useState(String(remaining));
  const [date, setDate] = useState(todayIso());
  const [cash, setCash] = useState(cashAccounts[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const toInt = (s: string) => Math.round(Number(String(s).replace(/[^\d]/g, "")) || 0);

  async function submit() {
    if (toInt(amount) <= 0) return toast.error("Số tiền > 0.");
    if (toInt(amount) > remaining) return toast.error(`Vượt số còn lại (${fmtAll(remaining)}).`);
    if (!cash) return toast.error("Chưa chọn tài khoản tiền.");
    setBusy(true);
    try {
      await api.post(`/invoices/${invoice.id}/pay`, { payment_date: date, amount: toInt(amount), cash_account_id: cash });
      toast.success(isSales ? "Đã thu tiền (Nợ tiền / Có 131)." : "Đã chi trả (Nợ 331 / Có tiền).");
      onDone();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không hạch toán được.")); } finally { setBusy(false); }
  }
  const label: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
  const input: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={onClose}>
      <div style={{ width: "min(440px, 94vw)", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{isSales ? "Thu tiền" : "Chi trả"} hóa đơn {invoice.invoice_no}</div>
        <div style={{ fontSize: "12px", color: "var(--tk-muted)", marginTop: 4, marginBottom: 12 }}>Tổng {fmtAll(invoice.total_amount)} · đã {isSales ? "thu" : "trả"} {fmtAll(invoice.paid_amount)} · còn <b style={{ color: "var(--tk-warning)" }}>{fmtAll(remaining)}</b></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div><label style={label}>Số tiền *</label><input value={amount} onChange={(e) => setAmount(e.target.value)} style={{ ...input, textAlign: "right", fontVariantNumeric: "tabular-nums" }} /></div>
          <div><label style={label}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={input} /></div>
          <div style={{ gridColumn: "span 2" }}><label style={label}>Tài khoản tiền (111/112) *</label><select value={cash} onChange={(e) => setCash(e.target.value)} style={input}><option value="">— Chọn —</option>{cashAccounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
        </div>
        <div style={{ marginTop: 8, fontSize: "11px", color: "var(--tk-faint)" }}>{isSales ? "Nợ tiền / Có 131 (giảm phải thu)." : "Nợ 331 / Có tiền (giảm phải trả)."}</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
          <button disabled={busy} onClick={() => void submit()} style={{ height: 34, padding: "0 16px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>{isSales ? "Thu tiền" : "Chi trả"}</button>
        </div>
      </div>
    </div>
  );
}
