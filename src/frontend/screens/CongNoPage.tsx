import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN } from "@/shared/format";

/* ============================================================================
 * Công nợ AR/AP — bảng tổng hợp + tuổi nợ + sổ chi tiết theo đối tượng.
 * Design Toka (inline + --tk-*). Wiring:
 *   GET /debt/summary|aging|ledger?type=receivable|payable
 * ========================================================================== */

type DebtType = "receivable" | "payable";
type SummaryRow = { party_id: string; party_code: string | null; party_name: string; opening: number; debit: number; credit: number; closing: number };
type SummaryResp = { items: SummaryRow[]; totals: { opening: number; debit: number; credit: number; closing: number } };
type AgingRow = { party_id: string; party_code: string | null; party_name: string; total: number; b0_30: number; b31_60: number; b61_90: number; b90p: number };
type AgingResp = { items: AgingRow[]; totals: { total: number; b0_30: number; b31_60: number; b61_90: number; b90p: number } };
type LedgerRow = { posting_date: string; voucher_no: string; voucher_type: string; account_number: string | null; description: string | null; debit: number; credit: number; balance: number };
type LedgerResp = { party: { code: string; name: string; tax_code: string | null }; opening: number; rows: LedgerRow[]; debit_total: number; credit_total: number; closing: number };

const fmt = (n: number): string => { const v = Math.round(Number(n) || 0); return v === 0 ? "" : v.toLocaleString("vi-VN"); };
const fmtAll = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
function monthRange(): { from: string; to: string } {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const pad = (n: number) => String(n).padStart(2, "0");
  const end = new Date(y, m + 1, 0); // ngày cuối tháng hiện tại
  return { from: `${y}-01-01`, to: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}` };
}

export default function CongNoPage() {
  const currentId = useCompanyStore((s) => s.currentId);
  const init = monthRange();
  const [type, setType] = useState<DebtType>("receivable");
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [tab, setTab] = useState<"summary" | "aging">("summary");
  const [ledgerParty, setLedgerParty] = useState<{ id: string; name: string } | null>(null);

  const isAR = type === "receivable";
  const objLabel = isAR ? "khách hàng" : "nhà cung cấp";

  const summaryQuery = useQuery({
    queryKey: ["debt-summary", currentId, type, from, to], enabled: !!currentId && tab === "summary",
    queryFn: () => api.get<SummaryResp>("/debt/summary", { type, from, to }),
  });
  const agingQuery = useQuery({
    queryKey: ["debt-aging", currentId, type, to], enabled: !!currentId && tab === "aging",
    queryFn: () => api.get<AgingResp>("/debt/aging", { type, as_of: to }),
  });
  const ledgerQuery = useQuery({
    queryKey: ["debt-ledger", currentId, type, ledgerParty?.id, from, to], enabled: !!currentId && !!ledgerParty,
    queryFn: () => api.get<LedgerResp>("/debt/ledger", { type, party_id: ledgerParty!.id, from, to }),
  });

  const input: React.CSSProperties = { height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const seg = (active: boolean): React.CSSProperties => ({ height: 32, padding: "0 14px", border: "1px solid var(--tk-border)", background: active ? "var(--tk-primary)" : "var(--tk-surface)", color: active ? "#fff" : "var(--tk-text)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" });

  const summary = summaryQuery.data;
  const aging = agingQuery.data;

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1280, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Công nợ</h2>
          <div style={{ display: "flex" }}>
            <button onClick={() => setType("receivable")} style={{ ...seg(isAR), borderRadius: "7px 0 0 7px" }}>Phải thu KH</button>
            <button onClick={() => setType("payable")} style={{ ...seg(!isAR), borderRadius: "0 7px 7px 0", borderLeft: "none" }}>Phải trả NCC</button>
          </div>
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>{tab === "aging" ? "Đến" : "Từ"}</span>
            {tab === "summary" && <><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={input} /><span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>đến</span></>}
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={input} />
          </div>
        </div>

        {/* KPI tổng */}
        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "13px 18px", boxShadow: "var(--tk-shadow)", display: "inline-block" }}>
          <span style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--tk-muted)" }}>{isAR ? "Tổng phải thu khách hàng" : "Tổng phải trả nhà cung cấp"}</span>
          <div style={{ fontSize: 24, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: isAR ? "var(--tk-primary)" : "var(--tk-danger)", marginTop: 4 }}>
            {fmtAll((tab === "aging" ? aging?.totals.total : summary?.totals.closing) ?? 0)}
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", gap: 4, marginTop: 16, borderBottom: "1px solid var(--tk-border)" }}>
          {[{ k: "summary", l: "Bảng tổng hợp" }, { k: "aging", l: "Phân tích tuổi nợ" }].map((t) => (
            <button key={t.k} onClick={() => setTab(t.k as typeof tab)} style={{ height: 36, padding: "0 14px", border: "none", borderBottom: `2px solid ${tab === t.k ? "var(--tk-primary)" : "transparent"}`, background: "transparent", color: tab === t.k ? "var(--tk-primary)" : "var(--tk-muted)", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t.l}</button>
          ))}
        </div>

        {tab === "summary" && (
          <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
            <div style={{ overflow: "auto", maxHeight: "calc(100vh - 340px)" }}>
              <table style={{ width: "100%", minWidth: 900, borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr>
                  <th style={th}>Mã</th><th style={th}>Tên {objLabel}</th>
                  <th style={{ ...th, textAlign: "right" }}>Dư đầu kỳ</th><th style={{ ...th, textAlign: "right" }}>PS Nợ</th>
                  <th style={{ ...th, textAlign: "right" }}>PS Có</th><th style={{ ...th, textAlign: "right" }}>Dư cuối kỳ</th>
                </tr></thead>
                <tbody>
                  {summaryQuery.isLoading && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                  {summary && summary.items.length === 0 && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Không có công nợ trong kỳ.</td></tr>}
                  {summary?.items.map((r) => (
                    <tr key={r.party_id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => setLedgerParty({ id: r.party_id, name: r.party_name })}>
                      <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)" }}>{r.party_code ?? "—"}</td>
                      <td style={{ ...td, fontWeight: 500 }}>{r.party_name}</td>
                      <td style={tdNum}>{fmt(r.opening)}</td>
                      <td style={tdNum}>{fmt(r.debit)}</td>
                      <td style={tdNum}>{fmt(r.credit)}</td>
                      <td style={{ ...tdNum, fontWeight: 600, color: isAR ? "var(--tk-primary)" : "var(--tk-danger)" }}>{fmt(r.closing)}</td>
                    </tr>
                  ))}
                </tbody>
                {summary && summary.items.length > 0 && (
                  <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontWeight: 700 }} colSpan={2}>Tổng cộng</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(summary.totals.opening)}</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(summary.totals.debit)}</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(summary.totals.credit)}</td>
                    <td style={{ ...tdNum, fontWeight: 700, color: isAR ? "var(--tk-primary)" : "var(--tk-danger)" }}>{fmt(summary.totals.closing)}</td>
                  </tr></tfoot>
                )}
              </table>
            </div>
            <div style={{ padding: "8px 14px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "11.5px", color: "var(--tk-faint)" }}>Bấm vào 1 đối tượng để xem sổ chi tiết công nợ.</div>
          </div>
        )}

        {tab === "aging" && (
          <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
            <div style={{ overflow: "auto", maxHeight: "calc(100vh - 340px)" }}>
              <table style={{ width: "100%", minWidth: 900, borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr>
                  <th style={th}>Mã</th><th style={th}>Tên {objLabel}</th>
                  <th style={{ ...th, textAlign: "right" }}>0-30 ngày</th><th style={{ ...th, textAlign: "right" }}>31-60</th>
                  <th style={{ ...th, textAlign: "right" }}>61-90</th><th style={{ ...th, textAlign: "right" }}>&gt; 90</th>
                  <th style={{ ...th, textAlign: "right" }}>Tổng nợ</th>
                </tr></thead>
                <tbody>
                  {agingQuery.isLoading && <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                  {aging && aging.items.length === 0 && <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Không có công nợ.</td></tr>}
                  {aging?.items.map((r) => (
                    <tr key={r.party_id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => setLedgerParty({ id: r.party_id, name: r.party_name })}>
                      <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)" }}>{r.party_code ?? "—"}</td>
                      <td style={{ ...td, fontWeight: 500 }}>{r.party_name}</td>
                      <td style={tdNum}>{fmt(r.b0_30)}</td>
                      <td style={tdNum}>{fmt(r.b31_60)}</td>
                      <td style={{ ...tdNum, color: r.b61_90 ? "var(--tk-warning)" : undefined }}>{fmt(r.b61_90)}</td>
                      <td style={{ ...tdNum, color: r.b90p ? "var(--tk-danger)" : undefined, fontWeight: r.b90p ? 600 : 400 }}>{fmt(r.b90p)}</td>
                      <td style={{ ...tdNum, fontWeight: 600 }}>{fmt(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
                {aging && aging.items.length > 0 && (
                  <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontWeight: 700 }} colSpan={2}>Tổng cộng</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(aging.totals.b0_30)}</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(aging.totals.b31_60)}</td>
                    <td style={{ ...tdNum, fontWeight: 700, color: "var(--tk-warning)" }}>{fmt(aging.totals.b61_90)}</td>
                    <td style={{ ...tdNum, fontWeight: 700, color: "var(--tk-danger)" }}>{fmt(aging.totals.b90p)}</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(aging.totals.total)}</td>
                  </tr></tfoot>
                )}
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Sổ chi tiết công nợ */}
      {ledgerParty && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={() => setLedgerParty(null)}>
          <div style={{ width: "min(920px, 94vw)", maxHeight: "88vh", display: "flex", flexDirection: "column", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", display: "flex", alignItems: "center", gap: 10 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 600 }}>Sổ chi tiết công nợ — {ledgerParty.name}</div>
                <div style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>{isAR ? "TK 131 · Phải thu khách hàng" : "TK 331 · Phải trả nhà cung cấp"} · {formatDateVN(from)} – {formatDateVN(to)}</div>
              </div>
              <div style={{ flex: 1 }} />
              <button onClick={() => setLedgerParty(null)} style={{ width: 30, height: 30, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer", fontSize: 16 }}>×</button>
            </div>
            <div style={{ overflow: "auto" }}>
              <table style={{ width: "100%", minWidth: 720, borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr>
                  <th style={th}>Ngày</th><th style={th}>Số CT</th><th style={th}>Diễn giải</th>
                  <th style={{ ...th, textAlign: "right" }}>PS Nợ</th><th style={{ ...th, textAlign: "right" }}>PS Có</th><th style={{ ...th, textAlign: "right" }}>Số dư</th>
                </tr></thead>
                <tbody>
                  <tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontStyle: "italic", color: "var(--tk-muted)" }} colSpan={5}>Số dư đầu kỳ</td>
                    <td style={{ ...tdNum, fontWeight: 600 }}>{fmt(ledgerQuery.data?.opening ?? 0)}</td>
                  </tr>
                  {ledgerQuery.isLoading && <tr><td colSpan={6} style={{ padding: 20, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                  {ledgerQuery.data && ledgerQuery.data.rows.length === 0 && <tr><td colSpan={6} style={{ padding: 20, textAlign: "center", color: "var(--tk-faint)" }}>Không phát sinh trong kỳ.</td></tr>}
                  {ledgerQuery.data?.rows.map((r, i) => (
                    <tr key={i} className="tk-row">
                      <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(r.posting_date)}</td>
                      <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums" }}>{r.voucher_no}</td>
                      <td style={{ ...td, maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--tk-muted)" }}>{r.description ?? "—"}</td>
                      <td style={tdNum}>{fmt(r.debit)}</td>
                      <td style={tdNum}>{fmt(r.credit)}</td>
                      <td style={{ ...tdNum, fontWeight: 600 }}>{fmt(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                {ledgerQuery.data && (
                  <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontWeight: 700 }} colSpan={3}>Cộng phát sinh · Số dư cuối kỳ</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(ledgerQuery.data.debit_total)}</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(ledgerQuery.data.credit_total)}</td>
                    <td style={{ ...tdNum, fontWeight: 700, color: isAR ? "var(--tk-primary)" : "var(--tk-danger)" }}>{fmt(ledgerQuery.data.closing)}</td>
                  </tr></tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
