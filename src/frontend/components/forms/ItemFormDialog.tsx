import { useState, useEffect, useMemo, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { SheetContent, SheetTitle } from "@/components/ui/sheet";
import { voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Form VẬT TƯ HÀNG HÓA 1:1 MISA (doc 47 khối 2) — picker 6 tính chất + form đầy đủ:
 * top (nhóm multi-tag, ĐVT, giảm thuế, bảo hành, nguồn gốc, diễn giải mua/bán, loại
 * đặc trưng) + Thông tin ngầm định (lưới TK kho/DT/giá vốn/giảm giá 5213/trả lại 5212/
 * chiết khấu 5211 + đơn giá + thuế suất) + Chiết khấu bậc SL + ĐVT chuyển đổi + Combo.
 * POST/PUT /inventory/items (bảng con nested). Ẩn/hiện field theo item_type.
 * ========================================================================== */

export const ITEM_TYPE_META = [
  { value: "goods", label: "Hàng hóa", desc: "Sản phẩm bạn mua và bán lại cho khách hàng" },
  { value: "service", label: "Dịch vụ", desc: "Dịch vụ mà bạn cung cấp cho khách hàng" },
  { value: "material", label: "Nguyên vật liệu", desc: "Nguyên liệu đầu vào dùng cho sản xuất, xây dựng, cung cấp dịch vụ" },
  { value: "finished", label: "Thành phẩm", desc: "Là sản phẩm đầu ra của quá trình sản xuất" },
  { value: "tool", label: "Công cụ dụng cụ", desc: "CCDC mua về nhập kho chưa đưa vào sử dụng" },
  { value: "combo", label: "Combo sản phẩm", desc: "Các sản phẩm, hàng hóa được bán theo combo" },
] as const;
export const itemTypeLabel = (t?: string | null) => ITEM_TYPE_META.find((x) => x.value === t)?.label ?? "Hàng hóa";

const VAT_RATES = [
  { value: "", label: "— Chọn —" }, { value: "0", label: "0%" }, { value: "5", label: "5%" },
  { value: "8", label: "8%" }, { value: "10", label: "10%" }, { value: "kct", label: "Không chịu thuế" }, { value: "kkk", label: "KKKNT" },
];
const TAX_REDUCTIONS = [
  { value: "", label: "Chưa xác định" }, { value: "none", label: "Không được giảm" },
  { value: "reduce_8", label: "Giảm 20% mức tỷ lệ %" }, { value: "reduce_vat_8", label: "Giảm thuế GTGT xuống 8%" },
];

type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };
type Group = { id: string; code: string; name: string };
type Unit = { id: string; code: string; name: string };
type Warehouse = { id: string; code: string; name: string };
type ItemLite = { id: string; code: string | null; name: string };
type Tier = { qty_from: string; qty_to: string; discount_pct: string };
type Conv = { unit: string; ratio: string; operation: string };
type ComboRow = { component_item_id: string; qty: string };

const lb: CSSProperties = { display: "block", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4 };
const fi: CSSProperties = { width: "100%", height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 9px", fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
const fiNum: CSSProperties = { ...fi, textAlign: "right", fontVariantNumeric: "tabular-nums" };
const req: CSSProperties = { color: "var(--tk-danger)" };
const toInt = (s: string) => { const n = Math.round(Number(String(s ?? "").replace(/[^\d]/g, ""))); return Number.isFinite(n) && n > 0 ? n : null; };
const toNumOrNull = (s: string) => { const n = Number(String(s ?? "").replace(/[^\d.]/g, "")); return Number.isFinite(n) && String(s).trim() !== "" ? n : null; };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ border: "1px solid var(--tk-border)", borderRadius: 9, overflow: "hidden", flexShrink: 0 }}>
      <div style={{ padding: "8px 12px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", fontSize: "12px", fontWeight: 700, color: "var(--tk-text)" }}>{title}</div>
      <div style={{ padding: 12 }}>{children}</div>
    </div>
  );
}

/** Dropdown TK kế toán (chi tiết). Lọc theo tiền tố gợi ý nhưng vẫn cho chọn TK khác. */
function AccountSelect({ value, onChange, accounts, prefix }: { value: string; onChange: (v: string) => void; accounts: Account[]; prefix?: string }) {
  const sorted = useMemo(() => {
    if (!prefix) return accounts;
    const hit = accounts.filter((a) => String(a.account_number ?? "").startsWith(prefix));
    const rest = accounts.filter((a) => !String(a.account_number ?? "").startsWith(prefix));
    return [...hit, ...rest];
  }, [accounts, prefix]);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} style={fi}>
      <option value="">— Chọn —</option>
      {sorted.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}
    </select>
  );
}

export function ItemFormDialog({ mode, itemId, initialType, onSaved, onClose, onBackToPicker }: {
  mode: "create" | "edit"; itemId?: string; initialType: string;
  onSaved: (addNew: boolean) => void; onClose: () => void; onBackToPicker?: () => void;
}) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [itemType, setItemType] = useState(initialType);
  const [f, setF] = useState({
    code: "", name: "", unit: "", tax_reduction: "", warranty_months: "", min_stock: "", origin: "",
    specification: "", purchase_desc: "", sale_desc: "", special_type: "",
    default_warehouse_id: "", inventory_account_id: "", revenue_account_id: "", cogs_account_id: "",
    discount_account_id: "", sale_return_account_id: "", sales_discount_account_id: "",
    fixed_purchase_price: "", sale_price: "", vat_rate: "", import_tax_rate: "", export_tax_rate: "",
    ckmh_rate: "", ttdb_group: "", default_supplier_id: "",
    ext_label_1: "", ext_value_1: "", ext_label_2: "", ext_value_2: "", ext_label_3: "", ext_value_3: "",
    ext_label_4: "", ext_value_4: "", ext_label_5: "", ext_value_5: "",
  });
  const [lastPurchase, setLastPurchase] = useState<number | null>(null);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [discountMode, setDiscountMode] = useState<"none" | "by_qty">("none");
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [convs, setConvs] = useState<Conv[]>([]);
  const [combo, setCombo] = useState<ComboRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(mode === "create");
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));

  const isService = itemType === "service";
  const isCombo = itemType === "combo";
  const tracksStock = !isService && !isCombo;

  const accQ = useQuery({ queryKey: ["accounts-flat", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Account[] }>("/accounts", { limit: 1000 }) });
  const accounts = useMemo(() => (accQ.data?.items ?? []).filter((a) => a.is_group === 0 && a.status === "active" && !a.deleted_at), [accQ.data]);
  const groupsQ = useQuery({ queryKey: ["item-groups", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Group[] }>("/item-groups", { status: "active", limit: 500 }) });
  const groups = groupsQ.data?.items ?? [];
  const unitsQ = useQuery({ queryKey: ["units", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Unit[] }>("/units", { status: "active", limit: 500 }) });
  const units = unitsQ.data?.items ?? [];
  const whQ = useQuery({ queryKey: ["warehouses", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Warehouse[] }>("/warehouses", { status: "active", limit: 500 }) });
  const warehouses = whQ.data?.items ?? [];
  const itemsQ = useQuery({ queryKey: ["inv-items-lite", currentId], enabled: !!currentId && isCombo, retry: false, queryFn: () => api.get<{ items: ItemLite[] }>("/inventory/items") });
  const allItems = itemsQ.data?.items ?? [];

  // Pre-fill TK ngầm định theo tiền tố khi TẠO (nếu COA có).
  useEffect(() => {
    if (mode !== "create" || !accounts.length) return;
    const byPrefix = (p: string) => accounts.find((a) => String(a.account_number ?? "").startsWith(p))?.id ?? "";
    setF((prev) => ({
      ...prev,
      inventory_account_id: prev.inventory_account_id || byPrefix("156") || byPrefix("152"),
      cogs_account_id: prev.cogs_account_id || byPrefix("632"),
      revenue_account_id: prev.revenue_account_id || byPrefix("5111") || byPrefix("511"),
      discount_account_id: prev.discount_account_id || byPrefix("5213"),
      sale_return_account_id: prev.sale_return_account_id || byPrefix("5212"),
      sales_discount_account_id: prev.sales_discount_account_id || byPrefix("5211"),
    }));
  }, [mode, accounts]);
  useEffect(() => {
    if (mode === "create" && warehouses.length && !f.default_warehouse_id) set({ default_warehouse_id: warehouses[0].id });
  }, [mode, warehouses]);

  // Nạp chi tiết khi sửa.
  useEffect(() => {
    if (mode !== "edit" || !itemId) return;
    api.get<{ item: Record<string, unknown>; discount_tiers: Array<Record<string, unknown>>; uom_conversions: Array<Record<string, unknown>>; combo_details: Array<Record<string, unknown>>; group_ids: string[] }>(`/inventory/items/${itemId}`)
      .then((r) => {
        const it = r.item; const s = (k: string) => (it[k] == null ? "" : String(it[k]));
        setItemType(s("item_type") || initialType);
        setF({
          code: s("code"), name: s("name"), unit: s("unit"), tax_reduction: s("tax_reduction"),
          warranty_months: s("warranty_months"), min_stock: s("min_stock"), origin: s("origin"),
          specification: s("specification"), purchase_desc: s("purchase_desc"), sale_desc: s("sale_desc"), special_type: s("special_type"),
          default_warehouse_id: s("default_warehouse_id"), inventory_account_id: s("inventory_account_id"), revenue_account_id: s("revenue_account_id"),
          cogs_account_id: s("cogs_account_id"), discount_account_id: s("discount_account_id"), sale_return_account_id: s("sale_return_account_id"),
          sales_discount_account_id: s("sales_discount_account_id"), fixed_purchase_price: s("fixed_purchase_price"), sale_price: s("sale_price"),
          vat_rate: s("vat_rate"), import_tax_rate: s("import_tax_rate"), export_tax_rate: s("export_tax_rate"), ckmh_rate: s("ckmh_rate"),
          ttdb_group: s("ttdb_group"), default_supplier_id: s("default_supplier_id"),
          ext_label_1: s("ext_label_1"), ext_value_1: s("ext_value_1"), ext_label_2: s("ext_label_2"), ext_value_2: s("ext_value_2"),
          ext_label_3: s("ext_label_3"), ext_value_3: s("ext_value_3"), ext_label_4: s("ext_label_4"), ext_value_4: s("ext_value_4"),
          ext_label_5: s("ext_label_5"), ext_value_5: s("ext_value_5"),
        });
        setLastPurchase(it.last_purchase_price == null ? null : Number(it.last_purchase_price));
        setGroupIds(r.group_ids ?? []);
        setTiers((r.discount_tiers ?? []).map((t) => ({ qty_from: t.qty_from == null ? "" : String(t.qty_from), qty_to: t.qty_to == null ? "" : String(t.qty_to), discount_pct: t.discount_pct == null ? "" : String(t.discount_pct) })));
        if ((r.discount_tiers ?? []).length) setDiscountMode("by_qty");
        setConvs((r.uom_conversions ?? []).map((u) => ({ unit: u.unit == null ? "" : String(u.unit), ratio: u.ratio == null ? "" : String(u.ratio), operation: u.operation === "divide" ? "divide" : "multiply" })));
        setCombo((r.combo_details ?? []).map((cd) => ({ component_item_id: String(cd.component_item_id ?? ""), qty: cd.qty == null ? "" : String(cd.qty) })));
        setLoaded(true);
      })
      .catch(() => { toast.error("Không tải được chi tiết hàng hóa."); setLoaded(true); });
  }, [mode, itemId]);

  function reset() {
    setF((p) => ({ ...Object.fromEntries(Object.keys(p).map((k) => [k, ""])) as typeof p, default_warehouse_id: warehouses[0]?.id ?? "" }));
    setGroupIds([]); setTiers([]); setConvs([]); setCombo([]); setDiscountMode("none"); setLastPurchase(null);
  }

  async function doSave(addNew: boolean) {
    if (!f.name.trim()) return toast.error("Chưa nhập tên hàng hóa.");
    setBusy(true);
    const payload: Record<string, unknown> = {
      code: f.code.trim() || null, name: f.name.trim(), unit: f.unit.trim() || null, item_type: itemType,
      track_inventory: tracksStock ? 1 : 0,
      tax_reduction: f.tax_reduction || null, warranty_months: tracksStock ? toInt(f.warranty_months) : null,
      min_stock: tracksStock ? toNumOrNull(f.min_stock) : null, origin: f.origin.trim() || null,
      specification: f.specification.trim() || null, purchase_desc: f.purchase_desc.trim() || null, sale_desc: f.sale_desc.trim() || null,
      special_type: f.special_type.trim() || null,
      default_warehouse_id: tracksStock ? (f.default_warehouse_id || null) : null,
      inventory_account_id: f.inventory_account_id || undefined, revenue_account_id: f.revenue_account_id || null,
      cogs_account_id: f.cogs_account_id || undefined,
      discount_account_id: f.discount_account_id || null, sale_return_account_id: f.sale_return_account_id || null,
      sales_discount_account_id: f.sales_discount_account_id || null,
      fixed_purchase_price: toInt(f.fixed_purchase_price), sale_price: toInt(f.sale_price),
      vat_rate: f.vat_rate || null, import_tax_rate: f.import_tax_rate.trim() || null, export_tax_rate: f.export_tax_rate.trim() || null,
      ckmh_rate: f.ckmh_rate.trim() || null, ttdb_group: f.ttdb_group.trim() || null, default_supplier_id: f.default_supplier_id || null,
      group_ids: groupIds,
      discount_tiers: discountMode === "by_qty" ? tiers.filter((t) => t.qty_from || t.discount_pct).map((t) => ({ qty_from: toNumOrNull(t.qty_from), qty_to: toNumOrNull(t.qty_to), discount_pct: toNumOrNull(t.discount_pct) })) : [],
      uom_conversions: convs.filter((u) => u.unit.trim()).map((u) => ({ unit: u.unit.trim(), ratio: toNumOrNull(u.ratio), operation: u.operation === "divide" ? "divide" : "multiply" })),
      combo_details: isCombo ? combo.filter((cd) => cd.component_item_id).map((cd) => ({ component_item_id: cd.component_item_id, qty: toNumOrNull(cd.qty) })) : [],
      ext_label_1: f.ext_label_1.trim() || null, ext_value_1: f.ext_value_1.trim() || null,
      ext_label_2: f.ext_label_2.trim() || null, ext_value_2: f.ext_value_2.trim() || null,
      ext_label_3: f.ext_label_3.trim() || null, ext_value_3: f.ext_value_3.trim() || null,
      ext_label_4: f.ext_label_4.trim() || null, ext_value_4: f.ext_value_4.trim() || null,
      ext_label_5: f.ext_label_5.trim() || null, ext_value_5: f.ext_value_5.trim() || null,
    };
    try {
      if (mode === "edit" && itemId) await api.put(`/inventory/items/${itemId}`, payload);
      else await api.post("/inventory/items", payload);
      toast.success(mode === "edit" ? "Đã cập nhật hàng hóa." : "Đã tạo hàng hóa.");
      if (addNew && mode === "create") { reset(); onSaved(true); } else onSaved(false);
    } catch (e) { toast.error(voucherErrorMessage(e, "Không lưu được hàng hóa.")); } finally { setBusy(false); }
  }

  const grid2: CSSProperties = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 };
  const grid3: CSSProperties = { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, flexShrink: 0 };

  return (
    <SheetContent side="right" style={{ display: "flex", flexDirection: "column", gap: 0, padding: 0, width: 820, maxWidth: "100vw", background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "13.5px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", flex: "none" }}>
        <SheetTitle style={{ fontSize: 16, fontWeight: 700 }}>{mode === "edit" ? "Sửa" : "Thêm"} {itemTypeLabel(itemType).toLowerCase()}</SheetTitle>
        {mode === "create" && onBackToPicker && (
          <button type="button" onClick={onBackToPicker} style={{ height: 26, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-primary)", fontSize: "11.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Thay đổi tính chất</button>
        )}
      </div>

      {!loaded ? (
        <div style={{ flex: 1, display: "grid", placeItems: "center", color: "var(--tk-faint)" }}>Đang tải…</div>
      ) : (
      <div style={{ flex: 1, overflow: "auto", padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
        {/* Top */}
        <div style={grid3}>
          <div style={{ gridColumn: "span 2" }}><label style={lb}>Tên <span style={req}>*</span></label><input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Tên hàng hóa / dịch vụ" style={fi} /></div>
          <div><label style={lb}>Mã</label><input value={f.code} onChange={(e) => set({ code: e.target.value })} placeholder="VT00001 (để trống tự sinh)" style={{ ...fi, fontVariantNumeric: "tabular-nums" }} /></div>
          <div style={{ gridColumn: "span 2" }}>
            <label style={lb}>Nhóm VTHH</label>
            <MultiGroupSelect groups={groups} value={groupIds} onChange={setGroupIds} />
          </div>
          <div>
            <label style={lb}>Đơn vị tính chính</label>
            <input list="item-units" value={f.unit} onChange={(e) => set({ unit: e.target.value })} placeholder="cái, kg, hộp…" style={fi} />
            <datalist id="item-units">{units.map((u) => <option key={u.id} value={u.code}>{u.name}</option>)}</datalist>
          </div>
          <div><label style={lb}>Giảm thuế theo quy định</label><select value={f.tax_reduction} onChange={(e) => set({ tax_reduction: e.target.value })} style={fi}>{TAX_REDUCTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
          {tracksStock && <div><label style={lb}>Thời hạn bảo hành (tháng)</label><input value={f.warranty_months} onChange={(e) => set({ warranty_months: e.target.value })} placeholder="0" style={fiNum} /></div>}
          {tracksStock && <div><label style={lb}>Số lượng tồn tối thiểu</label><input value={f.min_stock} onChange={(e) => set({ min_stock: e.target.value })} placeholder="0" style={fiNum} /></div>}
          {tracksStock && <div><label style={lb}>Nguồn gốc</label><input value={f.origin} onChange={(e) => set({ origin: e.target.value })} style={fi} /></div>}
          <div style={{ gridColumn: "span 3" }}><label style={lb}>Mô tả</label><textarea value={f.specification} onChange={(e) => set({ specification: e.target.value })} rows={2} style={{ ...fi, height: "auto", padding: "7px 9px", resize: "vertical" }} /></div>
          <div><label style={lb}>Diễn giải khi mua</label><input value={f.purchase_desc} onChange={(e) => set({ purchase_desc: e.target.value })} style={fi} /></div>
          <div><label style={lb}>Diễn giải khi bán</label><input value={f.sale_desc} onChange={(e) => set({ sale_desc: e.target.value })} style={fi} /></div>
          {!isService && <div><label style={lb}>Loại hàng hóa đặc trưng</label><input value={f.special_type} onChange={(e) => set({ special_type: e.target.value })} style={fi} /></div>}
        </div>

        {/* Thông tin ngầm định */}
        <Section title="Thông tin ngầm định">
          <div style={grid2}>
            {tracksStock && <div><label style={lb}>Kho ngầm định</label><select value={f.default_warehouse_id} onChange={(e) => set({ default_warehouse_id: e.target.value })} style={fi}><option value="">— Chọn —</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} - {w.name}</option>)}</select></div>}
            {tracksStock && <div><label style={lb}>Tài khoản kho (156)</label><AccountSelect value={f.inventory_account_id} onChange={(v) => set({ inventory_account_id: v })} accounts={accounts} prefix="15" /></div>}
            <div><label style={lb}>TK doanh thu (5111)</label><AccountSelect value={f.revenue_account_id} onChange={(v) => set({ revenue_account_id: v })} accounts={accounts} prefix="511" /></div>
            <div><label style={lb}>TK chi phí / giá vốn (632)</label><AccountSelect value={f.cogs_account_id} onChange={(v) => set({ cogs_account_id: v })} accounts={accounts} prefix="632" /></div>
            <div><label style={lb}>TK chiết khấu (5211)</label><AccountSelect value={f.sales_discount_account_id} onChange={(v) => set({ sales_discount_account_id: v })} accounts={accounts} prefix="5211" /></div>
            <div><label style={lb}>TK giảm giá (5213)</label><AccountSelect value={f.discount_account_id} onChange={(v) => set({ discount_account_id: v })} accounts={accounts} prefix="5213" /></div>
            <div><label style={lb}>TK trả lại (5212)</label><AccountSelect value={f.sale_return_account_id} onChange={(v) => set({ sale_return_account_id: v })} accounts={accounts} prefix="5212" /></div>
            <div><label style={lb}>Đơn giá bán</label><input value={f.sale_price} onChange={(e) => set({ sale_price: e.target.value })} placeholder="0" style={fiNum} /></div>
            <div><label style={lb}>Đơn giá mua cố định</label><input value={f.fixed_purchase_price} onChange={(e) => set({ fixed_purchase_price: e.target.value })} placeholder="0" style={fiNum} /></div>
            <div><label style={lb}>Đơn giá mua gần nhất</label><input value={lastPurchase != null ? lastPurchase.toLocaleString("vi-VN") : ""} disabled placeholder="Tự cập nhật khi nhập" style={{ ...fiNum, opacity: 0.7 }} /></div>
            <div><label style={lb}>Thuế suất GTGT</label><select value={f.vat_rate} onChange={(e) => set({ vat_rate: e.target.value })} style={fi}>{VAT_RATES.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</select></div>
            <div><label style={lb}>Tỷ lệ CKMH (%)</label><input value={f.ckmh_rate} onChange={(e) => set({ ckmh_rate: e.target.value })} placeholder="0" style={fiNum} /></div>
            <div><label style={lb}>Thuế suất thuế NK (%)</label><input value={f.import_tax_rate} onChange={(e) => set({ import_tax_rate: e.target.value })} placeholder="0" style={fiNum} /></div>
            <div><label style={lb}>Thuế suất thuế XK (%)</label><input value={f.export_tax_rate} onChange={(e) => set({ export_tax_rate: e.target.value })} placeholder="0" style={fiNum} /></div>
            <div style={{ gridColumn: "span 2" }}><label style={lb}>Nhóm HHDV chịu thuế TTĐB</label><input value={f.ttdb_group} onChange={(e) => set({ ttdb_group: e.target.value })} style={fi} /></div>
          </div>
        </Section>

        {/* Chiết khấu bán hàng theo bậc SL */}
        {!isCombo && (
          <Section title="Chiết khấu bán hàng">
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: tiers.length || discountMode === "by_qty" ? 10 : 0 }}>
              <label style={{ ...lb, marginBottom: 0 }}>Chế độ</label>
              <select value={discountMode} onChange={(e) => { const m = e.target.value as "none" | "by_qty"; setDiscountMode(m); if (m === "by_qty" && tiers.length === 0) setTiers([{ qty_from: "", qty_to: "", discount_pct: "" }]); }} style={{ ...fi, width: 220 }}>
                <option value="none">Không chiết khấu</option>
                <option value="by_qty">Theo số lượng</option>
              </select>
            </div>
            {discountMode === "by_qty" && (
              <MiniGrid
                cols={["Số lượng từ", "Số lượng đến", "% chiết khấu"]}
                rows={tiers}
                onAdd={() => setTiers((a) => [...a, { qty_from: "", qty_to: "", discount_pct: "" }])}
                onClear={() => setTiers([])}
                onRemove={(i) => setTiers((a) => a.filter((_, j) => j !== i))}
                render={(t, i) => [
                  <input key="a" value={t.qty_from} onChange={(e) => setTiers((a) => a.map((x, j) => j === i ? { ...x, qty_from: e.target.value } : x))} style={fiNum} />,
                  <input key="b" value={t.qty_to} onChange={(e) => setTiers((a) => a.map((x, j) => j === i ? { ...x, qty_to: e.target.value } : x))} style={fiNum} />,
                  <input key="c" value={t.discount_pct} onChange={(e) => setTiers((a) => a.map((x, j) => j === i ? { ...x, discount_pct: e.target.value } : x))} style={fiNum} />,
                ]}
              />
            )}
          </Section>
        )}

        {/* Đơn vị chuyển đổi */}
        <Section title="Đơn vị chuyển đổi">
          <MiniGrid
            cols={["Đơn vị chuyển đổi", "Tỷ lệ chuyển đổi", "Phép tính"]}
            rows={convs}
            onAdd={() => setConvs((a) => [...a, { unit: "", ratio: "", operation: "multiply" }])}
            onClear={() => setConvs([])}
            onRemove={(i) => setConvs((a) => a.filter((_, j) => j !== i))}
            render={(u, i) => [
              <input key="a" value={u.unit} onChange={(e) => setConvs((a) => a.map((x, j) => j === i ? { ...x, unit: e.target.value } : x))} placeholder="thùng, lốc…" style={fi} />,
              <input key="b" value={u.ratio} onChange={(e) => setConvs((a) => a.map((x, j) => j === i ? { ...x, ratio: e.target.value } : x))} placeholder="VD 24" style={fiNum} />,
              <select key="c" value={u.operation} onChange={(e) => setConvs((a) => a.map((x, j) => j === i ? { ...x, operation: e.target.value } : x))} style={fi}>
                <option value="multiply">Phép nhân (×)</option>
                <option value="divide">Phép chia (÷)</option>
              </select>,
            ]}
          />
          <div style={{ marginTop: 6, fontSize: "11px", color: "var(--tk-faint)" }}>Phép nhân: 1 ĐVT chuyển đổi = tỷ lệ × ĐVT chính (VD 1 thùng = 24 lon). Phép chia: 1 ĐVT chính = tỷ lệ × ĐVT chuyển đổi.</div>
        </Section>

        {/* Combo — mặt hàng chi tiết */}
        {isCombo && (
          <Section title="Mặt hàng chi tiết trong combo">
            <MiniGrid
              cols={["Mặt hàng", "Số lượng"]}
              rows={combo}
              onAdd={() => setCombo((a) => [...a, { component_item_id: "", qty: "" }])}
              onClear={() => setCombo([])}
              onRemove={(i) => setCombo((a) => a.filter((_, j) => j !== i))}
              render={(cd, i) => [
                <select key="a" value={cd.component_item_id} onChange={(e) => setCombo((a) => a.map((x, j) => j === i ? { ...x, component_item_id: e.target.value } : x))} style={fi}>
                  <option value="">— Chọn mặt hàng —</option>
                  {allItems.filter((it) => it.id !== itemId).map((it) => <option key={it.id} value={it.id}>{it.code ? it.code + " - " : ""}{it.name}</option>)}
                </select>,
                <input key="b" value={cd.qty} onChange={(e) => setCombo((a) => a.map((x, j) => j === i ? { ...x, qty: e.target.value } : x))} placeholder="1" style={fiNum} />,
              ]}
            />
          </Section>
        )}

        {/* Thông tin bổ sung — 5 trường mở rộng */}
        <Section title="Thông tin bổ sung">
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {([1, 2, 3, 4, 5] as const).map((n) => {
              const lk = `ext_label_${n}` as keyof typeof f; const vk = `ext_value_${n}` as keyof typeof f;
              return (
                <div key={n} style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 10 }}>
                  <input value={f[lk]} onChange={(e) => set({ [lk]: e.target.value } as Partial<typeof f>)} placeholder={`Tên trường ${n}`} style={{ ...fi, fontWeight: 600 }} />
                  <input value={f[vk]} onChange={(e) => set({ [vk]: e.target.value } as Partial<typeof f>)} placeholder="Giá trị" style={fi} />
                </div>
              );
            })}
          </div>
        </Section>
      </div>
      )}

      {/* Footer */}
      <div style={{ display: "flex", gap: 8, padding: "12px 18px", borderTop: "1px solid var(--tk-border)", flex: "none" }}>
        <button type="button" onClick={onClose} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Hủy</button>
        <div style={{ flex: 1 }} />
        <button type="button" disabled={busy} onClick={() => void doSave(false)} style={{ height: 34, padding: "0 18px", border: "1px solid var(--tk-primary)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-primary)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1, fontFamily: "inherit" }}>Cất</button>
        {mode === "create" && <button type="button" disabled={busy} onClick={() => void doSave(true)} style={{ height: 34, padding: "0 18px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1, fontFamily: "inherit" }}>Cất và Thêm</button>}
      </div>
    </SheetContent>
  );
}

/** Lưới con dùng chung (chiết khấu / ĐVT quy đổi / combo) — Thêm dòng / Xóa hết dòng. */
function MiniGrid<T>({ cols, rows, render, onAdd, onClear, onRemove }: {
  cols: string[]; rows: T[]; render: (row: T, i: number) => ReactNode[]; onAdd: () => void; onClear: () => void; onRemove: (i: number) => void;
}) {
  const gh: CSSProperties = { padding: "6px 8px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const gtd: CSSProperties = { padding: "4px 6px", borderBottom: "1px solid var(--tk-border)", verticalAlign: "middle" };
  return (
    <div>
      <div style={{ border: "1px solid var(--tk-border)", borderRadius: 8, overflow: "hidden" }}>
        <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
          <thead><tr>{cols.map((c, i) => <th key={i} style={gh}>{c}</th>)}<th style={{ ...gh, width: 40 }} /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={cols.length + 1} style={{ padding: 16, textAlign: "center", color: "var(--tk-faint)", fontSize: "12px" }}>Chưa có dòng.</td></tr>}
            {rows.map((row, i) => (
              <tr key={i}>
                {render(row, i).map((cell, j) => <td key={j} style={gtd}>{cell}</td>)}
                <td style={{ ...gtd, textAlign: "center" }}><button type="button" onClick={() => onRemove(i)} style={{ width: 24, height: 24, border: "none", borderRadius: 5, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button type="button" onClick={onAdd} style={{ height: 28, padding: "0 11px", border: "1px dashed var(--tk-border2)", borderRadius: 6, background: "transparent", color: "var(--tk-primary)", fontSize: "12px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Thêm dòng</button>
        {rows.length > 0 && <button type="button" onClick={onClear} style={{ height: 28, padding: "0 11px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: "12px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Xóa hết dòng</button>}
      </div>
    </div>
  );
}

/** Chọn nhiều nhóm VTHH (multi-tag) — hiển thị chip + dropdown thêm. */
function MultiGroupSelect({ groups, value, onChange }: { groups: Group[]; value: string[]; onChange: (v: string[]) => void }) {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const remaining = groups.filter((g) => !value.includes(g.id));
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, minHeight: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "4px 6px", background: "var(--tk-surface)" }}>
      {value.map((id) => (
        <span key={id} style={{ display: "inline-flex", alignItems: "center", gap: 5, height: 22, padding: "0 8px", borderRadius: 6, background: "var(--tk-surface2)", border: "1px solid var(--tk-border)", fontSize: "11.5px" }}>
          {byId.get(id)?.name ?? id}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== id))} style={{ border: "none", background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 13, lineHeight: 1 }}>×</button>
        </span>
      ))}
      <select value="" onChange={(e) => { if (e.target.value) onChange([...value, e.target.value]); }} style={{ border: "none", outline: "none", background: "transparent", color: "var(--tk-muted)", fontSize: "12.5px", fontFamily: "inherit", flex: 1, minWidth: 120, height: 24 }}>
        <option value="">{value.length ? "+ Thêm nhóm…" : "— Chọn nhóm —"}</option>
        {remaining.map((g) => <option key={g.id} value={g.id}>{g.code} - {g.name}</option>)}
      </select>
    </div>
  );
}
