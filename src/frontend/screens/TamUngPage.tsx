import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, todayIso, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Tạm ứng nhân viên (141). Design Toka (inline --tk-*).
 *   GET/POST /advances · GET /advances/:id · POST /advances/:id/settle
 * ========================================================================== */

type Advance = { id: string; code: string | null; employee_name: string | null; advance_date: string; amount: number; settled_amount: number; status: string; reason: string | null };
type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };
type Party = { id: string; name: string };
type DetailResp = { item: Advance; settlements: Array<{ id: string; settle_date: string; settle_type: string; amount: number; description: string | null }>; remaining: number };

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const ST: Record<string, { l: string; cl: string; bg: string }> = {
  outstanding: { l: "Còn dư", cl: "var(--tk-warning)", bg: "var(--tk-warning-soft)" },
  settled: { l: "Đã tất toán", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  cancelled: { l: "Đã hủy", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
};
const toInt = (s: string) => Math.round(Number(String(s).replace(/[^\d]/g, "")) || 0);

export default function TamUngPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [showForm, setShowForm] = useState(false);
  const [settleFor, setSettleFor] = useState<Advance | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["advances", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: Advance[]; totals: { amount: number; settled: number; remaining: number } }>("/advances"),
  });
  const empQuery = useQuery({
    queryKey: ["parties", "employee", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Party[] }>("/parties", { party_type: "employee", status: "active", limit: 500 }),
  });
  const accountsQuery = useQuery({
    queryKey: ["accounts-flat", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Account[] }>("/accounts", { limit: 1000 }),
  });
  const accounts = useMemo(() => (accountsQuery.data?.items ?? []).filter((a) => a.is_group === 0 && a.status === "active" && !a.deleted_at), [accountsQuery.data]);
  const detailQuery = useQuery({ queryKey: ["advance-detail", detailId, currentId], enabled: !!detailId, queryFn: () => api.get<DetailResp>(`/advances/${detailId}`) });

  const items = listQuery.data?.items ?? [];
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["advances", currentId] }); if (detailId) void qc.invalidateQueries({ queryKey: ["advance-detail", detailId] }); };

  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1280, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Tạm ứng nhân viên</h2>
          <div style={{ flex: 1 }} />
          <button onClick={() => setShowForm(true)} style={{ height: 32, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Chi tạm ứng</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,300px))", gap: 14, marginTop: 14 }}>
          <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 16px", boxShadow: "var(--tk-shadow)" }}>
            <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-muted)" }}>Tổng đã tạm ứng</span>
            <div style={{ fontSize: 20, fontWeight: 600, fontVariantNumeric: "tabular-nums", marginTop: 4 }}>{fmt(listQuery.data?.totals.amount ?? 0)}</div>
          </div>
          <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 16px", boxShadow: "var(--tk-shadow)" }}>
            <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-muted)" }}>Còn phải quyết toán (dư 141)</span>
            <div style={{ fontSize: 20, fontWeight: 600, color: "var(--tk-warning)", fontVariantNumeric: "tabular-nums", marginTop: 4 }}>{fmt(listQuery.data?.totals.remaining ?? 0)}</div>
          </div>
        </div>

        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 340px)" }}>
            <table style={{ width: "100%", minWidth: 940, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={th}>Nhân viên</th><th style={th}>Ngày</th><th style={th}>Lý do</th>
                <th style={{ ...th, textAlign: "right" }}>Số tạm ứng</th><th style={{ ...th, textAlign: "right" }}>Đã quyết toán</th>
                <th style={{ ...th, textAlign: "right" }}>Còn lại</th><th style={th}>Trạng thái</th><th style={{ ...th, width: 120 }} />
              </tr></thead>
              <tbody>
                {listQuery.isLoading && <tr><td colSpan={8} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {items.length === 0 && !listQuery.isLoading && <tr><td colSpan={8} style={{ padding: 30, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Chưa có phiếu tạm ứng</div><button onClick={() => setShowForm(true)} style={{ marginTop: 10, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ Chi tạm ứng</button></td></tr>}
                {items.map((r) => {
                  const st = ST[r.status] ?? ST.outstanding;
                  const remaining = r.amount - r.settled_amount;
                  const pct = r.amount ? Math.round((r.settled_amount / r.amount) * 100) : 0;
                  return (
                    <tr key={r.id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => setDetailId(r.id)}>
                      <td style={{ ...td, fontWeight: 500 }}>{r.employee_name ?? "—"}</td>
                      <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(r.advance_date)}</td>
                      <td style={{ ...td, color: "var(--tk-muted)", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.reason ?? "—"}</td>
                      <td style={tdNum}>{fmt(r.amount)}</td>
                      <td style={tdNum}>{fmt(r.settled_amount)}<div style={{ height: 4, marginTop: 3, background: "var(--tk-gray-soft)", borderRadius: 99, overflow: "hidden" }}><div style={{ height: "100%", width: `${pct}%`, background: "var(--tk-success)" }} /></div></td>
                      <td style={{ ...tdNum, fontWeight: 600, color: remaining > 0 ? "var(--tk-warning)" : "var(--tk-muted)" }}>{fmt(remaining)}</td>
                      <td style={td}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, background: st.bg, color: st.cl, fontSize: "11.5px", fontWeight: 600 }}><span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{st.l}</span></td>
                      <td style={{ padding: "4px 10px", borderBottom: "1px solid var(--tk-border)", textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                        {r.status === "outstanding" && <button onClick={() => setSettleFor(r)} style={{ height: 26, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-primary)", fontSize: "11px", fontWeight: 600, cursor: "pointer" }}>Quyết toán</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showForm && <CreateForm employees={empQuery.data?.items ?? []} accounts={accounts} onClose={() => setShowForm(false)} onDone={() => { setShowForm(false); refresh(); }} />}
      {settleFor && <SettleForm adv={settleFor} accounts={accounts} onClose={() => setSettleFor(null)} onDone={() => { setSettleFor(null); refresh(); }} />}

      {detailId && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={() => setDetailId(null)}>
          <div style={{ width: "min(680px, 94vw)", maxHeight: "88vh", display: "flex", flexDirection: "column", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", display: "flex", alignItems: "center" }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>Tạm ứng — {detailQuery.data?.item.employee_name}</div>
              <div style={{ flex: 1 }} />
              <button onClick={() => setDetailId(null)} style={{ width: 30, height: 30, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer", fontSize: 16 }}>×</button>
            </div>
            <div style={{ overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr><th style={th}>Ngày</th><th style={th}>Loại</th><th style={th}>Diễn giải</th><th style={{ ...th, textAlign: "right" }}>Số tiền</th></tr></thead>
                <tbody>
                  {detailQuery.data?.settlements.length === 0 && <tr><td colSpan={4} style={{ padding: 20, textAlign: "center", color: "var(--tk-faint)" }}>Chưa quyết toán.</td></tr>}
                  {detailQuery.data?.settlements.map((s) => (
                    <tr key={s.id} className="tk-row">
                      <td style={{ ...td, color: "var(--tk-muted)" }}>{formatDateVN(s.settle_date)}</td>
                      <td style={td}>{s.settle_type === "expense" ? "Quyết toán chi phí" : "Hoàn ứng thừa"}</td>
                      <td style={{ ...td, color: "var(--tk-muted)" }}>{s.description ?? "—"}</td>
                      <td style={tdNum}>{fmt(s.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                {detailQuery.data && (
                  <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontWeight: 700 }} colSpan={3}>Đã quyết toán · Còn lại</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(detailQuery.data.item.settled_amount)} · <span style={{ color: "var(--tk-warning)" }}>{fmt(detailQuery.data.remaining)}</span></td>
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

const labelS: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
const inputS: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={onClose}>
      <div style={{ width: "min(520px, 94vw)", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  );
}
function Footer({ onClose, onSubmit, busy, label }: { onClose: () => void; onSubmit: () => void; busy: boolean; label: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
      <button onClick={onClose} style={{ height: 36, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
      <button disabled={busy} onClick={onSubmit} style={{ height: 36, padding: "0 18px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>{label}</button>
    </div>
  );
}

function CreateForm({ employees, accounts, onClose, onDone }: { employees: Party[]; accounts: Account[]; onClose: () => void; onDone: () => void }) {
  const [emp, setEmp] = useState(""); const [date, setDate] = useState(todayIso()); const [amount, setAmount] = useState("");
  const [reason, setReason] = useState(""); const [cash, setCash] = useState(""); const [busy, setBusy] = useState(false);
  async function submit() {
    if (!emp) return toast.error("Chưa chọn nhân viên.");
    if (toInt(amount) <= 0) return toast.error("Số tiền > 0.");
    if (!cash) return toast.error("Chưa chọn TK tiền chi.");
    setBusy(true);
    try { await api.post("/advances", { employee_id: emp, advance_date: date, amount: toInt(amount), reason: reason.trim() || null, cash_account_id: cash }); toast.success("Đã chi tạm ứng (Nợ 141 / Có tiền)."); onDone(); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không chi tạm ứng được.")); } finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Chi tạm ứng nhân viên</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>Nhân viên *</label><select value={emp} onChange={(e) => setEmp(e.target.value)} style={inputS}><option value="">— Chọn nhân viên —</option>{employees.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>{employees.length === 0 && <div style={{ fontSize: "11px", color: "var(--tk-danger)", marginTop: 3 }}>Chưa có nhân viên — tạo ở Danh mục → Đối tượng (loại Nhân viên).</div>}</div>
        <div><label style={labelS}>Số tạm ứng *</label><input value={amount} onChange={(e) => setAmount(e.target.value)} style={{ ...inputS, textAlign: "right" }} /></div>
        <div><label style={labelS}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputS} /></div>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>TK tiền chi (111/112) *</label><select value={cash} onChange={(e) => setCash(e.target.value)} style={inputS}><option value="">— Chọn —</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>Lý do</label><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Công tác phí" style={inputS} /></div>
      </div>
      <div style={{ marginTop: 8, fontSize: "11px", color: "var(--tk-faint)" }}>Nợ 141 / Có TK tiền.</div>
      <Footer onClose={onClose} onSubmit={submit} busy={busy} label="Chi tạm ứng" />
    </Overlay>
  );
}

function SettleForm({ adv, accounts, onClose, onDone }: { adv: Advance; accounts: Account[]; onClose: () => void; onDone: () => void }) {
  const remaining = adv.amount - adv.settled_amount;
  const [type, setType] = useState<"expense" | "return">("expense");
  const [date, setDate] = useState(todayIso()); const [amount, setAmount] = useState(String(remaining)); const [acc, setAcc] = useState(""); const [busy, setBusy] = useState(false);
  async function submit() {
    if (toInt(amount) <= 0) return toast.error("Số tiền > 0.");
    if (toInt(amount) > remaining) return toast.error(`Vượt số dư còn lại (${fmt(remaining)}).`);
    if (!acc) return toast.error("Chưa chọn tài khoản đối ứng.");
    setBusy(true);
    try { await api.post(`/advances/${adv.id}/settle`, { settle_date: date, settle_type: type, amount: toInt(amount), account_id: acc }); toast.success(type === "expense" ? "Đã quyết toán chi phí." : "Đã hoàn ứng thừa."); onDone(); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không quyết toán được.")); } finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Quyết toán tạm ứng — {adv.employee_name}</div>
      <div style={{ fontSize: "12px", color: "var(--tk-muted)", marginBottom: 14 }}>Số dư còn lại: <b style={{ color: "var(--tk-warning)" }}>{fmt(remaining)}</b></div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>Loại</label><select value={type} onChange={(e) => setType(e.target.value as "expense" | "return")} style={inputS}><option value="expense">Quyết toán chi phí (Nợ chi phí / Có 141)</option><option value="return">Hoàn ứng thừa (Nợ tiền / Có 141)</option></select></div>
        <div><label style={labelS}>Số tiền *</label><input value={amount} onChange={(e) => setAmount(e.target.value)} style={{ ...inputS, textAlign: "right" }} /></div>
        <div><label style={labelS}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputS} /></div>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>{type === "expense" ? "TK chi phí (6xx/152...)" : "TK tiền nhận lại (111/112)"} *</label><select value={acc} onChange={(e) => setAcc(e.target.value)} style={inputS}><option value="">— Chọn —</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
      </div>
      <Footer onClose={onClose} onSubmit={submit} busy={busy} label={type === "expense" ? "Quyết toán" : "Hoàn ứng"} />
    </Overlay>
  );
}
