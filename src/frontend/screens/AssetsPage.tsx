import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, todayIso, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Tài sản cố định (211) + Khấu hao (214). Design Toka (inline --tk-*).
 *   GET /assets · POST /assets · GET /assets/:id · POST /assets/:id/depreciate
 * ========================================================================== */

type AssetRow = {
  id: string; code: string | null; name: string; cost: number; useful_life_months: number; start_date: string;
  depreciated_amount: number; depreciated_periods: number; status: string;
  department_id?: string | null; revalued_amount?: number | null;
};
type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };
type AssetEvent = { id: string; event_type: string; event_date: string | null; amount: number | null; from_ref: string | null; to_ref: string | null; note: string | null; created_at: string };
type DetailResp = {
  item: AssetRow;
  entries: Array<{ id: string; period_no: number; posting_date: string; amount: number }>;
  residual: number;
  next: { period_no: number; posting_date: string; amount: number } | null;
  events?: AssetEvent[];
};

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const ST: Record<string, { l: string; cl: string; bg: string }> = {
  active: { l: "Đang khấu hao", cl: "var(--tk-primary)", bg: "var(--tk-primary-soft)" },
  completed: { l: "Đã khấu hao hết", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  disposed: { l: "Đã thanh lý", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
};

export default function AssetsPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["assets", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: AssetRow[] }>("/assets"),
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
    queryKey: ["asset-detail", detailId, currentId], enabled: !!detailId,
    queryFn: () => api.get<DetailResp>(`/assets/${detailId}`),
  });

  const items = listQuery.data?.items ?? [];
  const totals = items.reduce((a, r) => ({ cost: a.cost + r.cost, depr: a.depr + r.depreciated_amount, residual: a.residual + (r.cost - r.depreciated_amount) }), { cost: 0, depr: 0, residual: 0 });

  async function depreciate(id: string) {
    setBusy(true);
    try {
      const res = await api.post<{ entry: { period_no: number; amount: number } }>(`/assets/${id}/depreciate`, {});
      toast.success(`Đã khấu hao kỳ ${res.entry.period_no}: ${fmt(res.entry.amount)} đ.`);
      void qc.invalidateQueries({ queryKey: ["assets", currentId] });
      void qc.invalidateQueries({ queryKey: ["asset-detail", id] });
    } catch (e) { toast.error(voucherErrorMessage(e, "Không khấu hao được.")); } finally { setBusy(false); }
  }

  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const kpi = (label: string, value: number, cl: string) => (
    <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 16px", boxShadow: "var(--tk-shadow)" }}>
      <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-muted)" }}>{label}</span>
      <div style={{ fontSize: 20, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: cl, marginTop: 4 }}>{fmt(value)}</div>
    </div>
  );

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1280, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Tài sản cố định</h2>
          <div style={{ flex: 1 }} />
          <button onClick={() => setShowForm(true)} style={{ height: 32, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Ghi tăng TSCĐ</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 14, marginTop: 14 }}>
          {kpi("Tổng nguyên giá", totals.cost, "var(--tk-text)")}
          {kpi("Khấu hao lũy kế", totals.depr, "var(--tk-warning)")}
          {kpi("Giá trị còn lại", totals.residual, "var(--tk-primary)")}
        </div>

        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 360px)" }}>
            <table style={{ width: "100%", minWidth: 1020, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={th}>Tên TSCĐ</th><th style={th}>Bắt đầu</th>
                <th style={{ ...th, textAlign: "right" }}>Nguyên giá</th><th style={{ ...th, textAlign: "right" }}>Khấu hao lũy kế</th>
                <th style={{ ...th, textAlign: "right" }}>Giá trị còn lại</th><th style={{ ...th, textAlign: "center" }}>Kỳ</th>
                <th style={th}>Trạng thái</th><th style={{ ...th, width: 120 }} />
              </tr></thead>
              <tbody>
                {listQuery.isLoading && <tr><td colSpan={8} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {items.length === 0 && !listQuery.isLoading && <tr><td colSpan={8} style={{ padding: 30, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Chưa có tài sản cố định</div><button onClick={() => setShowForm(true)} style={{ marginTop: 10, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ Ghi tăng TSCĐ</button></td></tr>}
                {items.map((r) => {
                  const st = ST[r.status] ?? ST.active;
                  const pct = r.cost ? Math.round((r.depreciated_amount / r.cost) * 100) : 0;
                  return (
                    <tr key={r.id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => setDetailId(r.id)}>
                      <td style={{ ...td, fontWeight: 500 }}>{r.name}{r.code ? <span style={{ color: "var(--tk-faint)", marginLeft: 6, fontSize: "11.5px" }}>{r.code}</span> : null}</td>
                      <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(r.start_date)}</td>
                      <td style={tdNum}>{fmt(r.cost)}</td>
                      <td style={{ ...tdNum, color: "var(--tk-warning)" }}>
                        {fmt(r.depreciated_amount)}
                        <div style={{ height: 4, marginTop: 3, background: "var(--tk-gray-soft)", borderRadius: 99, overflow: "hidden" }}><div style={{ height: "100%", width: `${pct}%`, background: "var(--tk-warning)" }} /></div>
                      </td>
                      <td style={{ ...tdNum, fontWeight: 600, color: "var(--tk-primary)" }}>{fmt(r.cost - r.depreciated_amount)}</td>
                      <td style={{ ...td, textAlign: "center", color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums" }}>{r.depreciated_periods}/{r.useful_life_months}</td>
                      <td style={td}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, background: st.bg, color: st.cl, fontSize: "11.5px", fontWeight: 600 }}><span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{st.l}</span></td>
                      <td style={{ padding: "4px 10px", borderBottom: "1px solid var(--tk-border)", textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                        {r.status === "active" && <button disabled={busy} onClick={() => void depreciate(r.id)} title="Khấu hao kỳ tiếp theo" style={{ height: 26, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-primary)", fontSize: "11px", fontWeight: 600, cursor: "pointer" }}>Khấu hao kỳ</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showForm && <RegisterForm accounts={accounts} onClose={() => setShowForm(false)} onDone={() => { setShowForm(false); void qc.invalidateQueries({ queryKey: ["assets", currentId] }); }} />}

      {detailId && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={() => setDetailId(null)}>
          <div style={{ width: "min(760px, 94vw)", maxHeight: "88vh", display: "flex", flexDirection: "column", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{detailQuery.data?.item.name ?? "Lịch sử khấu hao"}</div>
              <div style={{ flex: 1 }} />
              {detailQuery.data?.next && <button disabled={busy} onClick={() => void depreciate(detailId)} style={{ height: 30, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}>Khấu hao kỳ {detailQuery.data.next.period_no} · {fmt(detailQuery.data.next.amount)}</button>}
              <button onClick={() => setDetailId(null)} style={{ width: 30, height: 30, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer", fontSize: 16 }}>×</button>
            </div>
            <div style={{ overflow: "auto" }}>
              {detailQuery.data && (
                <AssetOpsPanel
                  asset={detailQuery.data.item}
                  events={detailQuery.data.events ?? []}
                  accounts={accountsQuery.data?.items ?? []}
                  onDone={() => { void qc.invalidateQueries({ queryKey: ["asset-detail", detailId] }); void qc.invalidateQueries({ queryKey: ["assets"] }); }}
                />
              )}
              <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr><th style={th}>Kỳ</th><th style={th}>Ngày ghi sổ</th><th style={{ ...th, textAlign: "right" }}>Mức khấu hao</th></tr></thead>
                <tbody>
                  {detailQuery.data?.entries.length === 0 && <tr><td colSpan={3} style={{ padding: 20, textAlign: "center", color: "var(--tk-faint)" }}>Chưa khấu hao kỳ nào.</td></tr>}
                  {detailQuery.data?.entries.map((e) => (
                    <tr key={e.id} className="tk-row">
                      <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)" }}>Kỳ {e.period_no}</td>
                      <td style={{ ...td, color: "var(--tk-muted)" }}>{formatDateVN(e.posting_date)}</td>
                      <td style={tdNum}>{fmt(e.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                {detailQuery.data && (
                  <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                    <td style={{ ...td, fontWeight: 700 }} colSpan={2}>Khấu hao lũy kế · Giá trị còn lại</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{fmt(detailQuery.data.item.depreciated_amount)} · <span style={{ color: "var(--tk-primary)" }}>{fmt(detailQuery.data.residual)}</span></td>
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

/** Panel nghiệp vụ TSCĐ mở rộng (doc 49 §7): Điều chuyển · Đánh giá lại · Kiểm kê + lịch sử. */
const EVENT_LABEL: Record<string, string> = { transfer: "Điều chuyển", revalue: "Đánh giá lại", stocktake: "Kiểm kê", disposal: "Thanh lý" };
function AssetOpsPanel({ asset, events, accounts, onDone }: { asset: AssetRow; events: AssetEvent[]; accounts: Account[]; onDone: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [op, setOp] = useState<null | "transfer" | "revalue" | "stocktake">(null);
  const [busy, setBusy] = useState(false);
  const [dept, setDept] = useState(asset.department_id ?? "");
  const [newCost, setNewCost] = useState(String(asset.cost));
  const [revalAcc, setRevalAcc] = useState("");
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const deptsQ = useQuery({ queryKey: ["departments", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/departments", { status: "active", limit: 500 }) });
  const depts = deptsQ.data?.items ?? [];
  const details = accounts.filter((a) => Number(a.is_group) === 0 && !a.deleted_at);
  const disposed = asset.status === "disposed";
  const lb: React.CSSProperties = { fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", display: "block", marginBottom: 3 };
  const inp: React.CSSProperties = { height: 30, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 6, padding: "0 8px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  const toI = (s: string) => Math.round(Number(String(s).replace(/[^\d]/g, "")) || 0);

  async function run() {
    setBusy(true);
    try {
      if (op === "transfer") await api.post(`/assets/${asset.id}/transfer`, { department_id: dept || null, event_date: date, note: note || null });
      else if (op === "revalue") { if (!revalAcc) { setBusy(false); return toast.error("Chọn TK chênh lệch đánh giá lại (412)."); } await api.post(`/assets/${asset.id}/revalue`, { new_cost: toI(newCost), revaluation_account_id: revalAcc, posting_date: date, note: note || null }); }
      else if (op === "stocktake") await api.post(`/assets/${asset.id}/stocktake`, { event_date: date, found: true, note: note || null });
      toast.success("Đã ghi nhận nghiệp vụ."); setOp(null); setNote(""); onDone();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không thực hiện được nghiệp vụ.")); } finally { setBusy(false); }
  }

  return (
    <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={() => setOp(op === "transfer" ? null : "transfer")} disabled={disposed} style={opBtn(op === "transfer")}>⇄ Điều chuyển</button>
        <button onClick={() => setOp(op === "revalue" ? null : "revalue")} disabled={disposed} style={opBtn(op === "revalue")}>≈ Đánh giá lại</button>
        <button onClick={() => setOp(op === "stocktake" ? null : "stocktake")} disabled={disposed} style={opBtn(op === "stocktake")}>☑ Kiểm kê</button>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: "11.5px", color: "var(--tk-faint)", alignSelf: "center" }}>Nguyên giá {fmt(asset.cost)}{asset.revalued_amount ? ` · ĐGL lũy kế ${fmt(asset.revalued_amount)}` : ""}</span>
      </div>

      {op && (
        <div style={{ marginTop: 10, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, alignItems: "end" }}>
          {op === "transfer" && <div><label style={lb}>Bộ phận sử dụng</label><select value={dept} onChange={(e) => setDept(e.target.value)} style={inp}><option value="">— Không —</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}</select></div>}
          {op === "revalue" && <>
            <div><label style={lb}>Nguyên giá mới</label><input value={newCost} onChange={(e) => setNewCost(e.target.value)} style={{ ...inp, textAlign: "right" }} /></div>
            <div><label style={lb}>TK chênh lệch ĐGL (412)</label><select value={revalAcc} onChange={(e) => setRevalAcc(e.target.value)} style={inp}><option value="">— Chọn —</option>{details.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
          </>}
          <div><label style={lb}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inp} /></div>
          <div style={{ gridColumn: op === "revalue" ? "span 1" : "span 1" }}><label style={lb}>Ghi chú</label><input value={note} onChange={(e) => setNote(e.target.value)} style={inp} /></div>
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
              <span style={{ minWidth: 84, fontWeight: 600, color: "var(--tk-text)" }}>{EVENT_LABEL[ev.event_type] ?? ev.event_type}</span>
              <span style={{ minWidth: 84, fontVariantNumeric: "tabular-nums" }}>{ev.event_date ? formatDateVN(ev.event_date) : "—"}</span>
              <span>{ev.amount != null ? `${ev.amount > 0 ? "+" : ""}${fmt(ev.amount)} đ` : ""}{ev.note ? ` · ${ev.note}` : ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
function opBtn(active: boolean): React.CSSProperties {
  return { height: 30, padding: "0 12px", border: `1px solid ${active ? "var(--tk-primary)" : "var(--tk-border)"}`, borderRadius: 7, background: active ? "var(--tk-primary-soft)" : "var(--tk-surface)", color: active ? "var(--tk-primary)" : "var(--tk-text)", fontSize: "12px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
}

/** Form ghi tăng TSCĐ. */
function RegisterForm({ accounts, onClose, onDone }: { accounts: Account[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState("");
  const [cost, setCost] = useState("");
  const [years, setYears] = useState("3");
  const [startDate, setStartDate] = useState(todayIso());
  const [expenseAcc, setExpenseAcc] = useState("");
  const [sourceAcc, setSourceAcc] = useState("");
  const [busy, setBusy] = useState(false);
  const toInt = (s: string) => Math.round(Number(String(s).replace(/[^\d]/g, "")) || 0);

  async function submit() {
    if (!name.trim()) return toast.error("Chưa nhập tên TSCĐ.");
    if (toInt(cost) <= 0) return toast.error("Nguyên giá phải > 0.");
    if (!expenseAcc) return toast.error("Chưa chọn TK chi phí khấu hao.");
    if (!sourceAcc) return toast.error("Chưa chọn TK nguồn.");
    const months = Math.max(1, Math.round(Number(years) * 12) || 0);
    setBusy(true);
    try {
      await api.post("/assets", {
        name: name.trim(), cost: toInt(cost), useful_life_months: months,
        start_date: startDate, expense_account_id: expenseAcc, source_account_id: sourceAcc,
      });
      toast.success("Đã ghi tăng TSCĐ (Nợ 211 / Có nguồn).");
      onDone();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không ghi tăng được.")); } finally { setBusy(false); }
  }

  const label: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
  const input: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={onClose}>
      <div style={{ width: "min(560px, 94vw)", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Ghi tăng tài sản cố định</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={{ gridColumn: "span 2" }}><label style={label}>Tên TSCĐ *</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Máy tính xách tay Dell" style={input} /></div>
          <div><label style={label}>Nguyên giá *</label><input value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0" style={{ ...input, textAlign: "right", fontVariantNumeric: "tabular-nums" }} /></div>
          <div><label style={label}>Thời gian khấu hao (năm)</label><input value={years} onChange={(e) => setYears(e.target.value)} style={input} /></div>
          <div><label style={label}>Ngày bắt đầu khấu hao</label><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} style={input} /></div>
          <div><label style={label}>TK chi phí (6274/6424/6414) *</label><select value={expenseAcc} onChange={(e) => setExpenseAcc(e.target.value)} style={input}><option value="">— Chọn —</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
          <div style={{ gridColumn: "span 2" }}><label style={label}>TK nguồn (111/112/331) *</label><select value={sourceAcc} onChange={(e) => setSourceAcc(e.target.value)} style={input}><option value="">— Chọn —</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
        </div>
        <div style={{ marginTop: 10, fontSize: "11px", color: "var(--tk-faint)" }}>Ghi tăng: Nợ 211 / Có TK nguồn = nguyên giá. Mỗi kỳ khấu hao: Nợ TK chi phí / Có 214.</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} style={{ height: 36, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
          <button disabled={busy} onClick={() => void submit()} style={{ height: 36, padding: "0 18px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Ghi tăng</button>
        </div>
      </div>
    </div>
  );
}
