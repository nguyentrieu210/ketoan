import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, todayIso, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Kho (156) — tồn kho + nhập/xuất + thẻ kho. Bình quân gia quyền liên hoàn.
 *   GET/POST /inventory/items · POST /inventory/receipt|issue · GET /inventory/ledger
 * ========================================================================== */

type Item = { id: string; code: string | null; name: string; unit: string | null; qty_on_hand: number; value_on_hand: number; avg_cost: number; sale_price?: number | null; item_type?: string | null; min_stock?: number | null };
type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };
type Move = { id: string; move_type: string; posting_date: string; qty: number; unit_cost: number; value: number; qty_after: number; value_after: number; description: string | null };

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const fmtQty = (n: number): string => (Number(n) || 0).toLocaleString("vi-VN", { maximumFractionDigits: 3 });

export default function KhoPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [modal, setModal] = useState<null | "item" | "receipt" | "issue">(null);
  const [ledgerItem, setLedgerItem] = useState<Item | null>(null);

  const itemsQuery = useQuery({
    queryKey: ["inv-items", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: Item[]; totals: { qty: number; value: number } }>("/inventory/items"),
  });
  const accountsQuery = useQuery({
    queryKey: ["accounts-flat", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Account[] }>("/accounts", { limit: 1000 }),
  });
  const accounts = useMemo(() => (accountsQuery.data?.items ?? []).filter((a) => a.is_group === 0 && a.status === "active" && !a.deleted_at), [accountsQuery.data]);
  const items = itemsQuery.data?.items ?? [];
  const refresh = () => void qc.invalidateQueries({ queryKey: ["inv-items", currentId] });

  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const btn = (bg: string, fg: string): React.CSSProperties => ({ height: 32, padding: "0 13px", border: bg === "var(--tk-primary)" ? "none" : "1px solid var(--tk-border)", borderRadius: 7, background: bg, color: fg, fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" });

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1280, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Kho hàng hóa</h2>
          <div style={{ flex: 1 }} />
          <button onClick={() => setModal("item")} style={btn("var(--tk-surface)", "var(--tk-text)")}>+ Tạo hàng hóa</button>
          <button onClick={() => setModal("receipt")} style={btn("var(--tk-surface)", "var(--tk-success)")}>↓ Nhập kho</button>
          <button onClick={() => setModal("issue")} style={btn("var(--tk-primary)", "#fff")}>↑ Xuất kho</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,320px))", gap: 14, marginTop: 14 }}>
          <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 16px", boxShadow: "var(--tk-shadow)" }}>
            <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-muted)" }}>Số mặt hàng</span>
            <div style={{ fontSize: 20, fontWeight: 600, marginTop: 4 }}>{items.length}</div>
          </div>
          <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 16px", boxShadow: "var(--tk-shadow)" }}>
            <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-muted)" }}>Tổng giá trị tồn kho (TK 156)</span>
            <div style={{ fontSize: 20, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums", marginTop: 4 }}>{fmt(itemsQuery.data?.totals.value ?? 0)}</div>
          </div>
        </div>

        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 340px)" }}>
            <table style={{ width: "100%", minWidth: 860, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={th}>Mã</th><th style={th}>Tên hàng hóa</th><th style={th}>ĐVT</th>
                <th style={{ ...th, textAlign: "right" }}>Giá bán</th>
                <th style={{ ...th, textAlign: "right" }}>Tồn SL</th><th style={{ ...th, textAlign: "right" }}>Đơn giá BQ</th><th style={{ ...th, textAlign: "right" }}>Giá trị tồn</th>
              </tr></thead>
              <tbody>
                {itemsQuery.isLoading && <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {items.length === 0 && !itemsQuery.isLoading && <tr><td colSpan={7} style={{ padding: 30, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Chưa có hàng hóa</div><button onClick={() => setModal("item")} style={{ marginTop: 10, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ Tạo hàng hóa</button></td></tr>}
                {items.map((r) => {
                  const below = r.min_stock != null && r.qty_on_hand < r.min_stock;
                  return (
                  <tr key={r.id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => setLedgerItem(r)}>
                    <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)" }}>{r.code ?? "—"}</td>
                    <td style={{ ...td, fontWeight: 500 }}>{r.name}{r.item_type === "service" && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 600, color: "var(--tk-muted)", border: "1px solid var(--tk-border)", borderRadius: 4, padding: "0 5px" }}>DV</span>}</td>
                    <td style={{ ...td, color: "var(--tk-muted)" }}>{r.unit ?? "—"}</td>
                    <td style={tdNum}>{r.sale_price ? fmt(r.sale_price) : "—"}</td>
                    <td style={{ ...tdNum, fontWeight: 600, color: below ? "var(--tk-warning)" : undefined }} title={below ? "Dưới tồn tối thiểu" : undefined}>{fmtQty(r.qty_on_hand)}{below && " ⚠"}</td>
                    <td style={tdNum}>{fmt(r.avg_cost)}</td>
                    <td style={{ ...tdNum, fontWeight: 600, color: "var(--tk-primary)" }}>{fmt(r.value_on_hand)}</td>
                  </tr>
                  );
                })}
              </tbody>
              {items.length > 0 && (
                <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                  <td style={{ ...td, fontWeight: 700 }} colSpan={5}>Tổng giá trị tồn kho</td>
                  <td style={{ ...tdNum, fontWeight: 700, color: "var(--tk-primary)" }}>{fmt(itemsQuery.data?.totals.value ?? 0)}</td>
                </tr></tfoot>
              )}
            </table>
          </div>
          <div style={{ padding: "8px 14px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "11.5px", color: "var(--tk-faint)" }}>Bấm 1 hàng hóa để xem thẻ kho (nhập/xuất/tồn). Giá xuất tính theo bình quân gia quyền liên hoàn.</div>
        </div>
      </div>

      {modal === "item" && <ItemForm onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}
      {modal === "receipt" && <ReceiptForm items={items} accounts={accounts} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}
      {modal === "issue" && <IssueForm items={items} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}

      {ledgerItem && <LedgerModal item={ledgerItem} onClose={() => setLedgerItem(null)} />}
    </div>
  );
}

const labelS: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
const inputS: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
function Overlay({ children, onClose, w = 520 }: { children: React.ReactNode; onClose: () => void; w?: number }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={onClose}>
      <div style={{ width: `min(${w}px, 94vw)`, maxHeight: "88vh", overflow: "auto", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>{children}</div>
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
const toInt = (s: string) => Math.round(Number(String(s).replace(/[^\d]/g, "")) || 0);
const toNum = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;

const ITEM_TYPES = [
  { value: "goods", label: "Hàng hóa" }, { value: "material", label: "Nguyên vật liệu" },
  { value: "tool", label: "Công cụ dụng cụ" }, { value: "finished", label: "Thành phẩm" },
  { value: "service", label: "Dịch vụ" }, { value: "combo", label: "Combo" },
];
const VAT_RATES = [
  { value: "", label: "—" }, { value: "0", label: "0%" }, { value: "5", label: "5%" },
  { value: "8", label: "8%" }, { value: "10", label: "10%" }, { value: "kct", label: "Không chịu thuế" },
];

function ItemForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [code, setCode] = useState(""); const [name, setName] = useState(""); const [unit, setUnit] = useState(""); const [busy, setBusy] = useState(false);
  const [itemType, setItemType] = useState("goods"); const [groupId, setGroupId] = useState(""); const [salePrice, setSalePrice] = useState("");
  const [vatRate, setVatRate] = useState(""); const [minStock, setMinStock] = useState(""); const [spec, setSpec] = useState("");
  // Gợi ý ĐVT từ danh mục /units (đợt Danh mục 2) — datalist: vẫn cho gõ tự do, lưu text như cũ (non-destructive).
  const unitsQuery = useQuery({
    queryKey: ["units", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/units", { status: "active", limit: 500 }),
  });
  const units = unitsQuery.data?.items ?? [];
  const groupsQuery = useQuery({
    queryKey: ["item-groups", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/item-groups", { status: "active", limit: 500 }),
  });
  const groups = groupsQuery.data?.items ?? [];
  const isService = itemType === "service";
  async function submit() {
    if (!name.trim()) return toast.error("Chưa nhập tên hàng.");
    setBusy(true);
    try {
      await api.post("/inventory/items", {
        code: code.trim() || null, name: name.trim(), unit: unit.trim() || null,
        item_type: itemType, group_id: groupId || null,
        sale_price: toInt(salePrice) || null, vat_rate: vatRate || null,
        min_stock: toNum(minStock) || null, specification: spec.trim() || null,
        track_inventory: isService ? 0 : 1,
      });
      toast.success("Đã tạo hàng hóa."); onDone();
    }
    catch (e) { toast.error(voucherErrorMessage(e, "Không tạo được.")); } finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose} w={560}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Tạo hàng hóa / vật tư</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div><label style={labelS}>Mã hàng</label><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: HH001" style={inputS} /></div>
        <div>
          <label style={labelS}>Đơn vị tính</label>
          <input list="kho-units" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="cái, kg, m…" style={inputS} />
          <datalist id="kho-units">{units.map((u) => <option key={u.id} value={u.code}>{u.name}</option>)}</datalist>
        </div>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>Tên hàng hóa *</label><input value={name} onChange={(e) => setName(e.target.value)} style={inputS} /></div>
        <div>
          <label style={labelS}>Tính chất</label>
          <select value={itemType} onChange={(e) => setItemType(e.target.value)} style={inputS}>{ITEM_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
        </div>
        <div>
          <label style={labelS}>Nhóm hàng</label>
          <select value={groupId} onChange={(e) => setGroupId(e.target.value)} style={inputS}><option value="">— Không —</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.code} - {g.name}</option>)}</select>
        </div>
        <div><label style={labelS}>Đơn giá bán</label><input value={salePrice} onChange={(e) => setSalePrice(e.target.value)} placeholder="0" style={{ ...inputS, textAlign: "right", fontVariantNumeric: "tabular-nums" }} /></div>
        <div>
          <label style={labelS}>Thuế GTGT</label>
          <select value={vatRate} onChange={(e) => setVatRate(e.target.value)} style={inputS}>{VAT_RATES.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</select>
        </div>
        {!isService && <div><label style={labelS}>Tồn tối thiểu</label><input value={minStock} onChange={(e) => setMinStock(e.target.value)} placeholder="0" style={{ ...inputS, textAlign: "right", fontVariantNumeric: "tabular-nums" }} /></div>}
        <div style={{ gridColumn: isService ? "span 2" : "auto" }}><label style={labelS}>Quy cách / mô tả</label><input value={spec} onChange={(e) => setSpec(e.target.value)} style={inputS} /></div>
      </div>
      <div style={{ marginTop: 8, fontSize: "11px", color: "var(--tk-faint)" }}>Mặc định TK kho 156, giá vốn 632. Dịch vụ không theo dõi tồn kho. ĐVT/Nhóm gợi ý từ Danh mục.</div>
      <Footer onClose={onClose} onSubmit={submit} busy={busy} label="Tạo" />
    </Overlay>
  );
}

type Warehouse = { id: string; code: string; name: string };
type WhStock = { warehouse_id: string; warehouse_code: string | null; warehouse_name: string | null; qty_on_hand: number; value_on_hand: number };

function useWarehouses() {
  const currentId = useCompanyStore((s) => s.currentId);
  const q = useQuery({
    queryKey: ["warehouses", currentId], enabled: !!currentId, retry: false, staleTime: 60_000,
    queryFn: () => api.get<{ items: Warehouse[] }>("/warehouses", { status: "active", limit: 500 }),
  });
  return q.data?.items ?? [];
}

function ReceiptForm({ items, accounts, onClose, onDone }: { items: Item[]; accounts: Account[]; onClose: () => void; onDone: () => void }) {
  const [itemId, setItemId] = useState(""); const [qty, setQty] = useState(""); const [price, setPrice] = useState("");
  const [date, setDate] = useState(todayIso()); const [source, setSource] = useState(""); const [warehouse, setWarehouse] = useState(""); const [busy, setBusy] = useState(false);
  const warehouses = useWarehouses();
  const value = toNum(qty) * toInt(price);
  async function submit() {
    if (!itemId) return toast.error("Chưa chọn hàng hóa.");
    if (toNum(qty) <= 0) return toast.error("Số lượng > 0.");
    if (toInt(price) <= 0) return toast.error("Đơn giá > 0.");
    if (!source) return toast.error("Chưa chọn TK nguồn.");
    setBusy(true);
    try { await api.post("/inventory/receipt", { item_id: itemId, posting_date: date, qty: toNum(qty), unit_cost: toInt(price), source_account_id: source, warehouse_id: warehouse || null }); toast.success("Đã nhập kho (Nợ 156 / Có nguồn)."); onDone(); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không nhập kho được.")); } finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Nhập kho</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>Hàng hóa *</label><select value={itemId} onChange={(e) => setItemId(e.target.value)} style={inputS}><option value="">— Chọn —</option>{items.map((i) => <option key={i.id} value={i.id}>{i.code ? i.code + " - " : ""}{i.name} (tồn {fmtQty(i.qty_on_hand)})</option>)}</select></div>
        <div><label style={labelS}>Số lượng *</label><input value={qty} onChange={(e) => setQty(e.target.value)} style={{ ...inputS, textAlign: "right" }} /></div>
        <div><label style={labelS}>Đơn giá nhập *</label><input value={price} onChange={(e) => setPrice(e.target.value)} style={{ ...inputS, textAlign: "right" }} /></div>
        <div><label style={labelS}>Kho nhập</label><select value={warehouse} onChange={(e) => setWarehouse(e.target.value)} style={inputS}><option value="">— Kho mặc định —</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} - {w.name}</option>)}</select></div>
        <div><label style={labelS}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputS} /></div>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>TK nguồn (331/111/112) *</label><select value={source} onChange={(e) => setSource(e.target.value)} style={inputS}><option value="">— Chọn —</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
      </div>
      <div style={{ marginTop: 10, fontSize: "12px", color: "var(--tk-muted)" }}>Thành tiền: <b style={{ color: "var(--tk-success)" }}>{fmt(value)}</b> · Nợ 156 / Có nguồn.</div>
      <Footer onClose={onClose} onSubmit={submit} busy={busy} label="Nhập kho" />
    </Overlay>
  );
}

function IssueForm({ items, onClose, onDone }: { items: Item[]; onClose: () => void; onDone: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [itemId, setItemId] = useState(""); const [qty, setQty] = useState(""); const [date, setDate] = useState(todayIso()); const [warehouse, setWarehouse] = useState(""); const [busy, setBusy] = useState(false);
  const warehouses = useWarehouses();
  const item = items.find((i) => i.id === itemId);
  // Tồn theo từng kho của hàng đang chọn → xác định giá BQ + tồn kho chọn.
  const stockQuery = useQuery({
    queryKey: ["inv-stock", itemId, currentId], enabled: !!itemId && !!currentId, retry: false,
    queryFn: () => api.get<{ items: WhStock[] }>("/inventory/stock", { item_id: itemId }),
  });
  const whStocks = stockQuery.data?.items ?? [];
  const selectedWh = warehouse ? whStocks.find((s) => s.warehouse_id === warehouse) : whStocks[0];
  const whAvg = selectedWh && selectedWh.qty_on_hand > 0 ? Math.round(selectedWh.value_on_hand / selectedWh.qty_on_hand) : (item?.avg_cost ?? 0);
  const estValue = Math.round(whAvg * toNum(qty));
  async function submit() {
    if (!itemId) return toast.error("Chưa chọn hàng hóa.");
    if (toNum(qty) <= 0) return toast.error("Số lượng > 0.");
    setBusy(true);
    try { await api.post("/inventory/issue", { item_id: itemId, posting_date: date, qty: toNum(qty), warehouse_id: warehouse || null }); toast.success("Đã xuất kho (Nợ 632 / Có 156)."); onDone(); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không xuất kho được.")); } finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Xuất kho</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>Hàng hóa *</label><select value={itemId} onChange={(e) => { setItemId(e.target.value); setWarehouse(""); }} style={inputS}><option value="">— Chọn —</option>{items.map((i) => <option key={i.id} value={i.id}>{i.code ? i.code + " - " : ""}{i.name} (tồn {fmtQty(i.qty_on_hand)})</option>)}</select></div>
        <div><label style={labelS}>Kho xuất</label><select value={warehouse} onChange={(e) => setWarehouse(e.target.value)} style={inputS}><option value="">— Kho mặc định —</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} - {w.name}</option>)}</select></div>
        <div><label style={labelS}>Số lượng xuất *</label><input value={qty} onChange={(e) => setQty(e.target.value)} style={{ ...inputS, textAlign: "right" }} /></div>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputS} /></div>
      </div>
      {itemId && (
        <div style={{ marginTop: 8 }}>
          {whStocks.length > 0 && (
            <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginBottom: 4 }}>Tồn theo kho: {whStocks.map((s) => `${s.warehouse_code ?? "?"} ${fmtQty(s.qty_on_hand)}`).join(" · ")}</div>
          )}
          <div style={{ fontSize: "12px", color: "var(--tk-muted)" }}>Đơn giá BQ {selectedWh ? `(${selectedWh.warehouse_code})` : ""}: <b>{fmt(whAvg)}</b> · Giá vốn ước tính: <b style={{ color: "var(--tk-danger)" }}>{fmt(estValue)}</b> · Nợ 632 / Có 156.</div>
        </div>
      )}
      <Footer onClose={onClose} onSubmit={submit} busy={busy} label="Xuất kho" />
    </Overlay>
  );
}

function LedgerModal({ item, onClose }: { item: Item; onClose: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const q = useQuery({ queryKey: ["inv-ledger", item.id, currentId], enabled: !!currentId, queryFn: () => api.get<{ moves: Move[] }>("/inventory/ledger", { item_id: item.id }) });
  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 10px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "7px 10px", borderBottom: "1px solid var(--tk-border)", fontSize: "12px" };
  const tdN: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={onClose}>
      <div style={{ width: "min(860px, 95vw)", maxHeight: "88vh", display: "flex", flexDirection: "column", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", display: "flex", alignItems: "center" }}>
          <div><div style={{ fontSize: 15, fontWeight: 600 }}>Thẻ kho — {item.name}</div><div style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>Tồn: {fmtQty(item.qty_on_hand)} {item.unit ?? ""} · giá trị {fmt(item.value_on_hand)}</div></div>
          <div style={{ flex: 1 }} />
          <button onClick={onClose} style={{ width: 30, height: 30, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer", fontSize: 16 }}>×</button>
        </div>
        <div style={{ overflow: "auto" }}>
          <table style={{ width: "100%", minWidth: 720, borderCollapse: "separate", borderSpacing: 0 }}>
            <thead><tr>
              <th style={th}>Ngày</th><th style={th}>Loại</th><th style={{ ...th, textAlign: "right" }}>SL</th><th style={{ ...th, textAlign: "right" }}>Đơn giá</th>
              <th style={{ ...th, textAlign: "right" }}>Giá trị</th><th style={{ ...th, textAlign: "right" }}>Tồn SL</th><th style={{ ...th, textAlign: "right" }}>Tồn giá trị</th>
            </tr></thead>
            <tbody>
              {q.isLoading && <tr><td colSpan={7} style={{ padding: 20, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
              {q.data && q.data.moves.length === 0 && <tr><td colSpan={7} style={{ padding: 20, textAlign: "center", color: "var(--tk-faint)" }}>Chưa có phát sinh.</td></tr>}
              {q.data?.moves.map((m) => (
                <tr key={m.id} className="tk-row">
                  <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(m.posting_date)}</td>
                  <td style={td}><span style={{ color: m.move_type === "in" ? "var(--tk-success)" : "var(--tk-danger)", fontWeight: 600 }}>{m.move_type === "in" ? "Nhập" : "Xuất"}</span></td>
                  <td style={tdN}>{fmtQty(m.qty)}</td>
                  <td style={tdN}>{fmt(m.unit_cost)}</td>
                  <td style={tdN}>{fmt(m.value)}</td>
                  <td style={{ ...tdN, fontWeight: 600 }}>{fmtQty(m.qty_after)}</td>
                  <td style={{ ...tdN, fontWeight: 600, color: "var(--tk-primary)" }}>{fmt(m.value_after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
