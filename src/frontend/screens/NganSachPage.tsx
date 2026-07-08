import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Ngân sách — dự toán theo TK/năm, đối chiếu thực tế (GL). Design Toka (--tk-*).
 *   GET /budget?year · POST /budget · DELETE /budget/:id
 * ========================================================================== */

type BItem = { id: string; account_id: string; account_number: string | null; account_name: string; budget: number; actual: number; variance: number; pct: number; note: string | null };
type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const toInt = (s: string) => Math.round(Number(String(s).replace(/[^\d]/g, "")) || 0);

export default function NganSachPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [year, setYear] = useState(new Date().getFullYear());
  const [showAdd, setShowAdd] = useState(false);

  const q = useQuery({ queryKey: ["budget", currentId, year], enabled: !!currentId, queryFn: () => api.get<{ items: BItem[]; totals: { budget: number; actual: number; variance: number } }>("/budget", { year }) });
  const items = q.data?.items ?? [];
  const refresh = () => void qc.invalidateQueries({ queryKey: ["budget", currentId, year] });

  async function del(id: string) { try { await api.del(`/budget/${id}`); refresh(); } catch (e) { toast.error(voucherErrorMessage(e, "Không xóa được.")); } }

  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1180, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Ngân sách</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button onClick={() => setYear((y) => y - 1)} style={{ width: 28, height: 28, border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", cursor: "pointer" }}>‹</button>
            <span style={{ fontWeight: 600, fontSize: 14, minWidth: 44, textAlign: "center" }}>{year}</span>
            <button onClick={() => setYear((y) => y + 1)} style={{ width: 28, height: 28, border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", cursor: "pointer" }}>›</button>
          </div>
          <div style={{ flex: 1 }} />
          <button onClick={() => setShowAdd(true)} style={{ height: 32, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Đặt ngân sách</button>
        </div>

        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 260px)" }}>
            <table style={{ width: "100%", minWidth: 860, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={th}>Tài khoản</th>
                <th style={{ ...th, textAlign: "right" }}>Ngân sách</th><th style={{ ...th, textAlign: "right" }}>Thực tế</th>
                <th style={{ ...th, textAlign: "right" }}>Chênh lệch</th><th style={{ ...th, textAlign: "right" }}>% thực hiện</th><th style={{ ...th, width: 34 }} />
              </tr></thead>
              <tbody>
                {q.isLoading && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {items.length === 0 && !q.isLoading && <tr><td colSpan={6} style={{ padding: 30, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Chưa đặt ngân sách cho năm {year}</div><button onClick={() => setShowAdd(true)} style={{ marginTop: 10, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ Đặt ngân sách</button></td></tr>}
                {items.map((r) => (
                  <tr key={r.id} className="tk-row">
                    <td style={td}><b style={{ color: "var(--tk-primary)" }}>{r.account_number}</b> — {r.account_name}</td>
                    <td style={tdNum}>{fmt(r.budget)}</td>
                    <td style={tdNum}>{fmt(r.actual)}</td>
                    <td style={{ ...tdNum, color: r.variance < 0 ? "var(--tk-danger)" : "var(--tk-success)" }}>{fmt(r.variance)}</td>
                    <td style={{ ...tdNum, fontWeight: 600, color: r.pct > 100 ? "var(--tk-danger)" : "var(--tk-text)" }}>{r.pct}%</td>
                    <td style={{ ...td, textAlign: "center" }}><button onClick={() => void del(r.id)} style={{ width: 22, height: 22, border: "none", borderRadius: 5, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button></td>
                  </tr>
                ))}
              </tbody>
              {items.length > 0 && q.data && (
                <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                  <td style={{ ...td, fontWeight: 700 }}>Tổng cộng</td>
                  <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(q.data.totals.budget)}</td>
                  <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(q.data.totals.actual)}</td>
                  <td style={{ ...tdNum, fontWeight: 700, color: q.data.totals.variance < 0 ? "var(--tk-danger)" : "var(--tk-success)" }}>{fmt(q.data.totals.variance)}</td>
                  <td colSpan={2} />
                </tr></tfoot>
              )}
            </table>
          </div>
        </div>
      </div>
      {showAdd && <AddForm year={year} onClose={() => setShowAdd(false)} onDone={() => { setShowAdd(false); refresh(); }} />}
    </div>
  );
}

function AddForm({ year, onClose, onDone }: { year: number; onClose: () => void; onDone: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const accQuery = useQuery({ queryKey: ["accounts-flat", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Account[] }>("/accounts", { limit: 1000 }) });
  const accounts = useMemo(() => (accQuery.data?.items ?? []).filter((a) => a.is_group === 0 && a.status === "active" && !a.deleted_at), [accQuery.data]);
  const [acc, setAcc] = useState(""); const [amount, setAmount] = useState(""); const [busy, setBusy] = useState(false);
  async function submit() {
    if (!acc) return toast.error("Chưa chọn tài khoản.");
    if (toInt(amount) <= 0) return toast.error("Ngân sách > 0.");
    setBusy(true);
    try { await api.post("/budget", { year, account_id: acc, amount: toInt(amount) }); toast.success("Đã đặt ngân sách."); onDone(); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không đặt được.")); } finally { setBusy(false); }
  }
  const label: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
  const input: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={onClose}>
      <div style={{ width: "min(460px, 94vw)", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Đặt ngân sách năm {year}</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
          <div><label style={label}>Tài khoản (511/632/642…) *</label><select value={acc} onChange={(e) => setAcc(e.target.value)} style={input}><option value="">— Chọn —</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
          <div><label style={label}>Ngân sách năm *</label><input value={amount} onChange={(e) => setAmount(e.target.value)} style={{ ...input, textAlign: "right", fontVariantNumeric: "tabular-nums" }} /></div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} style={{ height: 36, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
          <button disabled={busy} onClick={() => void submit()} style={{ height: 36, padding: "0 18px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Lưu</button>
        </div>
      </div>
    </div>
  );
}
