import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN } from "@/shared/format";

/* ============================================================================
 * Sổ sách kế toán — Nhật ký chung + Sổ quỹ tiền mặt + Sổ tiền gửi ngân hàng.
 * Design Toka (inline + --tk-*). Wiring: GET /books/journal|cashbook.
 * ========================================================================== */

type JournalRow = { posting_date: string; voucher_no: string; voucher_type: string; voucher_id: string; account_number: string | null; account_name: string | null; debit: number; credit: number; description: string | null };
type JournalResp = { rows: JournalRow[]; total: number; total_debit: number; total_credit: number; has_more: boolean };
type CashRow = { posting_date: string; voucher_no: string; voucher_type: string; description: string | null; thu: number; chi: number; balance: number };
type CashResp = { account: string; opening: number; rows: CashRow[]; thu_total: number; chi_total: number; closing: number };

const fmt = (n: number): string => { const v = Math.round(Number(n) || 0); return v === 0 ? "" : v.toLocaleString("vi-VN"); };
const fmtAll = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
function defaultRange(): { from: string; to: string } {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const pad = (n: number) => String(n).padStart(2, "0");
  const end = new Date(y, m + 1, 0);
  return { from: `${y}-01-01`, to: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}` };
}

export default function SoSachPage() {
  const currentId = useCompanyStore((s) => s.currentId);
  const init = defaultRange();
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [tab, setTab] = useState<"journal" | "cash111" | "cash112">("journal");
  const [limit, setLimit] = useState(200);

  const account = tab === "cash112" ? "112" : "111";
  const journalQuery = useQuery({
    queryKey: ["book-journal", currentId, from, to, limit], enabled: !!currentId && tab === "journal",
    queryFn: () => api.get<JournalResp>("/books/journal", { from, to, limit, offset: 0 }),
  });
  const cashQuery = useQuery({
    queryKey: ["book-cash", currentId, account, from, to], enabled: !!currentId && tab !== "journal",
    queryFn: () => api.get<CashResp>("/books/cashbook", { account, from, to }),
  });

  const input: React.CSSProperties = { height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };

  const j = journalQuery.data;
  const cb = cashQuery.data;

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1280, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Sổ sách kế toán</h2>
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>Từ</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={input} />
            <span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>đến</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={input} />
          </div>
        </div>

        <div style={{ display: "flex", gap: 4, marginTop: 16, borderBottom: "1px solid var(--tk-border)" }}>
          {[{ k: "journal", l: "Sổ Nhật ký chung" }, { k: "cash111", l: "Sổ quỹ tiền mặt" }, { k: "cash112", l: "Sổ tiền gửi ngân hàng" }].map((t) => (
            <button key={t.k} onClick={() => setTab(t.k as typeof tab)} style={{ height: 36, padding: "0 14px", border: "none", borderBottom: `2px solid ${tab === t.k ? "var(--tk-primary)" : "transparent"}`, background: "transparent", color: tab === t.k ? "var(--tk-primary)" : "var(--tk-muted)", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t.l}</button>
          ))}
        </div>

        {/* Nhật ký chung */}
        {tab === "journal" && (
          <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
            <div style={{ overflow: "auto", maxHeight: "calc(100vh - 320px)" }}>
              <table style={{ width: "100%", minWidth: 940, borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr>
                  <th style={th}>Ngày</th><th style={th}>Số CT</th><th style={th}>Diễn giải</th><th style={th}>TK</th>
                  <th style={{ ...th, textAlign: "right" }}>PS Nợ</th><th style={{ ...th, textAlign: "right" }}>PS Có</th>
                </tr></thead>
                <tbody>
                  {journalQuery.isLoading && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                  {j && j.rows.length === 0 && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Không có bút toán trong kỳ.</td></tr>}
                  {j?.rows.map((r, i) => {
                    const firstOfVoucher = i === 0 || j.rows[i - 1].voucher_id !== r.voucher_id;
                    return (
                      <tr key={i} className="tk-row" style={{ borderTop: firstOfVoucher && i > 0 ? "2px solid var(--tk-border)" : undefined }}>
                        <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{firstOfVoucher ? formatDateVN(r.posting_date) : ""}</td>
                        <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums" }}>{firstOfVoucher ? r.voucher_no : ""}</td>
                        <td style={{ ...td, maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--tk-muted)" }}>{r.description ?? "—"}</td>
                        <td style={{ ...td, fontVariantNumeric: "tabular-nums", fontWeight: r.debit > 0 ? 600 : 400 }}>{r.account_number}</td>
                        <td style={tdNum}>{fmt(r.debit)}</td>
                        <td style={tdNum}>{fmt(r.credit)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                {j && j.rows.length > 0 && (
                  <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontWeight: 700 }} colSpan={4}>Tổng cộng phát sinh</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(j.total_debit)}</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(j.total_credit)}</td>
                  </tr></tfoot>
                )}
              </table>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 16px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "12.5px", color: "var(--tk-muted)" }}>
              <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span>{j?.total ?? 0} dòng bút toán</span>
                {j?.has_more && <button onClick={() => setLimit((l) => l + 200)} style={{ height: 24, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "11.5px", fontWeight: 500, cursor: "pointer" }}>Tải thêm</button>}
              </span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{(j?.total_debit ?? 0) === (j?.total_credit ?? 0) ? <b style={{ color: "var(--tk-success)" }}>Cân ✓</b> : <b style={{ color: "var(--tk-danger)" }}>Lệch</b>}</span>
            </div>
          </div>
        )}

        {/* Sổ quỹ / Sổ ngân hàng */}
        {tab !== "journal" && (
          <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
            <div style={{ overflow: "auto", maxHeight: "calc(100vh - 320px)" }}>
              <table style={{ width: "100%", minWidth: 820, borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr>
                  <th style={th}>Ngày</th><th style={th}>Số CT</th><th style={th}>Diễn giải</th>
                  <th style={{ ...th, textAlign: "right" }}>Thu ({account} Nợ)</th><th style={{ ...th, textAlign: "right" }}>Chi ({account} Có)</th><th style={{ ...th, textAlign: "right" }}>Tồn</th>
                </tr></thead>
                <tbody>
                  <tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontStyle: "italic", color: "var(--tk-muted)" }} colSpan={5}>Số dư đầu kỳ</td>
                    <td style={{ ...tdNum, fontWeight: 600 }}>{fmtAll(cb?.opening ?? 0)}</td>
                  </tr>
                  {cashQuery.isLoading && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                  {cb && cb.rows.length === 0 && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Không phát sinh trong kỳ.</td></tr>}
                  {cb?.rows.map((r, i) => (
                    <tr key={i} className="tk-row">
                      <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(r.posting_date)}</td>
                      <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums" }}>{r.voucher_no}</td>
                      <td style={{ ...td, maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--tk-muted)" }}>{r.description ?? "—"}</td>
                      <td style={{ ...tdNum, color: r.thu ? "var(--tk-success)" : undefined }}>{fmt(r.thu)}</td>
                      <td style={{ ...tdNum, color: r.chi ? "var(--tk-danger)" : undefined }}>{fmt(r.chi)}</td>
                      <td style={{ ...tdNum, fontWeight: 600 }}>{fmtAll(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                {cb && (
                  <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontWeight: 700 }} colSpan={3}>Cộng phát sinh · Tồn cuối kỳ</td>
                    <td style={{ ...tdNum, fontWeight: 700, color: "var(--tk-success)" }}>{fmt(cb.thu_total)}</td>
                    <td style={{ ...tdNum, fontWeight: 700, color: "var(--tk-danger)" }}>{fmt(cb.chi_total)}</td>
                    <td style={{ ...tdNum, fontWeight: 700, color: "var(--tk-primary)" }}>{fmtAll(cb.closing)}</td>
                  </tr></tfoot>
                )}
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
