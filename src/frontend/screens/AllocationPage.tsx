import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Kết chuyển lãi lỗ — port 1:1 từ vn_accounting gl/AllocationTab.vue (design Toka,
 * inline-style + biến --tk-*, base 13.5px). Wiring REST KeToan (period_id):
 *   POST /period-allocation/preview {period_id} → {lines,summary,already_allocated}
 *   POST /period-allocation/commit  {period_id, lines[]} → sinh voucher PA + ghi sổ
 * ========================================================================== */

type Period = { id: string; period_type: string; period_no: number; start_date: string; end_date: string; status: string };
type PreviewLine = {
  description: string;
  debit_account_id: string; debit_account_number: string | null;
  credit_account_id: string; credit_account_number: string | null;
  amount: number;
};
type PreviewResp = { lines: PreviewLine[]; already_allocated?: boolean; summary: { total_income: number; total_expense: number; profit: number } };

type Row = PreviewLine & { key: string; kind: "dt" | "cp" | "lai"; before: number };

const fmt = (n: number): string => {
  const v = Math.round(Number(n) || 0);
  const s = Math.abs(v).toLocaleString("vi-VN");
  return v < 0 ? `(${s})` : s;
};
const PT_LABEL: Record<string, string> = { month: "Tháng", quarter: "Quý", year: "Năm" };
function periodLabel(p: Period): string {
  const t = PT_LABEL[p.period_type] ?? p.period_type;
  return `${t} ${p.period_no} (${formatDateVN(p.start_date)}–${formatDateVN(p.end_date)})`;
}
/** Phân loại dòng theo tiền tố TK Nợ: 5/7 = doanh thu, 6/8 = chi phí, còn lại = lãi/lỗ (911↔4212). */
function kindOf(no: string | null): "dt" | "cp" | "lai" {
  const s = no ?? "";
  if (/^[57]/.test(s)) return "dt";
  if (/^[68]/.test(s)) return "cp";
  return "lai";
}

export default function AllocationPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);

  const [periodId, setPeriodId] = useState<string>("");
  const [menuKy, setMenuKy] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [profit, setProfit] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blockErr, setBlockErr] = useState<string | null>(null);

  const periodsQuery = useQuery({
    queryKey: ["periods", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<{ items: Period[] }>("/periods"),
  });
  const periods = periodsQuery.data?.items ?? [];
  const selected = periods.find((p) => p.id === periodId) ?? null;

  const totDT = useMemo(() => (rows ?? []).filter((r) => r.kind === "dt").reduce((a, r) => a + r.amount, 0), [rows]);
  const totCP = useMemo(() => (rows ?? []).filter((r) => r.kind === "cp").reduce((a, r) => a + r.amount, 0), [rows]);

  function pickKy(p: Period) {
    setPeriodId(p.id);
    setMenuKy(false);
    setRows(null);
    setBlockErr(null);
  }

  async function load() {
    if (!periodId) { toast.error("Vui lòng chọn kỳ kết chuyển."); return; }
    setLoading(true);
    setBlockErr(null);
    try {
      const res = await api.post<PreviewResp>("/period-allocation/preview", { period_id: periodId });
      if (res.already_allocated) setBlockErr("Kỳ này đã kết chuyển lãi lỗ (đã có chứng từ PA ghi sổ).");
      setRows(res.lines.map((l, i) => {
        const kind = kindOf(l.debit_account_number);
        return { ...l, key: `pa_${i}`, kind, before: l.amount };
      }));
      setProfit(res.summary?.profit ?? 0);
    } catch (e) {
      setRows(null);
      const msg = voucherErrorMessage(e, "Không lấy được dữ liệu kết chuyển.");
      setBlockErr(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  function onTien(key: string, raw: string) {
    const d = raw.replace(/[^\d]/g, "");
    const amount = d ? parseInt(d, 10) : 0;
    setRows((prev) => prev?.map((r) => (r.key === key ? { ...r, amount } : r)) ?? prev);
  }

  async function save() {
    if (!periodId || !rows) return;
    const lines = rows.filter((r) => r.amount > 0).map((r) => ({
      description: r.description, debit_account_id: r.debit_account_id, credit_account_id: r.credit_account_id, amount: r.amount,
    }));
    if (!lines.length) { toast.warning("Không có dòng kết chuyển hợp lệ (số tiền phải > 0)."); return; }
    setBusy(true);
    try {
      await api.post("/period-allocation/commit", { period_id: periodId, lines });
      toast.success("Đã cất — sinh chứng từ PA và ghi sổ bút toán kết chuyển.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
      void qc.invalidateQueries({ queryKey: ["periods", currentId] });
      setRows(null); setBlockErr(null);
    } catch (e) {
      const msg = voucherErrorMessage(e, "Không cất được chứng từ kết chuyển.");
      setBlockErr(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  const th: React.CSSProperties = { padding: "6px 10px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)" };
  const thR: React.CSSProperties = { ...th, textAlign: "right" };
  const td: React.CSSProperties = { padding: "3px 10px", borderBottom: "1px solid var(--tk-border)", fontVariantNumeric: "tabular-nums" };

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto", padding: "20px 24px 40px", fontSize: "13.5px", color: "var(--tk-text)" }}>
        {/* Toolbar: chọn kỳ + Lấy dữ liệu */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ position: "relative" }}>
            <button
              onClick={() => setMenuKy((v) => !v)}
              style={{ display: "flex", alignItems: "center", gap: 8, height: 34, padding: "0 12px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}
            >
              <span style={{ color: "var(--tk-faint)", fontWeight: 400 }}>Kỳ kết chuyển:</span>
              {selected ? periodLabel(selected) : "Chọn kỳ"}
              <svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="var(--tk-faint)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 8l4 4 4-4" /></svg>
            </button>
            {menuKy && (
              <div style={{ position: "absolute", top: 38, left: 0, width: 260, maxHeight: 320, overflowY: "auto", background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow-lg)", padding: 5, zIndex: 80 }}>
                {periods.length === 0 && <div style={{ padding: "8px 10px", fontSize: "12.5px", color: "var(--tk-faint)" }}>Chưa có kỳ kế toán.</div>}
                {periods.map((p) => (
                  <button key={p.id} onClick={() => pickKy(p)}
                    style={{ display: "block", width: "100%", padding: "7px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)", textAlign: "left", fontWeight: periodId === p.id ? 600 : 400, fontFamily: "inherit" }}>
                    {periodLabel(p)}{p.status === "closed" ? " · đã đóng" : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button onClick={() => void load()} disabled={loading || !periodId}
            style={{ display: "flex", alignItems: "center", gap: 7, height: 34, padding: "0 14px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: 13, fontWeight: 600, cursor: loading || !periodId ? "default" : "pointer", opacity: loading || !periodId ? 0.6 : 1, fontFamily: "inherit" }}>
            <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M16 10a6 6 0 11-1.8-4.3M16 2.5V6h-3.5" /></svg>
            {loading ? "Đang lấy…" : rows ? "Lấy lại dữ liệu" : "Lấy dữ liệu"}
          </button>
          <span style={{ fontSize: 12, color: "var(--tk-faint)" }}>Bút toán sinh tự động — sửa được từng dòng trước khi Cất</span>
        </div>

        {blockErr && (
          <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center", border: "1px solid var(--tk-danger-soft)", background: "var(--tk-danger-soft)", color: "var(--tk-danger)", borderRadius: 8, padding: "9px 12px", fontSize: "12.5px" }}>{blockErr}</div>
        )}

        {/* Empty state */}
        {!rows && !loading && (
          <div style={{ marginTop: 16, border: "1.5px dashed var(--tk-border2)", borderRadius: 12, padding: "48px 20px", textAlign: "center" }}>
            <div style={{ width: 46, height: 46, borderRadius: 12, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", display: "grid", placeItems: "center", margin: "0 auto 12px" }}>
              <svg viewBox="0 0 20 20" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><path d="M4 10h4l2-5 2 8 2-3h2" /></svg>
            </div>
            <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Chưa lấy dữ liệu kết chuyển</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 4 }}>Chọn kỳ và bấm "Lấy dữ liệu" — hệ thống tổng hợp số dư các TK doanh thu (5/7), chi phí (6/8).</div>
          </div>
        )}

        {loading && (
          <div style={{ marginTop: 16, height: 220, borderRadius: 10, background: "var(--tk-surface)", border: "1px solid var(--tk-border)" }} className="tk-skel" />
        )}

        {/* Loaded table */}
        {rows && !loading && (
          <div style={{ marginTop: 16, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
            {rows.length === 0 ? (
              <div style={{ padding: "40px 20px", textAlign: "center", fontSize: "12.5px", color: "var(--tk-muted)" }}>Kỳ {selected ? periodLabel(selected) : ""} không phát sinh doanh thu / chi phí cần kết chuyển.</div>
            ) : (
              <>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
                    <thead><tr>
                      <th style={{ ...th, width: 34 }}>#</th>
                      <th style={th}>Diễn giải bút toán</th>
                      <th style={{ ...th, width: 74 }}>TK Nợ</th>
                      <th style={{ ...th, width: 74 }}>TK Có</th>
                      <th style={{ ...thR, width: 150 }}>Số tiền</th>
                      <th style={{ ...thR, width: 140 }}>Số dư trước</th>
                      <th style={{ ...thR, width: 140 }}>Số dư sau</th>
                    </tr></thead>
                    <tbody>
                      {rows.map((r, i) => {
                        const after = r.before - r.amount;
                        return (
                          <tr key={r.key} className="tk-row">
                            <td style={{ ...td, color: "var(--tk-faint)", fontSize: 12 }}>{i + 1}</td>
                            <td style={td}>{r.description}</td>
                            <td style={{ ...td, fontWeight: 600 }}>{r.debit_account_number}</td>
                            <td style={{ ...td, fontWeight: 600 }}>{r.credit_account_number}</td>
                            <td style={{ padding: "3px 4px", borderBottom: "1px solid var(--tk-border)" }}>
                              <input value={fmt(r.amount)} onChange={(e) => onTien(r.key, e.target.value)} inputMode="numeric"
                                style={{ width: "100%", height: 30, border: "1px solid transparent", borderRadius: 5, padding: "0 7px", fontSize: 13, fontWeight: 500, fontFamily: "inherit", background: "transparent", color: "var(--tk-text)", outline: "none", textAlign: "right", fontVariantNumeric: "tabular-nums" }} />
                            </td>
                            <td style={{ ...td, textAlign: "right", color: "var(--tk-muted)" }}>{fmt(r.before)}</td>
                            <td style={{ ...td, textAlign: "right", color: after === 0 ? "var(--tk-faint)" : "var(--tk-text)" }}>{fmt(after)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "11px 16px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", flexWrap: "wrap" }}>
                  <span style={{ display: "flex", gap: 20, fontSize: "12.5px", fontVariantNumeric: "tabular-nums", flexWrap: "wrap" }}>
                    <span style={{ color: "var(--tk-muted)" }}>Tổng doanh thu: <b style={{ fontWeight: 600, color: "var(--tk-text)" }}>{fmt(totDT)}</b></span>
                    <span style={{ color: "var(--tk-muted)" }}>Tổng chi phí: <b style={{ fontWeight: 600, color: "var(--tk-text)" }}>{fmt(totCP)}</b></span>
                    <span style={{ color: "var(--tk-muted)" }}>{profit >= 0 ? "Lãi kỳ này" : "Lỗ kỳ này"}: <b style={{ fontWeight: 600, color: profit >= 0 ? "var(--tk-success)" : "var(--tk-danger)" }}>{fmt(Math.abs(profit))}</b></span>
                  </span>
                  <button onClick={() => void save()} disabled={busy}
                    style={{ height: 34, padding: "0 16px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: 13, fontWeight: 600, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1, fontFamily: "inherit" }}>
                    {busy ? "Đang cất…" : "Cất — sinh chứng từ PA"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
