import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, deburr } from "@/shared/format";

/* ============================================================================
 * Quản lý hóa đơn — sổ đăng ký HĐ bán + mua (mọi chiều), trạng thái thanh toán.
 * Dùng chung GET /invoices (không lọc direction = tất cả).
 * ========================================================================== */

type Inv = { id: string; direction: string; invoice_no: string | null; posting_date: string; party_name: string | null; invoice_symbol: string | null; invoice_number: string | null; net_amount: number; tax_amount: number; total_amount: number; paid_amount: number; status: string };

const fmt = (n: number): string => { const v = Math.round(Number(n) || 0); return v === 0 ? "" : v.toLocaleString("vi-VN"); };
const fmtAll = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const ST: Record<string, { l: string; cl: string; bg: string }> = {
  draft: { l: "Nháp", cl: "var(--tk-muted)", bg: "var(--tk-gray-soft)" },
  posted: { l: "Đã ghi sổ", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  cancelled: { l: "Đã hủy", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
};

export default function QuanLyHoaDonPage() {
  const nav = useNavigate();
  const currentId = useCompanyStore((s) => s.currentId);
  const [dir, setDir] = useState<string>("all");
  const [q, setQ] = useState("");

  const listQuery = useQuery({
    queryKey: ["invoices-all", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: Inv[] }>("/invoices", { limit: 200, offset: 0 }),
  });
  const all = listQuery.data?.items ?? [];
  const rows = useMemo(() => {
    const nq = deburr(q.trim()).toLowerCase();
    return all.filter((r) => (dir === "all" || r.direction === dir) && (!nq || deburr(`${r.invoice_no ?? ""} ${r.invoice_number ?? ""} ${r.party_name ?? ""}`).toLowerCase().includes(nq)));
  }, [all, dir, q]);

  const sales = all.filter((r) => r.direction === "sales" && r.status === "posted");
  const purch = all.filter((r) => r.direction === "purchase" && r.status === "posted");
  const arRemain = sales.reduce((a, r) => a + (r.total_amount - r.paid_amount), 0);
  const apRemain = purch.reduce((a, r) => a + (r.total_amount - r.paid_amount), 0);
  const metrics = [
    { label: "Hóa đơn bán ra", value: sales.length, sub: `DT ${fmtAll(sales.reduce((a, r) => a + r.net_amount, 0))}`, cl: "var(--tk-text)" },
    { label: "Hóa đơn mua vào", value: purch.length, sub: `CP ${fmtAll(purch.reduce((a, r) => a + r.net_amount, 0))}`, cl: "var(--tk-text)" },
    { label: "Còn phải thu", value: null, valueStr: fmtAll(arRemain), sub: "khách chưa trả", cl: "var(--tk-primary)" },
    { label: "Còn phải trả", value: null, valueStr: fmtAll(apRemain), sub: "chưa trả NCC", cl: "var(--tk-danger)" },
  ];

  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const seg = (active: boolean): React.CSSProperties => ({ height: 30, padding: "0 12px", border: "1px solid var(--tk-border)", background: active ? "var(--tk-primary)" : "var(--tk-surface)", color: active ? "#fff" : "var(--tk-text)", fontSize: "12px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" });

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1320, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Quản lý hóa đơn</h2>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 14, marginTop: 14 }}>
          {metrics.map((m) => (
            <div key={m.label} style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "13px 16px", boxShadow: "var(--tk-shadow)" }}>
              <span style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--tk-muted)" }}>{m.label}</span>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 6 }}>
                <span style={{ fontSize: 21, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: m.cl }}>{m.value !== null ? m.value : m.valueStr}</span>
                <span style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>{m.sub}</span>
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
          <div style={{ display: "flex" }}>
            {[{ k: "all", l: "Tất cả" }, { k: "sales", l: "Bán ra" }, { k: "purchase", l: "Mua vào" }].map((t, i, arr) => (
              <button key={t.k} onClick={() => setDir(t.k)} style={{ ...seg(dir === t.k), borderRadius: i === 0 ? "7px 0 0 7px" : i === arr.length - 1 ? "0 7px 7px 0" : 0, borderLeft: i === 0 ? undefined : "none" }}>{t.l}</button>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 7, height: 30, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", width: 260 }}>
            <svg viewBox="0 0 20 20" width={13} height={13} style={{ flex: "none", color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm số HĐ, đối tượng" style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", minWidth: 0 }} />
          </div>
        </div>

        <div style={{ marginTop: 12, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 380px)", minHeight: 240 }}>
            <table style={{ width: "100%", minWidth: 1000, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={th}>Số HĐ</th><th style={th}>Chiều</th><th style={th}>Ngày</th><th style={th}>Đối tượng</th>
                <th style={{ ...th, textAlign: "right" }}>Tổng</th><th style={{ ...th, textAlign: "right" }}>Đã TT</th><th style={{ ...th, textAlign: "right" }}>Còn lại</th><th style={th}>Trạng thái</th>
              </tr></thead>
              <tbody>
                {listQuery.isLoading && <tr><td colSpan={8} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {rows.length === 0 && !listQuery.isLoading && <tr><td colSpan={8} style={{ padding: 30, textAlign: "center", color: "var(--tk-faint)" }}>Không có hóa đơn.</td></tr>}
                {rows.map((r) => {
                  const m = ST[r.status] ?? ST.draft;
                  const remain = r.total_amount - r.paid_amount;
                  return (
                    <tr key={r.id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => nav(`/hoa-don/${r.id}`)}>
                      <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums" }}>{r.invoice_no ?? "(nháp)"}</td>
                      <td style={td}><span style={{ fontSize: "11.5px", fontWeight: 600, color: r.direction === "sales" ? "var(--tk-success)" : "var(--tk-warning)" }}>{r.direction === "sales" ? "Bán ra" : "Mua vào"}</span></td>
                      <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(r.posting_date)}</td>
                      <td style={{ ...td, fontWeight: 500, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textDecoration: r.status === "cancelled" ? "line-through" : "none", color: r.status === "cancelled" ? "var(--tk-faint)" : "var(--tk-text)" }}>{r.party_name ?? "—"}</td>
                      <td style={{ ...tdNum, fontWeight: 600 }}>{fmt(r.total_amount)}</td>
                      <td style={tdNum}>{r.status === "posted" ? fmt(r.paid_amount) : ""}</td>
                      <td style={{ ...tdNum, fontWeight: 600, color: r.status === "posted" && remain > 0 ? "var(--tk-warning)" : "var(--tk-muted)" }}>{r.status === "posted" ? (remain > 0 ? fmt(remain) : "✓") : ""}</td>
                      <td style={td}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, background: m.bg, color: m.cl, fontSize: "11.5px", fontWeight: 600 }}><span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{m.l}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ padding: "8px 14px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "11.5px", color: "var(--tk-faint)" }}>{rows.length} hóa đơn · bấm để mở chi tiết / thu-chi.</div>
        </div>
      </div>
    </div>
  );
}
