import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, todayIso, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Giá thành sản phẩm — lệnh SX + tập hợp chi phí 154 + hoàn thành (nhập kho TP).
 *   GET/POST /costing/orders · GET /costing/orders/:id · POST /:id/cost · /:id/complete
 * ========================================================================== */

type Order = { id: string; code: string | null; product_item_id: string; product_name: string; product_unit: string | null; qty: number; start_date: string; total_cost: number; unit_cost: number; status: string; completion_date: string | null };
type Item = { id: string; code: string | null; name: string; unit: string | null; is_group?: number };
type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };
type Cost = { id: string; cost_date: string; cost_type: string; amount: number; description: string | null };

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const fmtQty = (n: number): string => (Number(n) || 0).toLocaleString("vi-VN", { maximumFractionDigits: 3 });
const CT_LABEL: Record<string, string> = { material: "NVL trực tiếp", labor: "Nhân công", overhead: "Chi phí SXC", other: "Khác" };
const ST: Record<string, { l: string; cl: string; bg: string }> = {
  open: { l: "Đang SX", cl: "var(--tk-primary)", bg: "var(--tk-primary-soft)" },
  completed: { l: "Hoàn thành", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  cancelled: { l: "Đã hủy", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
};
const toInt = (s: string) => Math.round(Number(String(s).replace(/[^\d]/g, "")) || 0);
const toNum = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;

export default function GiaThanhPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [showCreate, setShowCreate] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const listQuery = useQuery({ queryKey: ["prodorders", currentId], enabled: !!currentId, queryFn: () => api.get<{ items: Order[] }>("/costing/orders") });
  const items = listQuery.data?.items ?? [];

  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1180, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Giá thành sản phẩm</h2>
          <div style={{ flex: 1 }} />
          <button onClick={() => setShowCreate(true)} style={{ height: 32, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Lệnh sản xuất</button>
        </div>

        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 260px)" }}>
            <table style={{ width: "100%", minWidth: 860, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={th}>Thành phẩm</th><th style={th}>Bắt đầu</th>
                <th style={{ ...th, textAlign: "right" }}>Sản lượng</th><th style={{ ...th, textAlign: "right" }}>CP tập hợp (154)</th>
                <th style={{ ...th, textAlign: "right" }}>Giá thành đơn vị</th><th style={th}>Trạng thái</th>
              </tr></thead>
              <tbody>
                {listQuery.isLoading && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {items.length === 0 && !listQuery.isLoading && <tr><td colSpan={6} style={{ padding: 30, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Chưa có lệnh sản xuất</div><button onClick={() => setShowCreate(true)} style={{ marginTop: 10, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ Lệnh sản xuất</button></td></tr>}
                {items.map((r) => {
                  const st = ST[r.status] ?? ST.open;
                  return (
                    <tr key={r.id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => setOpenId(r.id)}>
                      <td style={{ ...td, fontWeight: 500 }}>{r.product_name}{r.code ? <span style={{ color: "var(--tk-faint)", marginLeft: 6, fontSize: "11.5px" }}>{r.code}</span> : null}</td>
                      <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(r.start_date)}</td>
                      <td style={tdNum}>{fmtQty(r.qty)} {r.product_unit ?? ""}</td>
                      <td style={{ ...tdNum, fontWeight: 600 }}>{fmt(r.total_cost)}</td>
                      <td style={{ ...tdNum, color: "var(--tk-primary)", fontWeight: 600 }}>{r.unit_cost ? fmt(r.unit_cost) : (r.qty > 0 ? fmt(Math.round(r.total_cost / r.qty)) : "")}</td>
                      <td style={td}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, background: st.bg, color: st.cl, fontSize: "11.5px", fontWeight: 600 }}><span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{st.l}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showCreate && <CreateForm onClose={() => setShowCreate(false)} onDone={(id) => { setShowCreate(false); void qc.invalidateQueries({ queryKey: ["prodorders", currentId] }); setOpenId(id); }} />}
      {openId && <OrderDetail orderId={openId} onClose={() => setOpenId(null)} onChange={() => void qc.invalidateQueries({ queryKey: ["prodorders", currentId] })} />}
    </div>
  );
}

const labelS: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
const inputS: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

function CreateForm({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const itemsQuery = useQuery({ queryKey: ["inv-items", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Item[] }>("/inventory/items") });
  const [product, setProduct] = useState(""); const [qty, setQty] = useState(""); const [date, setDate] = useState(todayIso()); const [busy, setBusy] = useState(false);
  async function submit() {
    if (!product) return toast.error("Chưa chọn thành phẩm.");
    if (toNum(qty) <= 0) return toast.error("Sản lượng > 0.");
    setBusy(true);
    try { const r = await api.post<{ item: { id: string } }>("/costing/orders", { product_item_id: product, qty: toNum(qty), start_date: date }); toast.success("Đã tạo lệnh sản xuất."); onDone(r.item.id); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không tạo được.")); } finally { setBusy(false); }
  }
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={onClose}>
      <div style={{ width: "min(480px, 94vw)", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Tạo lệnh sản xuất</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div style={{ gridColumn: "span 2" }}><label style={labelS}>Thành phẩm (hàng trong kho) *</label><select value={product} onChange={(e) => setProduct(e.target.value)} style={inputS}><option value="">— Chọn —</option>{(itemsQuery.data?.items ?? []).map((i) => <option key={i.id} value={i.id}>{i.code ? i.code + " - " : ""}{i.name}</option>)}</select>{(itemsQuery.data?.items ?? []).length === 0 && <div style={{ fontSize: "11px", color: "var(--tk-danger)", marginTop: 3 }}>Chưa có hàng hóa — tạo ở màn Kho trước.</div>}</div>
          <div><label style={labelS}>Sản lượng *</label><input value={qty} onChange={(e) => setQty(e.target.value)} style={{ ...inputS, textAlign: "right" }} /></div>
          <div><label style={labelS}>Ngày bắt đầu</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputS} /></div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} style={{ height: 36, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
          <button disabled={busy} onClick={() => void submit()} style={{ height: 36, padding: "0 18px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Tạo</button>
        </div>
      </div>
    </div>
  );
}

function OrderDetail({ orderId, onClose, onChange }: { orderId: string; onClose: () => void; onChange: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [ctype, setCtype] = useState("material"); const [amount, setAmount] = useState(""); const [src, setSrc] = useState(""); const [cdate, setCdate] = useState(todayIso());

  const q = useQuery({ queryKey: ["prodorder", orderId, currentId], enabled: !!currentId, queryFn: () => api.get<{ item: Order; costs: Cost[]; unit_cost_est: number }>(`/costing/orders/${orderId}`) });
  const accountsQuery = useQuery({ queryKey: ["accounts-flat", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Account[] }>("/accounts", { limit: 1000 }) });
  const accounts = useMemo(() => (accountsQuery.data?.items ?? []).filter((a) => a.is_group === 0 && a.status === "active" && !a.deleted_at), [accountsQuery.data]);
  const order = q.data?.item;
  const costs = q.data?.costs ?? [];
  const isOpen = order?.status === "open";
  const refresh = () => void qc.invalidateQueries({ queryKey: ["prodorder", orderId] });

  async function addCost() {
    if (toInt(amount) <= 0) return toast.error("Số tiền > 0.");
    if (!src) return toast.error("Chưa chọn TK nguồn chi phí.");
    setBusy(true);
    try { await api.post(`/costing/orders/${orderId}/cost`, { cost_date: cdate, cost_type: ctype, amount: toInt(amount), source_account_id: src }); setAmount(""); refresh(); onChange(); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không tập hợp được.")); } finally { setBusy(false); }
  }
  async function complete() {
    setBusy(true);
    try { const r = await api.post<{ unit_cost: number }>(`/costing/orders/${orderId}/complete`, { completion_date: todayIso() }); toast.success(`Đã hoàn thành. Giá thành đơn vị: ${fmt(r.unit_cost)} đ.`); refresh(); onChange(); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không hoàn thành được.")); } finally { setBusy(false); }
  }

  const th: React.CSSProperties = { padding: "7px 10px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap", position: "sticky", top: 0 };
  const td: React.CSSProperties = { padding: "7px 10px", borderBottom: "1px solid var(--tk-border)", fontSize: "12px" };
  const tdN: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const inS: React.CSSProperties = { height: 30, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 6, padding: "0 8px", fontSize: "12px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={onClose}>
      <div style={{ width: "min(860px, 96vw)", maxHeight: "90vh", display: "flex", flexDirection: "column", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", display: "flex", alignItems: "center", gap: 10 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Lệnh SX — {order?.product_name}</div>
            <div style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>SL {fmtQty(order?.qty ?? 0)} {order?.product_unit ?? ""} · CP tập hợp {fmt(order?.total_cost ?? 0)} · giá thành đơn vị ước tính {fmt(q.data?.unit_cost_est ?? 0)}</div>
          </div>
          <div style={{ flex: 1 }} />
          {isOpen && <button disabled={busy || (order?.total_cost ?? 0) <= 0} onClick={() => void complete()} style={{ height: 32, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy || (order?.total_cost ?? 0) <= 0 ? 0.6 : 1 }}>Hoàn thành → nhập kho</button>}
          {order?.status === "completed" && <span style={{ height: 24, display: "inline-flex", alignItems: "center", padding: "0 10px", borderRadius: 99, background: "var(--tk-success-soft)", color: "var(--tk-success)", fontSize: "12px", fontWeight: 600 }}>Giá thành ĐV: {fmt(order.unit_cost)}</span>}
          <button onClick={onClose} style={{ width: 32, height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer", fontSize: 16 }}>×</button>
        </div>

        <div style={{ overflow: "auto" }}>
          <table style={{ width: "100%", minWidth: 620, borderCollapse: "separate", borderSpacing: 0 }}>
            <thead><tr><th style={th}>Ngày</th><th style={th}>Loại chi phí</th><th style={th}>Diễn giải</th><th style={{ ...th, textAlign: "right" }}>Số tiền</th></tr></thead>
            <tbody>
              {costs.length === 0 && <tr><td colSpan={4} style={{ padding: 18, textAlign: "center", color: "var(--tk-faint)" }}>Chưa tập hợp chi phí.</td></tr>}
              {costs.map((k) => (
                <tr key={k.id} className="tk-row">
                  <td style={{ ...td, color: "var(--tk-muted)" }}>{formatDateVN(k.cost_date)}</td>
                  <td style={td}>{CT_LABEL[k.cost_type] ?? k.cost_type}</td>
                  <td style={{ ...td, color: "var(--tk-muted)" }}>{k.description ?? "—"}</td>
                  <td style={tdN}>{fmt(k.amount)}</td>
                </tr>
              ))}
            </tbody>
            {costs.length > 0 && <tfoot><tr style={{ background: "var(--tk-surface2)" }}><td style={{ ...td, fontWeight: 700 }} colSpan={3}>Tổng chi phí (154)</td><td style={{ ...tdN, fontWeight: 700, color: "var(--tk-primary)" }}>{fmt(order?.total_cost ?? 0)}</td></tr></tfoot>}
          </table>
        </div>

        {isOpen && (
          <div style={{ padding: "12px 16px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 130px" }}><label style={labelS}>Loại CP</label><select value={ctype} onChange={(e) => setCtype(e.target.value)} style={inS}><option value="material">NVL trực tiếp</option><option value="labor">Nhân công trực tiếp</option><option value="overhead">Chi phí SXC</option><option value="other">Khác</option></select></div>
            <div style={{ flex: "1 1 110px" }}><label style={labelS}>Số tiền</label><input value={amount} onChange={(e) => setAmount(e.target.value)} style={{ ...inS, textAlign: "right" }} /></div>
            <div style={{ flex: "2 1 170px" }}><label style={labelS}>TK nguồn (152/334/214…)</label><select value={src} onChange={(e) => setSrc(e.target.value)} style={inS}><option value="">— Chọn —</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
            <button disabled={busy} onClick={() => void addCost()} style={{ height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}>+ Tập hợp</button>
          </div>
        )}
      </div>
    </div>
  );
}
