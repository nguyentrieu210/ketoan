import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, todayIso, voucherErrorMessage, deburr } from "@/shared/format";

/* ============================================================================
 * Chứng từ (Tiền mặt) — port 1:1 từ vn_accounting cash/CashListTab.vue (design Toka,
 * inline-style + --tk-*, base 13.5px). Wiring REST KeToan:
 *   GET /vouchers?voucher_type&status&from&to&q&limit → {items,total,has_more}
 *   POST /vouchers/:id/post · /cancel {cancel_reason}
 * ========================================================================== */

type VItem = {
  id: string; voucher_type: string; voucher_no: string | null; posting_date: string;
  status: string; party_type: string | null; party_id: string | null;
  total_debit: number; total_credit: number; remarks: string | null; is_locked: number;
};
type ListResp = { items: VItem[]; total: number; has_more: boolean };

const ST_MAP: Record<string, { l: string; cl: string; bg: string }> = {
  draft: { l: "Nháp", cl: "var(--tk-muted)", bg: "var(--tk-gray-soft)" },
  pending_approval: { l: "Chờ duyệt", cl: "var(--tk-warning)", bg: "var(--tk-warning-soft)" },
  approved: { l: "Đã duyệt", cl: "var(--tk-primary)", bg: "var(--tk-primary-soft)" },
  posted: { l: "Đã ghi sổ", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  cancelled: { l: "Đã hủy", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
};
const TYPE_LABEL: Record<string, string> = { RV: "Phiếu thu", PV: "Phiếu chi", JV: "Chứng từ NVK", SI: "Hóa đơn bán", PI: "Hóa đơn mua", PA: "Kết chuyển", REV: "Bút toán đảo" };
const KY_OPTS = [
  { k: "thisMonth", label: "Tháng này" }, { k: "lastMonth", label: "Tháng trước" },
  { k: "thisQuarter", label: "Quý này" }, { k: "thisYear", label: "Năm nay" }, { k: "all", label: "Tất cả" },
];
function rangeOf(k: string): { from?: string; to?: string } {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const iso = (yy: number, mm: number, dd: number) => `${yy}-${String(mm + 1).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  if (k === "thisMonth") return { from: iso(y, m, 1), to: iso(y, m + 1, 0) };
  if (k === "lastMonth") { const pm = m === 0 ? 11 : m - 1, py = m === 0 ? y - 1 : y; return { from: iso(py, pm, 1), to: iso(py, pm + 1, 0) }; }
  if (k === "thisQuarter") { const q = Math.floor(m / 3); return { from: iso(y, q * 3, 1), to: iso(y, q * 3 + 3, 0) }; }
  if (k === "thisYear") return { from: `${y}-01-01`, to: `${y}-12-31` };
  return {};
}
function fmt(n: number): string { const v = Math.round(Number(n) || 0); return v === 0 ? "" : v.toLocaleString("vi-VN"); }
function fmtAll(n: number): string { return (Math.round(Number(n) || 0)).toLocaleString("vi-VN"); }
/** Thu = tiền vào (RV/SI); Chi = tiền ra (PV/PI/JV/PA). */
function thuChi(v: VItem): { thu: number; chi: number } {
  const t = Math.max(v.total_debit, v.total_credit);
  if (v.voucher_type === "RV" || v.voucher_type === "SI") return { thu: t, chi: 0 };
  return { thu: 0, chi: t };
}

export default function VouchersPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);

  const [ky, setKy] = useState("thisMonth");
  const [status, setStatus] = useState<string>("all");
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState<string | null>(null);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [limit, setLimit] = useState(50);
  const [busy, setBusy] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<VItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cashCount, setCashCount] = useState(false);

  const range = rangeOf(ky);
  const listQuery = useQuery({
    queryKey: ["vouchers", currentId, ky, status, limit],
    enabled: !!currentId,
    queryFn: () => api.get<ListResp>("/vouchers", {
      ...(status !== "all" ? { status } : {}), from: range.from, to: range.to, limit, offset: 0,
    }),
  });
  const partiesQuery = useQuery({
    queryKey: ["parties-map", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Array<{ id: string; name: string }> }>("/parties", { limit: 500 }),
  });
  const partyMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of partiesQuery.data?.items ?? []) m.set(p.id, p.name);
    return m;
  }, [partiesQuery.data]);

  const balQuery = useQuery({
    queryKey: ["cash-balance", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ rows: Array<{ account_number: string | null; closing_debit: number }> }>("/trial-balance", { as_of: todayIso(), include_zero: "true" }),
  });
  const tonQuy = useMemo(() => (balQuery.data?.rows ?? []).filter((r) => (r.account_number ?? "").startsWith("111")).reduce((a, r) => a + r.closing_debit, 0), [balQuery.data]);

  const all = listQuery.data?.items ?? [];
  const rows = useMemo(() => {
    const nq = deburr(q.trim()).toLowerCase();
    return all
      .map((v) => {
        const { thu, chi } = thuChi(v);
        return { v, thu, chi, dt: v.party_id ? partyMap.get(v.party_id) ?? "—" : "—", locked: !!v.is_locked };
      })
      .filter((r) => !nq || deburr(`${r.v.voucher_no ?? ""} ${r.dt} ${r.v.remarks ?? ""}`).toLowerCase().includes(nq));
  }, [all, q, partyMap]);

  const totThu = rows.reduce((a, r) => a + r.thu, 0);
  const totChi = rows.reduce((a, r) => a + r.chi, 0);
  const selIds = Object.keys(sel).filter((k) => sel[k]);
  const selRows = rows.filter((r) => sel[r.v.id]);
  const selDraft = selRows.filter((r) => r.v.status === "draft");
  const selPosted = selRows.filter((r) => r.v.status === "posted");

  async function post1(id: string) {
    setBusy(true);
    try { await api.post(`/vouchers/${id}/post`, {}); toast.success("Đã ghi sổ."); void qc.invalidateQueries({ queryKey: ["vouchers", currentId] }); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không ghi sổ được.")); } finally { setBusy(false); }
  }
  async function bulkPost() {
    if (!selDraft.length) return;
    setBusy(true); let ok = 0;
    for (const r of selDraft) { try { await api.post(`/vouchers/${r.v.id}/post`, {}); ok++; } catch { /* skip */ } }
    setBusy(false); setSel({});
    toast[ok === selDraft.length ? "success" : "warning"](`Đã ghi sổ ${ok}/${selDraft.length} chứng từ.`);
    void qc.invalidateQueries({ queryKey: ["vouchers", currentId] });
  }
  async function doCancel() {
    if (!cancelTarget || !cancelReason.trim()) return;
    setBusy(true);
    try {
      await api.post(`/vouchers/${cancelTarget.id}/cancel`, { cancel_reason: cancelReason.trim() });
      toast.success("Đã hủy (bút toán đảo)."); setCancelTarget(null); setCancelReason("");
      void qc.invalidateQueries({ queryKey: ["vouchers", currentId] });
    } catch (e) { toast.error(voucherErrorMessage(e, "Không hủy được.")); } finally { setBusy(false); }
  }
  function exportCsv() {
    const head = ["Số CT", "Ngày", "Đối tượng", "Diễn giải", "Loại", "Thu", "Chi", "Trạng thái"];
    const lines = rows.map((r) => [r.v.voucher_no ?? "", formatDateVN(r.v.posting_date), r.dt, r.v.remarks ?? "", TYPE_LABEL[r.v.voucher_type] ?? r.v.voucher_type, r.thu || "", r.chi || "", (ST_MAP[r.v.status]?.l ?? r.v.status)].map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","));
    const blob = new Blob(["﻿" + [head.join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `chung-tu-${todayIso()}.csv`; a.click();
  }

  const metrics = [
    { label: "Tổng thu kỳ này", value: fmtAll(totThu), sub: `${rows.filter((r) => r.thu > 0).length} phiếu thu`, cl: "var(--tk-success)" },
    { label: "Tổng chi kỳ này", value: fmtAll(totChi), sub: `${rows.filter((r) => r.chi > 0).length} phiếu chi`, cl: "var(--tk-text)" },
    { label: "Tồn quỹ hiện tại", value: balQuery.isLoading ? "…" : fmtAll(tonQuy), sub: "số dư TK 111 đến hôm nay", cl: "var(--tk-primary)" },
  ];

  const th: React.CSSProperties = { position: "sticky", top: 0, background: "var(--tk-surface2)", padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const menuBtn: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 11px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit" };
  const caret = <svg viewBox="0 0 20 20" width={12} height={12} fill="none" stroke="var(--tk-faint)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 8l4 4 4-4" /></svg>;
  const showState: "loading" | "error" | "empty" | "data" = listQuery.isLoading ? "loading" : listQuery.isError ? "error" : rows.length === 0 ? "empty" : "data";

  return (
    <div style={{ flex: 1, overflow: "auto" }} onClick={() => setMenu(null)}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1440, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        {/* 3 thẻ chỉ số */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 14 }}>
          {metrics.map((m) => (
            <div key={m.label} style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "13px 16px", boxShadow: "var(--tk-shadow)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--tk-muted)" }}>{m.label}</span>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 6 }}>
                <span style={{ fontSize: 21, fontWeight: 600, fontVariantNumeric: "tabular-nums", letterSpacing: "-.01em", color: m.cl }}>{m.value}</span>
                <span style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>{m.sub}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Toolbar */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, flexWrap: "wrap", position: "relative", zIndex: 30 }} onClick={(e) => e.stopPropagation()}>
          {/* Split Thu tiền */}
          <div style={{ position: "relative", display: "flex" }}>
            <button onClick={() => nav("/chung-tu/moi?mode=pt")} style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", border: "none", borderRadius: "7px 0 0 7px", background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>Thu tiền
            </button>
            <button onClick={() => setMenu(menu === "thu" ? null : "thu")} style={{ display: "grid", placeItems: "center", width: 24, height: 32, border: "none", borderLeft: "1px solid rgba(255,255,255,.28)", borderRadius: "0 7px 7px 0", background: "var(--tk-primary)", color: "#fff", cursor: "pointer" }}>{caret}</button>
          </div>
          {/* Split Chi tiền */}
          <div style={{ position: "relative", display: "flex" }}>
            <button onClick={() => nav("/chung-tu/moi?mode=pc")} style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", border: "1px solid var(--tk-primary)", borderRight: "none", borderRadius: "7px 0 0 7px", background: "var(--tk-primary-soft)", color: "var(--tk-primary)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>Chi tiền
            </button>
            <button onClick={() => nav("/chung-tu/moi?mode=pc")} style={{ display: "grid", placeItems: "center", width: 24, height: 32, border: "1px solid var(--tk-primary)", borderRadius: "0 7px 7px 0", background: "var(--tk-primary-soft)", color: "var(--tk-primary)", cursor: "pointer" }}>{caret}</button>
          </div>
          {/* NVK */}
          <button onClick={() => nav("/chung-tu/moi")} style={menuBtn}>+ Chứng từ NVK</button>
          <button onClick={() => setCashCount(true)} style={menuBtn}>☑ Kiểm kê quỹ</button>
          <div style={{ width: 1, height: 20, background: "var(--tk-border)", margin: "0 2px" }} />
          {/* Kỳ */}
          <div style={{ position: "relative" }}>
            <button onClick={() => setMenu(menu === "ky" ? null : "ky")} style={menuBtn}><span style={{ color: "var(--tk-faint)" }}>Kỳ:</span> {KY_OPTS.find((o) => o.k === ky)?.label} {caret}</button>
            {menu === "ky" && (
              <div style={{ position: "absolute", top: 36, left: 0, width: 180, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow-lg)", padding: 5, zIndex: 80 }}>
                {KY_OPTS.map((o) => <button key={o.k} onClick={() => { setKy(o.k); setMenu(null); }} style={{ display: "block", width: "100%", padding: "7px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)", textAlign: "left", fontWeight: ky === o.k ? 600 : 400, fontFamily: "inherit" }}>{o.label}</button>)}
              </div>
            )}
          </div>
          {/* Trạng thái */}
          <div style={{ position: "relative" }}>
            <button onClick={() => setMenu(menu === "st" ? null : "st")} style={menuBtn}><span style={{ color: "var(--tk-faint)" }}>Trạng thái:</span> {status === "all" ? "Tất cả" : ST_MAP[status]?.l} {caret}</button>
            {menu === "st" && (
              <div style={{ position: "absolute", top: 36, left: 0, width: 190, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow-lg)", padding: 5, zIndex: 80 }}>
                {[{ k: "all", label: "Tất cả", dot: "var(--tk-border2)" }, ...Object.keys(ST_MAP).map((k) => ({ k, label: ST_MAP[k].l, dot: ST_MAP[k].cl }))].map((o) => (
                  <button key={o.k} onClick={() => { setStatus(o.k); setMenu(null); }} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "7px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)", textAlign: "left", fontWeight: status === o.k ? 600 : 400, fontFamily: "inherit" }}>
                    <span style={{ width: 7, height: 7, borderRadius: 99, background: o.dot, flex: "none" }} />{o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Search */}
          <div style={{ display: "flex", alignItems: "center", gap: 7, height: 32, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", width: 250 }}>
            <svg viewBox="0 0 20 20" width={13} height={13} style={{ flex: "none", color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm số CT, đối tượng, diễn giải" style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", minWidth: 0 }} />
          </div>
          <div style={{ flex: 1 }} />
          <button onClick={exportCsv} style={{ ...menuBtn, color: "var(--tk-muted)", fontWeight: 500 }}>
            <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 12V3M6 8.5L10 12.5l4-4M4 16.5h12" /></svg>Xuất Excel
          </button>
        </div>

        {/* Bulk bar */}
        {selIds.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
            <span style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>{selIds.length} chứng từ được chọn</span>
            <button disabled={!selDraft.length || busy} onClick={() => void bulkPost()} style={{ height: 28, padding: "0 12px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-success)", fontSize: "11.5px", fontWeight: 600, cursor: "pointer", opacity: !selDraft.length || busy ? 0.5 : 1 }}>Ghi sổ hàng loạt</button>
            <button disabled={!selPosted.length || busy} onClick={() => { if (selPosted[0]) setCancelTarget(selPosted[0].v); }} title="Hủy từng chứng từ (cần lý do)" style={{ height: 28, padding: "0 12px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-danger)", fontSize: "11.5px", fontWeight: 600, cursor: "pointer", opacity: !selPosted.length || busy ? 0.5 : 1 }}>Hủy…</button>
          </div>
        )}

        {/* Bảng */}
        <div style={{ marginTop: 12, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 384px)", minHeight: 300 }}>
            <table style={{ width: "100%", minWidth: 1050, borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
              <thead><tr>
                <th style={{ ...th, width: 38 }}><input type="checkbox" checked={rows.length > 0 && rows.every((r) => sel[r.v.id])} onChange={(e) => { const s: Record<string, boolean> = {}; if (e.target.checked) rows.forEach((r) => (s[r.v.id] = true)); setSel(s); }} style={{ accentColor: "var(--tk-primary)", width: 14, height: 14, cursor: "pointer" }} /></th>
                <th style={th}>Số chứng từ</th><th style={th}>Ngày HT</th><th style={th}>Đối tượng</th><th style={th}>Diễn giải</th><th style={th}>Loại</th>
                <th style={{ ...th, textAlign: "right" }}>Thu</th><th style={{ ...th, textAlign: "right" }}>Chi</th><th style={th}>Trạng thái</th><th style={{ ...th, width: 100 }} />
              </tr></thead>
              <tbody>
                {showState === "loading" && Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}><td colSpan={10} style={{ padding: "11px 12px", borderBottom: "1px solid var(--tk-border)" }}><div className="tk-skel" style={{ height: 12, borderRadius: 4 }} /></td></tr>
                ))}
                {showState === "error" && <tr><td colSpan={10} style={{ padding: 34, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Không tải được danh sách chứng từ</div><button onClick={() => void listQuery.refetch()} style={{ marginTop: 12, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>Thử lại</button></td></tr>}
                {showState === "empty" && <tr><td colSpan={10} style={{ padding: 34, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>{q ? `Không tìm thấy "${q}"` : "Chưa có chứng từ trong kỳ này"}</div><div style={{ fontSize: 12, color: "var(--tk-faint)", marginTop: 3 }}>Lập phiếu thu / chi — chứng từ sẽ hiển thị tại đây.</div><button onClick={() => nav("/chung-tu/moi?mode=pt")} style={{ marginTop: 12, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ Thu tiền</button></td></tr>}
                {showState === "data" && rows.map((r) => {
                  const m = ST_MAP[r.v.status] ?? ST_MAP.draft;
                  return (
                    <tr key={r.v.id} onClick={() => nav(`/chung-tu/${r.v.id}`)} style={{ cursor: "pointer", background: sel[r.v.id] ? "var(--tk-primary-soft)" : "var(--tk-surface)" }} className="tk-row">
                      <td style={{ padding: "0 0 0 12px", borderBottom: "1px solid var(--tk-border)" }} onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!sel[r.v.id]} disabled={r.locked} onChange={() => setSel((s) => ({ ...s, [r.v.id]: !s[r.v.id] }))} style={{ accentColor: "var(--tk-primary)", width: 14, height: 14, cursor: "pointer" }} /></td>
                      <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)" }}><span style={{ display: "flex", alignItems: "center", gap: 5 }}>{r.locked && <svg viewBox="0 0 20 20" width={12} height={12} style={{ flex: "none", color: "var(--tk-locked)" }} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 9V6.5a3.5 3.5 0 017 0V9M5 9h10v7.5H5z" /></svg>}<span style={{ fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>{r.v.voucher_no ?? "(nháp)"}</span></span></td>
                      <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px", whiteSpace: "nowrap" }}>{formatDateVN(r.v.posting_date)}</td>
                      <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", maxWidth: 230, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 500, color: r.v.status === "cancelled" ? "var(--tk-faint)" : "var(--tk-text)", textDecoration: r.v.status === "cancelled" ? "line-through" : "none" }}>{r.dt}</td>
                      <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--tk-muted)" }}>{r.v.remarks}</td>
                      <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", color: "var(--tk-muted)", fontSize: "12.5px", whiteSpace: "nowrap" }}>{TYPE_LABEL[r.v.voucher_type] ?? r.v.voucher_type}</td>
                      <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 500, color: "var(--tk-success)" }}>{fmt(r.thu)}</td>
                      <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{fmt(r.chi)}</td>
                      <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)" }}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, background: m.bg, color: m.cl, fontSize: "11.5px", fontWeight: 600, whiteSpace: "nowrap" }}><span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{m.l}</span></td>
                      <td style={{ padding: "4px 10px", borderBottom: "1px solid var(--tk-border)", textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                        {r.v.status === "draft" && !r.locked && <button disabled={busy} onClick={() => void post1(r.v.id)} title="Ghi sổ" style={{ height: 26, padding: "0 8px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-success)", fontSize: "11px", fontWeight: 600, cursor: "pointer" }}>Ghi sổ</button>}
                        {r.v.status === "posted" && !r.locked && <button disabled={busy} onClick={() => setCancelTarget(r.v)} title="Hủy" style={{ height: 26, padding: "0 8px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-danger)", fontSize: "11px", fontWeight: 600, cursor: "pointer" }}>Hủy</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "9px 16px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "12.5px" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--tk-muted)" }}>
              <span>{rows.length} chứng từ</span>
              {listQuery.data?.has_more && <button onClick={() => setLimit((l) => l + 50)} style={{ height: 24, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "11.5px", fontWeight: 500, cursor: "pointer" }}>Tải thêm</button>}
            </span>
            <span style={{ display: "flex", gap: 18, fontVariantNumeric: "tabular-nums" }}>
              <span style={{ color: "var(--tk-muted)" }}>Tổng thu: <b style={{ fontWeight: 600, color: "var(--tk-success)" }}>{fmtAll(totThu)}</b></span>
              <span style={{ color: "var(--tk-muted)" }}>Tổng chi: <b style={{ fontWeight: 600, color: "var(--tk-text)" }}>{fmtAll(totChi)}</b></span>
              <span style={{ color: "var(--tk-muted)" }}>Chênh lệch: <b style={{ fontWeight: 600, color: "var(--tk-primary)" }}>{fmtAll(totThu - totChi)}</b></span>
            </span>
          </div>
        </div>
      </div>

      {/* Dialog hủy */}
      {cancelTarget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={() => setCancelTarget(null)}>
          <div style={{ width: 420, background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Hủy chứng từ {cancelTarget.voucher_no}</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 4 }}>Hủy = sinh bút toán đảo (giữ vết). Nhập lý do:</div>
            <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} rows={2} placeholder="Lý do hủy (bắt buộc)" style={{ width: "100%", marginTop: 10, border: "1px solid var(--tk-border)", borderRadius: 8, padding: 9, fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", resize: "vertical" }} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
              <button onClick={() => setCancelTarget(null)} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
              <button disabled={busy || !cancelReason.trim()} onClick={() => void doCancel()} style={{ height: 34, padding: "0 16px", border: "none", borderRadius: 7, background: "var(--tk-danger)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy || !cancelReason.trim() ? 0.6 : 1 }}>Xác nhận hủy</button>
            </div>
          </div>
        </div>
      )}

      {cashCount && <CashCountDialog onClose={() => setCashCount(false)} onDone={() => { setCashCount(false); void qc.invalidateQueries({ queryKey: ["vouchers", currentId] }); void balQuery.refetch(); }} />}
    </div>
  );
}

/** Kiểm kê quỹ (doc 52 §3) — đếm tiền mặt vs sổ TK 111 → điều chỉnh thừa/thiếu (3381/1381). */
function CashCountDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [accId, setAccId] = useState("");
  const [counted, setCounted] = useState("");
  const [date, setDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const accountsQuery = useQuery({
    queryKey: ["cash-accounts", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Array<{ id: string; account_number: string | null; account_name: string; is_group: number; deleted_at: string | null }> }>("/accounts", { q: "111", limit: 200 }),
  });
  const cashAccounts = (accountsQuery.data?.items ?? []).filter((a) => Number(a.is_group) === 0 && !a.deleted_at && String(a.account_number ?? "").startsWith("11"));
  const balQuery = useQuery({
    queryKey: ["cash-balance", accId, date], enabled: !!accId, retry: false,
    queryFn: () => api.get<{ book_balance: number }>("/cash/balance", { account_id: accId, to: date }),
  });
  const book = balQuery.data?.book_balance ?? 0;
  const countedNum = Math.round(Number(String(counted).replace(/[^\d]/g, "")) || 0);
  const diff = accId && counted !== "" ? countedNum - book : null;

  async function submit() {
    if (!accId) return toast.error("Chọn tài khoản quỹ.");
    if (counted === "") return toast.error("Nhập số tiền thực đếm.");
    setBusy(true);
    try {
      const res = await api.post<{ adjusted: boolean; diff: number }>("/cash/count", { cash_account_id: accId, counted_amount: countedNum, posting_date: date });
      toast.success(res.adjusted ? `Đã ghi điều chỉnh kiểm kê (${res.diff > 0 ? "thừa +" : "thiếu "}${fmtAll(res.diff)}).` : "Quỹ khớp sổ, không cần điều chỉnh.");
      onDone();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không kiểm kê được.")); } finally { setBusy(false); }
  }

  const lb: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", display: "block", marginBottom: 4 };
  const inp: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={onClose}>
      <div style={{ width: "min(460px, 94vw)", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Kiểm kê quỹ tiền mặt</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={{ gridColumn: "span 2" }}><label style={lb}>Tài khoản quỹ *</label><select value={accId} onChange={(e) => setAccId(e.target.value)} style={inp}><option value="">— Chọn TK 111 —</option>{cashAccounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
          <div><label style={lb}>Ngày kiểm kê</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inp} /></div>
          <div><label style={lb}>Tiền thực đếm *</label><input value={counted} onChange={(e) => setCounted(e.target.value)} placeholder="0" style={{ ...inp, textAlign: "right" }} /></div>
        </div>
        {accId && (
          <div style={{ marginTop: 12, fontSize: "12.5px", color: "var(--tk-muted)" }}>
            Tồn theo sổ: <b style={{ fontVariantNumeric: "tabular-nums" }}>{fmtAll(book)}</b>
            {diff != null && <> · Lệch: <b style={{ color: diff === 0 ? "var(--tk-faint)" : diff > 0 ? "var(--tk-success)" : "var(--tk-danger)", fontVariantNumeric: "tabular-nums" }}>{diff > 0 ? "+" : ""}{fmtAll(diff)}</b> {diff !== 0 && <span style={{ color: "var(--tk-faint)" }}>({diff > 0 ? "thừa: Nợ 111/Có 3381" : "thiếu: Nợ 1381/Có 111"})</span>}</>}
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} style={{ height: 36, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", cursor: "pointer" }}>Đóng</button>
          <button disabled={busy} onClick={() => void submit()} style={{ height: 36, padding: "0 18px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Ghi điều chỉnh</button>
        </div>
      </div>
    </div>
  );
}
