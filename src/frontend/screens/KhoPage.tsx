import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, todayIso, voucherErrorMessage } from "@/shared/format";
import { Sheet } from "@/components/ui/sheet";
import { ItemFormDialog, ITEM_TYPE_META, itemTypeLabel } from "@/components/forms/ItemFormDialog";

/* ============================================================================
 * Kho (156) — tồn kho + nhập/xuất + thẻ kho. Bình quân gia quyền liên hoàn.
 *   GET/POST /inventory/items · POST /inventory/receipt|issue · GET /inventory/ledger
 * ========================================================================== */

type Item = { id: string; code: string | null; name: string; unit: string | null; qty_on_hand: number; value_on_hand: number; avg_cost: number; sale_price?: number | null; item_type?: string | null; min_stock?: number | null; vat_rate?: string | null; tax_reduction?: string | null; track_inventory?: number | null };
type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };
type Move = { id: string; move_type: string; posting_date: string; qty: number; unit_cost: number; value: number; qty_after: number; value_after: number; description: string | null };

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const fmtQty = (n: number): string => (Number(n) || 0).toLocaleString("vi-VN", { maximumFractionDigits: 3 });
const taxRedBadge = (v?: string | null): string | null => (v === "reduce_vat_8" ? "GTGT 8%" : v === "reduce_8" ? "Giảm 20%" : null);

export default function KhoPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [modal, setModal] = useState<null | "receipt" | "issue" | "transfer" | "stocktake" | "assemble">(null);
  const [ledgerItem, setLedgerItem] = useState<Item | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [itemForm, setItemForm] = useState<null | { mode: "create" | "edit"; itemId?: string; type: string }>(null);
  const [stockFilter, setStockFilter] = useState<"all" | "low" | "out">("all");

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
  // Cảnh báo tồn (chỉ hàng theo dõi kho — bỏ dịch vụ/combo).
  const tracks = (r: Item) => r.item_type !== "service" && r.item_type !== "combo";
  const isLow = (r: Item) => tracks(r) && r.min_stock != null && r.qty_on_hand > 0 && r.qty_on_hand < r.min_stock;
  const isOut = (r: Item) => tracks(r) && r.qty_on_hand <= 0;
  const lowCount = items.filter(isLow).length;
  const outCount = items.filter(isOut).length;
  const visibleItems = items.filter((r) => stockFilter === "all" ? true : stockFilter === "low" ? isLow(r) : isOut(r));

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
          <button onClick={() => setPickerOpen(true)} style={btn("var(--tk-surface)", "var(--tk-text)")}>+ Thêm</button>
          <button onClick={() => setModal("receipt")} style={btn("var(--tk-surface)", "var(--tk-success)")}>↓ Nhập kho</button>
          <button onClick={() => setModal("issue")} style={btn("var(--tk-primary)", "#fff")}>↑ Xuất kho</button>
          <button onClick={() => setModal("transfer")} style={btn("var(--tk-surface)", "var(--tk-text)")}>⇄ Chuyển kho</button>
          <button onClick={() => setModal("stocktake")} style={btn("var(--tk-surface)", "var(--tk-text)")}>☑ Kiểm kê</button>
          <button onClick={() => setModal("assemble")} style={btn("var(--tk-surface)", "var(--tk-text)")}>⚙ Lắp ráp</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 14, marginTop: 14 }}>
          <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 16px", boxShadow: "var(--tk-shadow)" }}>
            <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-muted)" }}>Số mặt hàng</span>
            <div style={{ fontSize: 20, fontWeight: 600, marginTop: 4 }}>{items.length}</div>
          </div>
          <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 16px", boxShadow: "var(--tk-shadow)" }}>
            <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-muted)" }}>Tổng giá trị tồn kho (TK 156)</span>
            <div style={{ fontSize: 20, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums", marginTop: 4 }}>{fmt(itemsQuery.data?.totals.value ?? 0)}</div>
          </div>
          <button onClick={() => setStockFilter((s) => (s === "low" ? "all" : "low"))} style={{ textAlign: "left", cursor: "pointer", fontFamily: "inherit", background: stockFilter === "low" ? "var(--tk-warning-soft, rgba(245,158,11,.12))" : "var(--tk-surface)", border: `1px solid ${stockFilter === "low" ? "var(--tk-warning)" : "var(--tk-border)"}`, borderRadius: 10, padding: "12px 16px", boxShadow: "var(--tk-shadow)" }}>
            <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-warning)" }}>Hàng hóa sắp hết</span>
            <div style={{ fontSize: 20, fontWeight: 700, color: "var(--tk-warning)", marginTop: 4 }}>{lowCount}</div>
          </button>
          <button onClick={() => setStockFilter((s) => (s === "out" ? "all" : "out"))} style={{ textAlign: "left", cursor: "pointer", fontFamily: "inherit", background: stockFilter === "out" ? "var(--tk-danger-soft, rgba(239,68,68,.12))" : "var(--tk-surface)", border: `1px solid ${stockFilter === "out" ? "var(--tk-danger)" : "var(--tk-border)"}`, borderRadius: 10, padding: "12px 16px", boxShadow: "var(--tk-shadow)" }}>
            <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-danger)" }}>Hàng hóa hết hàng</span>
            <div style={{ fontSize: 20, fontWeight: 700, color: "var(--tk-danger)", marginTop: 4 }}>{outCount}</div>
          </button>
        </div>

        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 340px)" }}>
            <table style={{ width: "100%", minWidth: 860, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={th}>Mã</th><th style={th}>Tên hàng hóa</th><th style={th}>Tính chất</th><th style={th}>ĐVT</th><th style={th}>Giảm thuế</th>
                <th style={{ ...th, textAlign: "right" }}>Giá bán</th>
                <th style={{ ...th, textAlign: "right" }}>Tồn SL</th><th style={{ ...th, textAlign: "right" }}>Đơn giá BQ</th><th style={{ ...th, textAlign: "right" }}>Giá trị tồn</th>
                <th style={{ ...th, width: 70, textAlign: "center" }}>Chức năng</th>
              </tr></thead>
              <tbody>
                {itemsQuery.isLoading && <tr><td colSpan={10} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {visibleItems.length === 0 && !itemsQuery.isLoading && <tr><td colSpan={10} style={{ padding: 30, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>{stockFilter === "all" ? "Chưa có hàng hóa" : "Không có hàng hóa phù hợp bộ lọc"}</div>{stockFilter === "all" ? <button onClick={() => setPickerOpen(true)} style={{ marginTop: 10, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ Thêm hàng hóa</button> : <button onClick={() => setStockFilter("all")} style={{ marginTop: 10, height: 30, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>Bỏ lọc</button>}</td></tr>}
                {visibleItems.map((r) => {
                  const below = isLow(r);
                  const redBadge = taxRedBadge(r.tax_reduction);
                  return (
                  <tr key={r.id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => setLedgerItem(r)}>
                    <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)" }}>{r.code ?? "—"}</td>
                    <td style={{ ...td, fontWeight: 500 }}>{r.name}</td>
                    <td style={{ ...td, color: "var(--tk-muted)" }}>{itemTypeLabel(r.item_type)}</td>
                    <td style={{ ...td, color: "var(--tk-muted)" }}>{r.unit ?? "—"}</td>
                    <td style={td}>{redBadge ? <span style={{ fontSize: 10, fontWeight: 600, color: "var(--tk-success)", background: "var(--tk-success-soft)", borderRadius: 4, padding: "1px 6px" }}>{redBadge}</span> : "—"}</td>
                    <td style={tdNum}>{r.sale_price ? fmt(r.sale_price) : "—"}</td>
                    <td style={{ ...tdNum, fontWeight: 600, color: isOut(r) ? "var(--tk-danger)" : below ? "var(--tk-warning)" : undefined }} title={isOut(r) ? "Hết hàng" : below ? "Dưới tồn tối thiểu" : undefined}>{fmtQty(r.qty_on_hand)}{isOut(r) ? " ⛔" : below ? " ⚠" : ""}</td>
                    <td style={tdNum}>{fmt(r.avg_cost)}</td>
                    <td style={{ ...tdNum, fontWeight: 600, color: "var(--tk-primary)" }}>{fmt(r.value_on_hand)}</td>
                    <td style={{ ...td, textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => setItemForm({ mode: "edit", itemId: r.id, type: r.item_type ?? "goods" })} title="Sửa" style={{ width: 28, height: 28, border: "none", borderRadius: 6, background: "transparent", color: "var(--tk-muted)", cursor: "pointer" }}>
                        <svg viewBox="0 0 20 20" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M12.5 4.5l3 3M4 16l1-3.5 8-8 3 3-8 8L4 16z" /></svg>
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
              {visibleItems.length > 0 && (
                <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                  <td style={{ ...td, fontWeight: 700 }} colSpan={8}>Tổng giá trị tồn kho</td>
                  <td style={{ ...tdNum, fontWeight: 700, color: "var(--tk-primary)" }}>{fmt(itemsQuery.data?.totals.value ?? 0)}</td>
                  <td style={td} />
                </tr></tfoot>
              )}
            </table>
          </div>
          <div style={{ padding: "8px 14px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "11.5px", color: "var(--tk-faint)" }}>Bấm 1 hàng hóa để xem thẻ kho (nhập/xuất/tồn). Giá xuất tính theo bình quân gia quyền liên hoàn.</div>
        </div>
      </div>

      {modal === "receipt" && <ReceiptForm items={items} accounts={accounts} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}
      {modal === "issue" && <IssueForm items={items} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}
      {modal === "transfer" && <TransferForm items={items} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}
      {modal === "stocktake" && <StocktakeForm items={items} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}
      {modal === "assemble" && <AssembleForm items={items} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}

      {pickerOpen && <ItemTypePicker onPick={(type) => { setPickerOpen(false); setItemForm({ mode: "create", type }); }} onClose={() => setPickerOpen(false)} />}

      <Sheet open={!!itemForm} onOpenChange={(o) => { if (!o) setItemForm(null); }}>
        {itemForm && (
          <ItemFormDialog
            mode={itemForm.mode}
            itemId={itemForm.itemId}
            initialType={itemForm.type}
            onBackToPicker={itemForm.mode === "create" ? () => { setItemForm(null); setPickerOpen(true); } : undefined}
            onClose={() => setItemForm(null)}
            onSaved={(addNew) => { refresh(); if (!addNew) setItemForm(null); }}
          />
        )}
      </Sheet>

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

/** Picker "Chọn tính chất hàng hóa dịch vụ" (6 lựa chọn) — mở trước khi vào ItemFormDialog. */
function ItemTypePicker({ onPick, onClose }: { onPick: (type: string) => void; onClose: () => void }) {
  return (
    <Overlay onClose={onClose} w={640}>
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Chọn tính chất hàng hóa, dịch vụ</div>
      <div style={{ fontSize: "12px", color: "var(--tk-faint)", marginBottom: 14 }}>Chọn loại để mở form khai báo phù hợp.</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {ITEM_TYPE_META.map((t) => (
          <button key={t.value} onClick={() => onPick(t.value)} style={{ textAlign: "left", cursor: "pointer", fontFamily: "inherit", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 14px", background: "var(--tk-surface)", display: "flex", flexDirection: "column", gap: 3 }} className="tk-hv2">
            <span style={{ fontSize: "13.5px", fontWeight: 700, color: "var(--tk-primary)" }}>{t.label}</span>
            <span style={{ fontSize: "11.5px", color: "var(--tk-muted)", lineHeight: 1.4 }}>{t.desc}</span>
          </button>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
        <button onClick={onClose} style={{ height: 34, padding: "0 16px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
      </div>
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

/** Chuyển kho (doc 49 §5) — dời SL + giá trị BQGQ từ kho A → kho B. */
function TransferForm({ items, onClose, onDone }: { items: Item[]; onClose: () => void; onDone: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [itemId, setItemId] = useState(""); const [fromWh, setFromWh] = useState(""); const [toWh, setToWh] = useState("");
  const [qty, setQty] = useState(""); const [date, setDate] = useState(todayIso()); const [busy, setBusy] = useState(false);
  const warehouses = useWarehouses();
  const stockQuery = useQuery({
    queryKey: ["inv-stock", itemId, currentId], enabled: !!itemId && !!currentId, retry: false,
    queryFn: () => api.get<{ items: WhStock[] }>("/inventory/stock", { item_id: itemId }),
  });
  const whStocks = stockQuery.data?.items ?? [];
  async function submit() {
    if (!itemId) return toast.error("Chưa chọn hàng hóa.");
    if (!fromWh || !toWh) return toast.error("Chọn đủ kho nguồn và kho đích.");
    if (fromWh === toWh) return toast.error("Kho nguồn và kho đích phải khác nhau.");
    if (toNum(qty) <= 0) return toast.error("Số lượng > 0.");
    setBusy(true);
    try {
      const res = await api.post<{ posted: boolean }>("/inventory/transfer", { item_id: itemId, from_warehouse_id: fromWh, to_warehouse_id: toWh, posting_date: date, qty: toNum(qty) });
      toast.success(res.posted ? "Đã chuyển kho (Nợ TK kho đích / Có TK kho nguồn)." : "Đã chuyển kho (cùng TK kho, không hạch toán).");
      onDone();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không chuyển kho được.")); } finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Chuyển kho</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div style={{ gridColumn: "span 2" }}><label style={labelS}>Hàng hóa *</label><select value={itemId} onChange={(e) => setItemId(e.target.value)} style={inputS}><option value="">— Chọn —</option>{items.map((i) => <option key={i.id} value={i.id}>{i.code ? i.code + " - " : ""}{i.name} (tồn {fmtQty(i.qty_on_hand)})</option>)}</select></div>
        <div><label style={labelS}>Kho nguồn *</label><select value={fromWh} onChange={(e) => setFromWh(e.target.value)} style={inputS}><option value="">— Chọn —</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} - {w.name}</option>)}</select></div>
        <div><label style={labelS}>Kho đích *</label><select value={toWh} onChange={(e) => setToWh(e.target.value)} style={inputS}><option value="">— Chọn —</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} - {w.name}</option>)}</select></div>
        <div><label style={labelS}>Số lượng *</label><input value={qty} onChange={(e) => setQty(e.target.value)} style={{ ...inputS, textAlign: "right" }} /></div>
        <div><label style={labelS}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputS} /></div>
      </div>
      {itemId && whStocks.length > 0 && <div style={{ marginTop: 8, fontSize: "11.5px", color: "var(--tk-faint)" }}>Tồn theo kho: {whStocks.map((s) => `${s.warehouse_code ?? "?"} ${fmtQty(s.qty_on_hand)}`).join(" · ")}</div>}
      <div style={{ marginTop: 6, fontSize: "12px", color: "var(--tk-muted)" }}>Giá trị chuyển theo bình quân gia quyền kho nguồn. Tổng tồn không đổi; chỉ hạch toán khi 2 kho khác TK kho.</div>
      <Footer onClose={onClose} onSubmit={submit} busy={busy} label="Chuyển kho" />
    </Overlay>
  );
}

/** Kiểm kê kho (doc 49 §5) — đếm thực tế theo kho → điều chỉnh thừa/thiếu (1381/3381). */
function StocktakeForm({ items, onClose, onDone }: { items: Item[]; onClose: () => void; onDone: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [warehouse, setWarehouse] = useState(""); const [date, setDate] = useState(todayIso()); const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const warehouses = useWarehouses();
  // Tồn từng mặt hàng tại kho đang chọn (để hiện sổ sách & mặc định đếm = sổ).
  const stockQuery = useQuery({
    queryKey: ["wh-stocktake", warehouse, currentId], enabled: !!warehouse && !!currentId, retry: false,
    queryFn: () => api.get<{ items: Array<{ item_id: string; qty_on_hand: number }> }>("/inventory/warehouse-stock", { warehouse_id: warehouse }),
  });
  const bookByItem = new Map((stockQuery.data?.items ?? []).map((s) => [s.item_id, s.qty_on_hand]));
  const tracked = items.filter((i) => i.track_inventory !== 0);
  async function submit() {
    if (!warehouse) return toast.error("Chưa chọn kho kiểm kê.");
    const lines = tracked
      .filter((i) => counts[i.id] !== undefined && counts[i.id] !== "")
      .map((i) => ({ item_id: i.id, counted_qty: toNum(counts[i.id]) }));
    if (lines.length === 0) return toast.error("Nhập số đếm thực tế cho ít nhất 1 mặt hàng.");
    setBusy(true);
    try {
      const res = await api.post<{ adjusted: unknown[]; surplus_total: number; shortage_total: number }>("/inventory/stocktake", { warehouse_id: warehouse, posting_date: date, lines });
      toast.success(`Kiểm kê xong: ${res.adjusted.length} điều chỉnh (thừa ${fmt(res.surplus_total)} · thiếu ${fmt(res.shortage_total)}).`);
      onDone();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không kiểm kê được.")); } finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose} w={640}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Kiểm kê kho</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div><label style={labelS}>Kho kiểm kê *</label><select value={warehouse} onChange={(e) => setWarehouse(e.target.value)} style={inputS}><option value="">— Chọn —</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} - {w.name}</option>)}</select></div>
        <div><label style={labelS}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputS} /></div>
      </div>
      {warehouse && (
        <div style={{ marginTop: 12, border: "1px solid var(--tk-border)", borderRadius: 8, overflow: "auto", maxHeight: "42vh" }}>
          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: "12.5px" }}>
            <thead><tr>{["Hàng hóa", "Tồn sổ sách", "Đếm thực tế", "Lệch"].map((h, i) => <th key={i} style={{ position: "sticky", top: 0, padding: "7px 10px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: i === 0 ? "left" : "right", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)" }}>{h}</th>)}</tr></thead>
            <tbody>
              {tracked.map((i) => {
                const book = Number(bookByItem.get(i.id) ?? 0);
                const cntStr = counts[i.id];
                const diff = cntStr === undefined || cntStr === "" ? null : toNum(cntStr) - book;
                return (
                  <tr key={i.id}>
                    <td style={{ padding: "5px 10px", borderBottom: "1px solid var(--tk-border)" }}>{i.code ? i.code + " - " : ""}{i.name}</td>
                    <td style={{ padding: "5px 10px", borderBottom: "1px solid var(--tk-border)", textAlign: "right", fontVariantNumeric: "tabular-nums", color: "var(--tk-muted)" }}>{fmtQty(book)}</td>
                    <td style={{ padding: "3px 6px", borderBottom: "1px solid var(--tk-border)", textAlign: "right" }}><input value={cntStr ?? ""} onChange={(e) => setCounts((p) => ({ ...p, [i.id]: e.target.value }))} placeholder={fmtQty(book)} style={{ ...inputS, height: 28, textAlign: "right", width: 90 }} /></td>
                    <td style={{ padding: "5px 10px", borderBottom: "1px solid var(--tk-border)", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600, color: diff == null || diff === 0 ? "var(--tk-faint)" : diff > 0 ? "var(--tk-success)" : "var(--tk-danger)" }}>{diff == null ? "—" : diff > 0 ? `+${fmtQty(diff)}` : fmtQty(diff)}</td>
                  </tr>
                );
              })}
              {tracked.length === 0 && <tr><td colSpan={4} style={{ padding: 18, textAlign: "center", color: "var(--tk-faint)" }}>Không có hàng hóa theo dõi tồn kho.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ marginTop: 8, fontSize: "12px", color: "var(--tk-muted)" }}>Thừa: Nợ TK kho / Có 3381. Thiếu: Nợ 1381 / Có TK kho. Chỉ mặt hàng nhập số đếm mới được xử lý.</div>
      <Footer onClose={onClose} onSubmit={submit} busy={busy} label="Ghi sổ kiểm kê" />
    </Overlay>
  );
}

/** Lắp ráp / tháo dỡ (doc 53 §5) — BOM nhập tay: linh kiện → thành phẩm (và ngược). */
function AssembleForm({ items, onClose, onDone }: { items: Item[]; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<"assemble" | "disassemble">("assemble");
  const [productId, setProductId] = useState(""); const [qty, setQty] = useState(""); const [date, setDate] = useState(todayIso()); const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<Array<{ item_id: string; qty_per_unit: string }>>([{ item_id: "", qty_per_unit: "" }]);
  const setRow = (i: number, patch: Partial<{ item_id: string; qty_per_unit: string }>) => setRows((a) => a.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  async function submit() {
    if (!productId) return toast.error("Chưa chọn thành phẩm.");
    if (toNum(qty) <= 0) return toast.error("Số lượng > 0.");
    const components = rows.filter((r) => r.item_id && toNum(r.qty_per_unit) > 0).map((r) => ({ item_id: r.item_id, qty_per_unit: toNum(r.qty_per_unit) }));
    if (components.length === 0) return toast.error("Thêm ít nhất 1 linh kiện.");
    setBusy(true);
    try {
      await api.post(`/inventory/${mode === "assemble" ? "assemble" : "disassemble"}`, { product_item_id: productId, qty: toNum(qty), posting_date: date, components });
      toast.success(mode === "assemble" ? "Đã lắp ráp (xuất linh kiện → nhập thành phẩm)." : "Đã tháo dỡ (xuất thành phẩm → nhập linh kiện).");
      onDone();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không thực hiện được.")); } finally { setBusy(false); }
  }
  return (
    <Overlay onClose={onClose} w={600}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Lắp ráp / Tháo dỡ</div>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {[["assemble", "Lắp ráp (linh kiện → TP)"], ["disassemble", "Tháo dỡ (TP → linh kiện)"]].map(([m, l]) => (
          <button key={m} onClick={() => setMode(m as "assemble" | "disassemble")} style={{ height: 32, padding: "0 12px", border: `1px solid ${mode === m ? "var(--tk-primary)" : "var(--tk-border)"}`, borderRadius: 7, background: mode === m ? "var(--tk-primary-soft)" : "var(--tk-surface)", color: mode === m ? "var(--tk-primary)" : "var(--tk-text)", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}>{l}</button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10 }}>
        <div><label style={labelS}>Thành phẩm *</label><select value={productId} onChange={(e) => setProductId(e.target.value)} style={inputS}><option value="">— Chọn —</option>{items.map((i) => <option key={i.id} value={i.id}>{i.code ? i.code + " - " : ""}{i.name}</option>)}</select></div>
        <div><label style={labelS}>Số lượng *</label><input value={qty} onChange={(e) => setQty(e.target.value)} style={{ ...inputS, textAlign: "right" }} /></div>
        <div><label style={labelS}>Ngày</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputS} /></div>
      </div>
      <div style={{ marginTop: 12, fontSize: "12px", fontWeight: 600, color: "var(--tk-muted)" }}>Linh kiện (định mức / 1 thành phẩm)</div>
      <div style={{ marginTop: 6, border: "1px solid var(--tk-border)", borderRadius: 8, overflow: "hidden" }}>
        <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: "12.5px" }}>
          <thead><tr>{["Linh kiện", "Định mức/1 TP", ""].map((h, i) => <th key={i} style={{ padding: "6px 8px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: i === 1 ? "right" : "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)" }}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td style={{ padding: "3px 6px", borderBottom: "1px solid var(--tk-border)" }}><select value={r.item_id} onChange={(e) => setRow(i, { item_id: e.target.value })} style={{ ...inputS, height: 30, border: "1px solid transparent" }}><option value="">— Chọn linh kiện —</option>{items.filter((x) => x.id !== productId).map((x) => <option key={x.id} value={x.id}>{x.code ? x.code + " - " : ""}{x.name}</option>)}</select></td>
                <td style={{ padding: "3px 6px", borderBottom: "1px solid var(--tk-border)" }}><input value={r.qty_per_unit} onChange={(e) => setRow(i, { qty_per_unit: e.target.value })} style={{ ...inputS, height: 30, textAlign: "right", border: "1px solid transparent" }} /></td>
                <td style={{ padding: "3px 6px", borderBottom: "1px solid var(--tk-border)", textAlign: "center" }}><button onClick={() => setRows((a) => a.filter((_, j) => j !== i))} style={{ width: 22, height: 22, border: "none", borderRadius: 5, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button onClick={() => setRows((a) => [...a, { item_id: "", qty_per_unit: "" }])} style={{ marginTop: 8, height: 28, padding: "0 11px", border: "1px dashed var(--tk-border2)", borderRadius: 6, background: "transparent", color: "var(--tk-primary)", fontSize: "12px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Thêm linh kiện</button>
      <div style={{ marginTop: 10, fontSize: "11.5px", color: "var(--tk-faint)" }}>{mode === "assemble" ? "Xuất linh kiện theo BQGQ → nhập thành phẩm = tổng giá trị linh kiện (Nợ TK kho TP / Có TK kho linh kiện)." : "Xuất thành phẩm theo BQGQ → nhập lại linh kiện, phân bổ giá trị theo tỷ trọng định mức."}</div>
      <Footer onClose={onClose} onSubmit={submit} busy={busy} label={mode === "assemble" ? "Lắp ráp" : "Tháo dỡ"} />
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
