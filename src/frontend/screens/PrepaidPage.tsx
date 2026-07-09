import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, todayIso, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * CCDC / Chi phí trả trước (242) — ghi nhận + phân bổ dần. Design Toka (inline --tk-*).
 *   GET /prepaid · POST /prepaid · GET /prepaid/:id · POST /prepaid/:id/allocate
 * ========================================================================== */

type PrepaidRow = {
  id: string; type: string; name: string; total_amount: number; allocation_months: number; start_date: string;
  allocated_amount: number; allocated_periods: number; status: string; department_id?: string | null;
};
type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };
type PrepaidEvent = { id: string; event_type: string; event_date: string | null; from_ref: string | null; to_ref: string | null; note: string | null; created_at: string };
type DetailResp = {
  item: PrepaidRow & { expense_account_id: string; source_account_id: string; description: string | null };
  allocations: Array<{ id: string; period_no: number; posting_date: string; amount: number; voucher_id: string | null }>;
  remaining: number;
  next: { period_no: number; posting_date: string; amount: number } | null;
  events?: PrepaidEvent[];
};

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const TYPE_LABEL: Record<string, string> = { ccdc: "CCDC", prepaid: "Chi phí trả trước" };
const ST: Record<string, { l: string; cl: string; bg: string }> = {
  active: { l: "Đang phân bổ", cl: "var(--tk-primary)", bg: "var(--tk-primary-soft)" },
  completed: { l: "Hoàn tất", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  cancelled: { l: "Đã hủy", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
};

export default function PrepaidPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["prepaid", currentId, typeFilter], enabled: !!currentId,
    queryFn: () => api.get<{ items: PrepaidRow[] }>("/prepaid", typeFilter !== "all" ? { type: typeFilter } : {}),
  });
  const accountsQuery = useQuery({
    queryKey: ["accounts-flat", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Account[] }>("/accounts", { limit: 1000 }),
  });
  const accounts = useMemo(
    () => (accountsQuery.data?.items ?? []).filter((a) => a.is_group === 0 && a.status === "active" && !a.deleted_at),
    [accountsQuery.data],
  );
  const detailQuery = useQuery({
    queryKey: ["prepaid-detail", detailId, currentId], enabled: !!detailId,
    queryFn: () => api.get<DetailResp>(`/prepaid/${detailId}`),
  });

  const items = listQuery.data?.items ?? [];

  async function allocate(id: string) {
    setBusy(true);
    try {
      const res = await api.post<{ allocation: { period_no: number; amount: number } }>(`/prepaid/${id}/allocate`, {});
      toast.success(`Đã phân bổ kỳ ${res.allocation.period_no}: ${fmt(res.allocation.amount)} đ.`);
      void qc.invalidateQueries({ queryKey: ["prepaid", currentId] });
      void qc.invalidateQueries({ queryKey: ["prepaid-detail", id] });
    } catch (e) { toast.error(voucherErrorMessage(e, "Không phân bổ được.")); } finally { setBusy(false); }
  }

  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const seg = (active: boolean): React.CSSProperties => ({ height: 32, padding: "0 13px", border: "1px solid var(--tk-border)", background: active ? "var(--tk-primary)" : "var(--tk-surface)", color: active ? "#fff" : "var(--tk-text)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" });

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1280, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Công cụ dụng cụ &amp; Chi phí trả trước</h2>
          <div style={{ display: "flex" }}>
            {[{ k: "all", l: "Tất cả" }, { k: "ccdc", l: "CCDC" }, { k: "prepaid", l: "Trả trước" }].map((t, i, arr) => (
              <button key={t.k} onClick={() => setTypeFilter(t.k)} style={{ ...seg(typeFilter === t.k), borderRadius: i === 0 ? "7px 0 0 7px" : i === arr.length - 1 ? "0 7px 7px 0" : 0, borderLeft: i === 0 ? undefined : "none" }}>{t.l}</button>
            ))}
          </div>
          <div style={{ flex: 1 }} />
          <button onClick={() => setShowForm(true)} style={{ height: 32, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Ghi nhận mới</button>
        </div>

        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 280px)" }}>
            <table style={{ width: "100%", minWidth: 1000, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={th}>Loại</th><th style={th}>Tên</th><th style={th}>Bắt đầu</th>
                <th style={{ ...th, textAlign: "right" }}>Tổng GT</th><th style={{ ...th, textAlign: "right" }}>Đã phân bổ</th>
                <th style={{ ...th, textAlign: "right" }}>Còn lại</th><th style={{ ...th, textAlign: "center" }}>Kỳ</th>
                <th style={th}>Trạng thái</th><th style={{ ...th, width: 120 }} />
              </tr></thead>
              <tbody>
                {listQuery.isLoading && <tr><td colSpan={9} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {items.length === 0 && !listQuery.isLoading && <tr><td colSpan={9} style={{ padding: 30, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Chưa có CCDC / chi phí trả trước</div><button onClick={() => setShowForm(true)} style={{ marginTop: 10, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ Ghi nhận mới</button></td></tr>}
                {items.map((r) => {
                  const st = ST[r.status] ?? ST.active;
                  const pct = r.total_amount ? Math.round((r.allocated_amount / r.total_amount) * 100) : 0;
                  return (
                    <tr key={r.id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => setDetailId(r.id)}>
                      <td style={{ ...td, color: "var(--tk-muted)" }}>{TYPE_LABEL[r.type] ?? r.type}</td>
                      <td style={{ ...td, fontWeight: 500 }}>{r.name}</td>
                      <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(r.start_date)}</td>
                      <td style={tdNum}>{fmt(r.total_amount)}</td>
                      <td style={tdNum}>
                        {fmt(r.allocated_amount)}
                        <div style={{ height: 4, marginTop: 3, background: "var(--tk-gray-soft)", borderRadius: 99, overflow: "hidden" }}><div style={{ height: "100%", width: `${pct}%`, background: "var(--tk-primary)" }} /></div>
                      </td>
                      <td style={{ ...tdNum, fontWeight: 600 }}>{fmt(r.total_amount - r.allocated_amount)}</td>
                      <td style={{ ...td, textAlign: "center", color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums" }}>{r.allocated_periods}/{r.allocation_months}</td>
                      <td style={td}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, background: st.bg, color: st.cl, fontSize: "11.5px", fontWeight: 600 }}><span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{st.l}</span></td>
                      <td style={{ padding: "4px 10px", borderBottom: "1px solid var(--tk-border)", textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                        {r.status === "active" && <button disabled={busy} onClick={() => void allocate(r.id)} title="Phân bổ kỳ tiếp theo" style={{ height: 26, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-primary)", fontSize: "11px", fontWeight: 600, cursor: "pointer" }}>Phân bổ kỳ</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showForm && <RegisterForm accounts={accounts} onClose={() => setShowForm(false)} onDone={() => { setShowForm(false); void qc.invalidateQueries({ queryKey: ["prepaid", currentId] }); }} />}

      {detailId && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={() => setDetailId(null)}>
          <div style={{ width: "min(760px, 94vw)", maxHeight: "88vh", display: "flex", flexDirection: "column", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{detailQuery.data?.item.name ?? "Chi tiết phân bổ"}</div>
              <div style={{ flex: 1 }} />
              {detailQuery.data?.next && <button disabled={busy} onClick={() => void allocate(detailId)} style={{ height: 30, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}>Phân bổ kỳ {detailQuery.data.next.period_no} · {fmt(detailQuery.data.next.amount)}</button>}
              <button onClick={() => setDetailId(null)} style={{ width: 30, height: 30, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer", fontSize: 16 }}>×</button>
            </div>
            <div style={{ overflow: "auto" }}>
              {detailQuery.data && (
                <PrepaidOpsPanel
                  item={detailQuery.data.item}
                  events={detailQuery.data.events ?? []}
                  accounts={accountsQuery.data?.items ?? []}
                  onDone={() => { void qc.invalidateQueries({ queryKey: ["prepaid-detail", detailId] }); void qc.invalidateQueries({ queryKey: ["prepaid"] }); }}
                />
              )}
              <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr><th style={th}>Kỳ</th><th style={th}>Ngày ghi sổ</th><th style={{ ...th, textAlign: "right" }}>Giá trị phân bổ</th></tr></thead>
                <tbody>
                  {detailQuery.data?.allocations.length === 0 && <tr><td colSpan={3} style={{ padding: 20, textAlign: "center", color: "var(--tk-faint)" }}>Chưa phân bổ kỳ nào.</td></tr>}
                  {detailQuery.data?.allocations.map((a) => (
                    <tr key={a.id} className="tk-row">
                      <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)" }}>Kỳ {a.period_no}</td>
                      <td style={{ ...td, color: "var(--tk-muted)" }}>{formatDateVN(a.posting_date)}</td>
                      <td style={tdNum}>{fmt(a.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                {detailQuery.data && (
                  <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontWeight: 700 }} colSpan={2}>Đã phân bổ · Còn lại</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(detailQuery.data.item.allocated_amount)} · <span style={{ color: "var(--tk-primary)" }}>{fmt(detailQuery.data.remaining)}</span></td>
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

/** Form ghi nhận CCDC / chi phí trả trước. */
/** Panel CCDC nghiệp vụ (doc 54): Điều chuyển bộ phận · Điều chỉnh số kỳ · Kiểm kê + lịch sử. */
const PEV_LABEL: Record<string, string> = { transfer: "Điều chuyển", adjust: "Điều chỉnh", stocktake: "Kiểm kê" };
function PrepaidOpsPanel({ item, events, accounts, onDone }: { item: DetailResp["item"]; events: PrepaidEvent[]; accounts: Account[]; onDone: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [op, setOp] = useState<null | "transfer" | "adjust" | "stocktake">(null);
  const [busy, setBusy] = useState(false);
  const [dept, setDept] = useState(item.department_id ?? "");
  const [expAcc, setExpAcc] = useState(item.expense_account_id ?? "");
  const [months, setMonths] = useState(String(item.allocation_months));
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const deptsQ = useQuery({ queryKey: ["departments", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/departments", { status: "active", limit: 500 }) });
  const depts = deptsQ.data?.items ?? [];
  const expAccounts = accounts.filter((a) => Number(a.is_group) === 0 && !a.deleted_at && /^(62|64|627|641|642)/.test(String(a.account_number ?? "")));
  const disabled = item.status !== "active";
  const lb: React.CSSProperties = { fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", display: "block", marginBottom: 3 };
  const inp: React.CSSProperties = { height: 30, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 6, padding: "0 8px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

  async function run() {
    setBusy(true);
    try {
      if (op === "transfer") await api.post(`/prepaid/${item.id}/transfer`, { department_id: dept || null, expense_account_id: expAcc || null, event_date: date, note: note || null });
      else if (op === "adjust") await api.post(`/prepaid/${item.id}/adjust`, { allocation_months: Math.round(Number(months) || 0), event_date: date, note: note || null });
      else if (op === "stocktake") await api.post(`/prepaid/${item.id}/stocktake`, { event_date: date, found: true, note: note || null });
      toast.success("Đã ghi nhận nghiệp vụ."); setOp(null); setNote(""); onDone();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không thực hiện được nghiệp vụ.")); } finally { setBusy(false); }
  }
  const opBtn = (active: boolean): React.CSSProperties => ({ height: 30, padding: "0 12px", border: `1px solid ${active ? "var(--tk-primary)" : "var(--tk-border)"}`, borderRadius: 7, background: active ? "var(--tk-primary-soft)" : "var(--tk-surface)", color: active ? "var(--tk-primary)" : "var(--tk-text)", fontSize: "12px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" });

  return (
    <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={() => setOp(op === "transfer" ? null : "transfer")} disabled={disabled} style={opBtn(op === "transfer")}>⇄ Điều chuyển</button>
        <button onClick={() => setOp(op === "adjust" ? null : "adjust")} disabled={disabled} style={opBtn(op === "adjust")}>≈ Điều chỉnh kỳ</button>
        <button onClick={() => setOp(op === "stocktake" ? null : "stocktake")} disabled={disabled} style={opBtn(op === "stocktake")}>☑ Kiểm kê</button>
      </div>
      {op && (
        <div style={{ marginTop: 10, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, alignItems: "end" }}>
          {op === "transfer" && <>
            <div><label style={lb}>Bộ phận sử dụng</label><select value={dept} onChange={(e) => setDept(e.target.value)} style={inp}><option value="">— Không —</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}</select></div>
            <div><label style={lb}>TK chi phí phân bổ (kỳ sau)</label><select value={expAcc} onChange={(e) => setExpAcc(e.target.value)} style={inp}>{expAccounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
          </>}
          {op === "adjust" && <div><label style={lb}>Số kỳ phân bổ (mới)</label><input value={months} onChange={(e) => setMonths(e.target.value)} style={{ ...inp, textAlign: "right" }} /></div>}
          <div><label style={lb}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inp} /></div>
          <div><label style={lb}>Ghi chú</label><input value={note} onChange={(e) => setNote(e.target.value)} style={inp} /></div>
          <div style={{ gridColumn: "span 2", display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button onClick={() => setOp(null)} style={{ height: 30, padding: "0 12px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12px", cursor: "pointer" }}>Hủy</button>
            <button disabled={busy} onClick={() => void run()} style={{ height: 30, padding: "0 16px", border: "none", borderRadius: 6, background: "var(--tk-primary)", color: "#fff", fontSize: "12px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Ghi nhận</button>
          </div>
        </div>
      )}
      {events.length > 0 && (
        <div style={{ marginTop: 10, fontSize: "11.5px" }}>
          <div style={{ fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4 }}>Lịch sử nghiệp vụ</div>
          {events.map((ev) => (
            <div key={ev.id} style={{ display: "flex", gap: 8, padding: "2px 0", color: "var(--tk-muted)" }}>
              <span style={{ minWidth: 84, fontWeight: 600, color: "var(--tk-text)" }}>{PEV_LABEL[ev.event_type] ?? ev.event_type}</span>
              <span style={{ minWidth: 84, fontVariantNumeric: "tabular-nums" }}>{ev.event_date ? formatDateVN(ev.event_date) : "—"}</span>
              <span>{ev.note ?? ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RegisterForm({ accounts, onClose, onDone }: { accounts: Account[]; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<"ccdc" | "prepaid">("ccdc");
  const [name, setName] = useState("");
  const [total, setTotal] = useState("");
  const [months, setMonths] = useState("12");
  const [startDate, setStartDate] = useState(todayIso());
  const [expenseAcc, setExpenseAcc] = useState("");
  const [sourceAcc, setSourceAcc] = useState("");
  const [busy, setBusy] = useState(false);
  const toInt = (s: string) => Math.round(Number(String(s).replace(/[^\d]/g, "")) || 0);

  async function submit() {
    if (!name.trim()) return toast.error("Chưa nhập tên.");
    if (toInt(total) <= 0) return toast.error("Tổng giá trị phải > 0.");
    if (!expenseAcc) return toast.error("Chưa chọn TK chi phí.");
    if (!sourceAcc) return toast.error("Chưa chọn TK nguồn.");
    setBusy(true);
    try {
      await api.post("/prepaid", {
        type, name: name.trim(), total_amount: toInt(total), allocation_months: Math.max(1, toInt(months)),
        start_date: startDate, expense_account_id: expenseAcc, source_account_id: sourceAcc,
      });
      toast.success("Đã ghi nhận (Nợ 242 / Có nguồn).");
      onDone();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không ghi nhận được.")); } finally { setBusy(false); }
  }

  const label: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
  const input: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={onClose}>
      <div style={{ width: "min(560px, 94vw)", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Ghi nhận CCDC / Chi phí trả trước</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div><label style={label}>Loại</label><select value={type} onChange={(e) => setType(e.target.value as "ccdc" | "prepaid")} style={input}><option value="ccdc">Công cụ dụng cụ</option><option value="prepaid">Chi phí trả trước</option></select></div>
          <div><label style={label}>Số kỳ phân bổ (tháng)</label><input value={months} onChange={(e) => setMonths(e.target.value)} style={input} /></div>
          <div style={{ gridColumn: "span 2" }}><label style={label}>Tên *</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Bàn ghế văn phòng" style={input} /></div>
          <div><label style={label}>Tổng giá trị *</label><input value={total} onChange={(e) => setTotal(e.target.value)} placeholder="0" style={{ ...input, textAlign: "right", fontVariantNumeric: "tabular-nums" }} /></div>
          <div><label style={label}>Ngày bắt đầu</label><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} style={input} /></div>
          <div><label style={label}>TK chi phí (642/641/627) *</label><select value={expenseAcc} onChange={(e) => setExpenseAcc(e.target.value)} style={input}><option value="">— Chọn —</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
          <div><label style={label}>TK nguồn (153/111/331) *</label><select value={sourceAcc} onChange={(e) => setSourceAcc(e.target.value)} style={input}><option value="">— Chọn —</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
        </div>
        <div style={{ marginTop: 10, fontSize: "11px", color: "var(--tk-faint)" }}>Ghi nhận: Nợ 242 / Có TK nguồn = tổng giá trị. Mỗi kỳ phân bổ: Nợ TK chi phí / Có 242.</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} style={{ height: 36, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
          <button disabled={busy} onClick={() => void submit()} style={{ height: 36, padding: "0 18px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Ghi nhận</button>
        </div>
      </div>
    </div>
  );
}
