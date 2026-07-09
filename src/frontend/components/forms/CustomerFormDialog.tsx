import { useState, useEffect, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { SheetContent, SheetTitle, SheetClose } from "@/components/ui/sheet";
import type { PartyLite } from "@/components/forms/PartyFormDialog";

/* ============================================================================
 * Form KHÁCH HÀNG / NHÀ CUNG CẤP — port 1:1 form "Thông tin khách hàng" của MISA
 * AMIS (doc 48 §4/§4B/§6/§7): header radio Tổ chức/Cá nhân + dual-role (Là NCC /
 * Là KH) + khối field đổi theo loại + 6 tab (Liên hệ, Điều khoản TT, TK ngân hàng
 * lưới, Địa chỉ khác, Ghi chú, Thông tin bổ sung) + footer Cất / Cất và Thêm.
 * Lưu parties(customer|supplier) + child tables:
 *   PUT /parties/:id/bank-accounts (dùng lại employee_bank_accounts — key party_id)
 *   PUT /parties/:id/shipping-addresses (party_shipping_addresses, 0027)
 * KH & NCC chung bảng parties, chỉ khác vai (TK 131 vs 331, NV bán vs mua).
 * ========================================================================== */

const toInt = (s: string) => { const n = Math.round(Number(String(s ?? "").replace(/[^\d]/g, ""))); return Number.isFinite(n) && n > 0 ? n : null; };

// Lưới TK ngân hàng (dùng lại child table employee_bank_accounts).
type BankAcct = { account_number: string; bank_id: string; branch: string; province: string };
const emptyBankAcct = (): BankAcct => ({ account_number: "", bank_id: "", branch: "", province: "" });
// Lưới địa chỉ giao hàng (party_shipping_addresses).
type ShipAddr = { recipient: string; phone: string; address: string; province: string; district: string; ward: string };
const emptyShipAddr = (): ShipAddr => ({ recipient: "", phone: "", address: "", province: "", district: "", ward: "" });

type CusForm = {
  party_type: "customer" | "supplier";
  is_organization: boolean;   // true = tổ chức, false = cá nhân
  is_dual: boolean;           // KH: là NCC / NCC: là KH
  is_internal: boolean;
  code: string; name: string;
  tax_code: string; budget_unit_code: string;
  id_number: string; id_issue_date: string; id_issue_place: string;
  phone: string; website: string; address: string;
  group_id: string; salesperson_id: string; parent_party_id: string;
  // Tab liên hệ
  contact_title: string; contact_person: string; contact_email: string; contact_phone: string;
  legal_rep: string; invoice_email: string;
  // Tab điều khoản TT
  payment_term_id: string; payment_days: string; credit_limit: string; account_id: string;
  // Tab ghi chú
  note: string;
  // Tab thông tin bổ sung (5 trường mở rộng)
  ext_label_1: string; ext_value_1: string; ext_label_2: string; ext_value_2: string;
  ext_label_3: string; ext_value_3: string; ext_label_4: string; ext_value_4: string;
  ext_label_5: string; ext_value_5: string;
};

function initFrom(p: PartyLite | null | undefined, defaultType: "customer" | "supplier"): CusForm {
  const g = (p ?? {}) as Record<string, unknown>;
  const s = (k: string) => (g[k] == null ? "" : String(g[k]));
  const pt = (p?.party_type === "supplier" ? "supplier" : p?.party_type === "customer" ? "customer" : defaultType) as "customer" | "supplier";
  return {
    party_type: pt,
    is_organization: g.is_organization == null ? true : Number(g.is_organization) === 1,
    is_dual: pt === "customer" ? Number(g.is_supplier) === 1 : Number(g.is_customer) === 1,
    is_internal: Number(g.is_internal) === 1,
    code: p?.code ?? "", name: p?.name ?? "",
    tax_code: p?.tax_code ?? "", budget_unit_code: s("budget_unit_code"),
    id_number: s("id_number"), id_issue_date: s("id_issue_date"), id_issue_place: s("id_issue_place"),
    phone: p?.phone ?? "", website: s("website"), address: p?.address ?? "",
    group_id: s("group_id"), salesperson_id: s("salesperson_id"), parent_party_id: s("parent_party_id"),
    contact_title: s("contact_title"), contact_person: s("contact_person"), contact_email: s("contact_email"), contact_phone: s("contact_phone"),
    legal_rep: s("legal_rep"), invoice_email: s("invoice_email"),
    payment_term_id: s("payment_term_id"), payment_days: s("payment_days"),
    credit_limit: s("credit_limit"), account_id: (pt === "supplier" ? s("ap_account_id") : s("ar_account_id")),
    note: s("note"),
    ext_label_1: s("ext_label_1"), ext_value_1: s("ext_value_1"), ext_label_2: s("ext_label_2"), ext_value_2: s("ext_value_2"),
    ext_label_3: s("ext_label_3"), ext_value_3: s("ext_value_3"), ext_label_4: s("ext_label_4"), ext_value_4: s("ext_value_4"),
    ext_label_5: s("ext_label_5"), ext_value_5: s("ext_value_5"),
  };
}

const lb: CSSProperties = { display: "block", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4 };
const fi: CSSProperties = { width: "100%", height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 9px", fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
const fiNum: CSSProperties = { ...fi, fontVariantNumeric: "tabular-nums" };
const req: CSSProperties = { color: "var(--tk-danger)" };
const sectionLb: CSSProperties = { fontSize: 11, fontWeight: 700, color: "var(--tk-faint)", textTransform: "uppercase", letterSpacing: ".05em", marginTop: 2, marginBottom: 2 };

export function CustomerFormDialog({ mode = "create", party, defaultType = "customer", onSaved, onClose }: {
  mode?: "create" | "edit"; party?: PartyLite | null; defaultType?: "customer" | "supplier";
  onSaved: (record: PartyLite, addNew: boolean) => void; onClose: () => void;
}) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [f, setF] = useState<CusForm>(() => initFrom(party, defaultType));
  const [bankAccts, setBankAccts] = useState<BankAcct[]>([]);
  const [shipAddrs, setShipAddrs] = useState<ShipAddr[]>([]);
  const [tab, setTab] = useState<"contact" | "payment" | "bank" | "shipping" | "note" | "ext">("contact");
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<CusForm>) => setF((p) => ({ ...p, ...patch }));

  const isSupplier = f.party_type === "supplier";
  const acctPrefix = isSupplier ? "331" : "131";
  const noun = isSupplier ? "nhà cung cấp" : "khách hàng";

  const groups = useQuery({ queryKey: ["party-groups", currentId, f.party_type], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/party-groups", { group_type: f.party_type, limit: 500 }) });
  const employees = useQuery({ queryKey: ["parties-emp", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/parties", { party_type: "employee", limit: 500 }) });
  const banks = useQuery({ queryKey: ["banks", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/banks", { status: "active", limit: 500 }) });
  const terms = useQuery({ queryKey: ["payment-terms", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string; net_days: number | null }> }>("/payment-terms", { limit: 500 }) });
  const parentParties = useQuery({ queryKey: ["parties-parent", currentId, f.party_type], enabled: !!currentId && f.is_organization, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/parties", { party_type: f.party_type, limit: 500 }) });
  const acctQuery = useQuery({ queryKey: ["accounts-debt", currentId, acctPrefix], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; account_number: string | null; account_name: string; is_group: number; deleted_at: string | null }> }>("/accounts", { q: acctPrefix, limit: 500 }) });
  const debtAccounts = (acctQuery.data?.items ?? []).filter((a) => a.is_group === 0 && !a.deleted_at && (a.account_number ?? "").startsWith(acctPrefix));

  // Nạp lưới TK ngân hàng + địa chỉ giao hàng khi sửa.
  useEffect(() => {
    if (mode === "edit" && party?.id) {
      api.get<{ items: Array<Record<string, string | null>> }>(`/parties/${party.id}/bank-accounts`)
        .then((r) => setBankAccts(r.items.map((b) => ({ account_number: b.account_number ?? "", bank_id: b.bank_id ?? "", branch: b.branch ?? "", province: b.province ?? "" })))).catch(() => {});
      api.get<{ items: Array<Record<string, string | null>> }>(`/parties/${party.id}/shipping-addresses`)
        .then((r) => setShipAddrs(r.items.map((a) => ({ recipient: a.recipient ?? "", phone: a.phone ?? "", address: a.address ?? "", province: a.province ?? "", district: a.district ?? "", ward: a.ward ?? "" })))).catch(() => {});
    }
  }, [mode, party?.id]);

  function pickTerm(id: string) {
    const t = (terms.data?.items ?? []).find((x) => x.id === id);
    set({ payment_term_id: id, payment_days: t?.net_days != null ? String(t.net_days) : f.payment_days });
  }

  async function doSave(addNew: boolean) {
    if (!f.code.trim()) { setTab("contact"); return toast.error(`Chưa nhập mã ${noun}.`); }
    if (!f.name.trim()) return toast.error(`Chưa nhập tên ${noun}.`);
    setBusy(true);
    const acct = f.account_id.trim() || null;
    const payload: Record<string, unknown> = {
      party_type: f.party_type, code: f.code.trim(), name: f.name.trim(),
      is_organization: f.is_organization ? 1 : 0,
      is_customer: isSupplier ? (f.is_dual ? 1 : 0) : 1,
      is_supplier: isSupplier ? 1 : (f.is_dual ? 1 : 0),
      is_internal: f.is_internal ? 1 : 0,
      tax_code: f.tax_code.trim() || null, budget_unit_code: f.budget_unit_code.trim() || null,
      id_number: f.id_number.trim() || null, id_issue_date: f.id_issue_date || null, id_issue_place: f.id_issue_place.trim() || null,
      phone: f.phone.trim() || null, website: f.website.trim() || null, address: f.address.trim() || null,
      group_id: f.group_id || null, salesperson_id: f.salesperson_id || null, parent_party_id: f.parent_party_id || null,
      contact_title: f.contact_title.trim() || null, contact_person: f.contact_person.trim() || null,
      contact_email: f.contact_email.trim() || null, contact_phone: f.contact_phone.trim() || null,
      legal_rep: f.legal_rep.trim() || null, invoice_email: f.invoice_email.trim() || null,
      payment_term_id: f.payment_term_id || null, payment_days: toInt(f.payment_days), credit_limit: toInt(f.credit_limit),
      ar_account_id: isSupplier ? null : acct, ap_account_id: isSupplier ? acct : null,
      note: f.note.trim() || null,
      ext_label_1: f.ext_label_1.trim() || null, ext_value_1: f.ext_value_1.trim() || null,
      ext_label_2: f.ext_label_2.trim() || null, ext_value_2: f.ext_value_2.trim() || null,
      ext_label_3: f.ext_label_3.trim() || null, ext_value_3: f.ext_value_3.trim() || null,
      ext_label_4: f.ext_label_4.trim() || null, ext_value_4: f.ext_value_4.trim() || null,
      ext_label_5: f.ext_label_5.trim() || null, ext_value_5: f.ext_value_5.trim() || null,
    };
    const filledBanks = bankAccts.filter((b) => b.account_number.trim() || b.bank_id);
    const filledShip = shipAddrs.filter((a) => a.address.trim() || a.recipient.trim());
    try {
      const res = mode === "edit" && party
        ? await api.put<{ item: PartyLite }>(`/parties/${party.id}`, payload)
        : await api.post<{ item: PartyLite }>("/parties", payload);
      await api.put(`/parties/${res.item.id}/bank-accounts`, { items: filledBanks.map((b) => ({ account_number: b.account_number.trim() || null, bank_id: b.bank_id || null, branch: b.branch.trim() || null, province: b.province.trim() || null })) }).catch(() => {});
      await api.put(`/parties/${res.item.id}/shipping-addresses`, { items: filledShip.map((a, i) => ({ recipient: a.recipient.trim() || null, phone: a.phone.trim() || null, address: a.address.trim() || null, province: a.province.trim() || null, district: a.district.trim() || null, ward: a.ward.trim() || null, is_default: i === 0 ? 1 : 0 })) }).catch(() => {});
      toast.success(mode === "edit" ? `Đã cập nhật ${noun}.` : `Đã tạo ${noun}.`);
      if (addNew) { setF(initFrom(null, f.party_type)); setBankAccts([]); setShipAddrs([]); setTab("contact"); onSaved(res.item, true); }
      else onSaved(res.item, false);
    } catch (e) {
      toast.error(e instanceof ApiError ? (e.code === "UNIQUE_CONFLICT" ? `Mã ${noun} đã tồn tại.` : e.message) : `Không lưu được ${noun}.`);
    } finally { setBusy(false); }
  }

  const TABS = [
    { k: "contact", l: "Thông tin liên hệ" }, { k: "payment", l: "Điều khoản thanh toán" },
    { k: "bank", l: `Tài khoản ngân hàng${bankAccts.length ? ` (${bankAccts.length})` : ""}` },
    { k: "shipping", l: `Địa chỉ khác${shipAddrs.length ? ` (${shipAddrs.length})` : ""}` },
    { k: "note", l: "Ghi chú" }, { k: "ext", l: "Thông tin bổ sung" },
  ] as const;

  // Style lưới dùng chung (bank + shipping).
  const gh: CSSProperties = { padding: "7px 8px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const gtd: CSSProperties = { padding: "4px 6px", borderBottom: "1px solid var(--tk-border)" };
  const gi: CSSProperties = { width: "100%", height: 30, border: "1px solid transparent", borderRadius: 6, padding: "0 7px", fontSize: "12.5px", fontFamily: "inherit", background: "transparent", color: "var(--tk-text)", outline: "none" };

  return (
    <SheetContent side="right" style={{ display: "flex", flexDirection: "column", gap: 0, padding: 0, width: 760, maxWidth: "100vw", background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "13.5px" }}>
      {/* Header: title + Tổ chức/Cá nhân + dual-role */}
      <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", flex: "none", flexWrap: "wrap" }}>
        <SheetTitle style={{ fontSize: 16, fontWeight: 700, color: "var(--tk-text)" }}>Thông tin {noun}</SheetTitle>
        <div style={{ display: "flex", gap: 12 }}>
          {[[true, "Tổ chức"], [false, "Cá nhân"]].map(([v, t]) => (
            <label key={String(v)} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: "12.5px", cursor: "pointer" }}>
              <input type="radio" checked={f.is_organization === v} onChange={() => set({ is_organization: v as boolean })} style={{ accentColor: "var(--tk-primary)" }} />{t as string}
            </label>
          ))}
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "12.5px", cursor: "pointer" }}>
          <input type="checkbox" checked={f.is_dual} onChange={(e) => set({ is_dual: e.target.checked })} style={{ width: 15, height: 15, accentColor: "var(--tk-primary)" }} />
          {isSupplier ? "Là khách hàng" : "Là nhà cung cấp"}
        </label>
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
        {/* Khối field trên — biến đổi theo Tổ chức/Cá nhân */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
          <div><label style={lb}>Mã {noun} <span style={req}>*</span></label><input value={f.code} onChange={(e) => set({ code: e.target.value })} placeholder={isSupplier ? "NCC00001" : "KH00001"} style={fiNum} /></div>
          <div style={{ gridColumn: "span 2" }}><label style={lb}>Tên {noun} <span style={req}>*</span></label><input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder={f.is_organization ? "Công ty TNHH ABC" : "Nguyễn Văn A"} style={fi} /></div>

          {f.is_organization ? (
            <>
              <div><label style={lb}>Mã số thuế</label><input value={f.tax_code} onChange={(e) => set({ tax_code: e.target.value })} placeholder="0312345678" style={fiNum} /></div>
              <div><label style={lb}>Mã số ĐVQHNS</label><input value={f.budget_unit_code} onChange={(e) => set({ budget_unit_code: e.target.value })} style={fiNum} /></div>
              <div><label style={lb}>Website</label><input value={f.website} onChange={(e) => set({ website: e.target.value })} style={fi} /></div>
            </>
          ) : (
            <>
              <div><label style={lb}>Số CCCD</label><input value={f.id_number} onChange={(e) => set({ id_number: e.target.value })} style={fiNum} /></div>
              <div><label style={lb}>Ngày cấp</label><input type="date" value={f.id_issue_date} onChange={(e) => set({ id_issue_date: e.target.value })} style={fi} /></div>
              <div><label style={lb}>Nơi cấp</label><input value={f.id_issue_place} onChange={(e) => set({ id_issue_place: e.target.value })} style={fi} /></div>
              <div><label style={lb}>Mã số thuế</label><input value={f.tax_code} onChange={(e) => set({ tax_code: e.target.value })} style={fiNum} /></div>
            </>
          )}

          <div><label style={lb}>Điện thoại</label><input value={f.phone} onChange={(e) => set({ phone: e.target.value })} style={fiNum} /></div>
          <div><label style={lb}>Nhóm {isSupplier ? "NCC" : "khách hàng"}</label><select value={f.group_id} onChange={(e) => set({ group_id: e.target.value })} style={fi}><option value="">— Không —</option>{(groups.data?.items ?? []).map((g) => <option key={g.id} value={g.id}>{g.code} - {g.name}</option>)}</select></div>
          <div><label style={lb}>Nhân viên {isSupplier ? "mua hàng" : "bán hàng"}</label><select value={f.salesperson_id} onChange={(e) => set({ salesperson_id: e.target.value })} style={fi}><option value="">— Không —</option>{(employees.data?.items ?? []).map((e) => <option key={e.id} value={e.id}>{e.code} - {e.name}</option>)}</select></div>

          <div style={{ gridColumn: "span 3" }}><label style={lb}>Địa chỉ</label><input value={f.address} onChange={(e) => set({ address: e.target.value })} placeholder="Địa chỉ trụ sở" style={fi} /></div>
          {f.is_organization && (
            <div style={{ gridColumn: "span 2" }}><label style={lb}>Thuộc tổng công ty / chi nhánh</label><select value={f.parent_party_id} onChange={(e) => set({ parent_party_id: e.target.value })} style={fi}><option value="">— Không —</option>{(parentParties.data?.items ?? []).filter((x) => x.id !== party?.id).map((x) => <option key={x.id} value={x.id}>{x.code} - {x.name}</option>)}</select></div>
          )}
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "12.5px", cursor: "pointer", height: 32 }}>
              <input type="checkbox" checked={f.is_internal} onChange={(e) => set({ is_internal: e.target.checked })} style={{ width: 15, height: 15, accentColor: "var(--tk-primary)" }} />Là đối tượng nội bộ
            </label>
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", gap: 2, borderBottom: "1px solid var(--tk-border)", marginTop: 4, flexWrap: "wrap" }}>
          {TABS.map((t) => (
            <button key={t.k} type="button" onClick={() => setTab(t.k)} style={{ padding: "8px 13px", border: "none", borderBottom: `2px solid ${tab === t.k ? "var(--tk-primary)" : "transparent"}`, background: "transparent", color: tab === t.k ? "var(--tk-primary)" : "var(--tk-muted)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t.l}</button>
          ))}
        </div>

        {tab === "contact" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={sectionLb}>Người liên hệ</div>
            <div style={{ display: "grid", gridTemplateColumns: "90px 1fr 1fr 1fr", gap: 10 }}>
              <div><label style={lb}>Xưng hô</label><select value={f.contact_title} onChange={(e) => set({ contact_title: e.target.value })} style={fi}><option value="">—</option>{["Ông", "Bà", "Anh", "Chị"].map((x) => <option key={x} value={x}>{x}</option>)}</select></div>
              <div><label style={lb}>Họ và tên</label><input value={f.contact_person} onChange={(e) => set({ contact_person: e.target.value })} style={fi} /></div>
              <div><label style={lb}>Email</label><input value={f.contact_email} onChange={(e) => set({ contact_email: e.target.value })} style={fi} /></div>
              <div><label style={lb}>Điện thoại</label><input value={f.contact_phone} onChange={(e) => set({ contact_phone: e.target.value })} style={fiNum} /></div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><label style={lb}>Đại diện theo pháp luật</label><input value={f.legal_rep} onChange={(e) => set({ legal_rep: e.target.value })} style={fi} /></div>
              {!isSupplier && <div><label style={lb}>Email nhận hóa đơn điện tử</label><input value={f.invoice_email} onChange={(e) => set({ invoice_email: e.target.value })} placeholder="nhiều email cách nhau bằng ;" style={fi} /></div>}
            </div>
          </div>
        )}

        {tab === "payment" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div><label style={lb}>Điều khoản thanh toán</label><select value={f.payment_term_id} onChange={(e) => pickTerm(e.target.value)} style={fi}><option value="">— Không —</option>{(terms.data?.items ?? []).map((t) => <option key={t.id} value={t.id}>{t.code} - {t.name}</option>)}</select></div>
            <div><label style={lb}>Số ngày được nợ</label><input value={f.payment_days} onChange={(e) => set({ payment_days: e.target.value })} placeholder="VD 30" style={fiNum} /></div>
            <div><label style={lb}>Số nợ tối đa (hạn mức, VND)</label><input value={f.credit_limit} onChange={(e) => set({ credit_limit: e.target.value })} placeholder="0" style={fiNum} /></div>
            <div><label style={lb}>Tài khoản công nợ {isSupplier ? "phải trả" : "phải thu"} ({acctPrefix})</label><select value={f.account_id} onChange={(e) => set({ account_id: e.target.value })} style={fi}><option value="">— Mặc định {acctPrefix} —</option>{debtAccounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}</select></div>
          </div>
        )}

        {tab === "bank" && (() => {
          const setBank = (i: number, patch: Partial<BankAcct>) => setBankAccts((arr) => arr.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          return (
            <div>
              <div style={{ border: "1px solid var(--tk-border)", borderRadius: 8, overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                  <thead><tr>{["Số tài khoản", "Tên ngân hàng", "Chi nhánh", "Tỉnh/TP của ngân hàng", ""].map((h, i) => <th key={i} style={i === 4 ? { ...gh, width: 40 } : gh}>{h}</th>)}</tr></thead>
                  <tbody>
                    {bankAccts.length === 0 && <tr><td colSpan={5} style={{ padding: 22, textAlign: "center", color: "var(--tk-faint)", fontSize: "12px" }}>Chưa có tài khoản ngân hàng.</td></tr>}
                    {bankAccts.map((b, i) => (
                      <tr key={i}>
                        <td style={gtd}><input value={b.account_number} onChange={(e) => setBank(i, { account_number: e.target.value })} style={{ ...gi, fontVariantNumeric: "tabular-nums" }} /></td>
                        <td style={gtd}><select value={b.bank_id} onChange={(e) => setBank(i, { bank_id: e.target.value })} style={gi}><option value="">— Chọn —</option>{(banks.data?.items ?? []).map((bk) => <option key={bk.id} value={bk.id}>{bk.code} - {bk.name}</option>)}</select></td>
                        <td style={gtd}><input value={b.branch} onChange={(e) => setBank(i, { branch: e.target.value })} style={gi} /></td>
                        <td style={gtd}><input value={b.province} onChange={(e) => setBank(i, { province: e.target.value })} style={gi} /></td>
                        <td style={{ ...gtd, textAlign: "center" }}><button type="button" onClick={() => setBankAccts((arr) => arr.filter((_, j) => j !== i))} style={{ width: 24, height: 24, border: "none", borderRadius: 5, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button type="button" onClick={() => setBankAccts((arr) => [...arr, emptyBankAcct()])} style={{ display: "flex", alignItems: "center", gap: 6, height: 30, padding: "0 12px", border: "1px dashed var(--tk-border2)", borderRadius: 7, background: "transparent", color: "var(--tk-primary)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Thêm dòng</button>
                {bankAccts.length > 0 && <button type="button" onClick={() => setBankAccts([])} style={{ height: 30, padding: "0 12px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Xóa hết dòng</button>}
              </div>
            </div>
          );
        })()}

        {tab === "shipping" && (() => {
          const setShip = (i: number, patch: Partial<ShipAddr>) => setShipAddrs((arr) => arr.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          return (
            <div>
              <div style={{ border: "1px solid var(--tk-border)", borderRadius: 8, overflow: "auto" }}>
                <table style={{ width: "100%", minWidth: 680, borderCollapse: "separate", borderSpacing: 0 }}>
                  <thead><tr>{["Người nhận", "Điện thoại", "Địa chỉ giao hàng", "Tỉnh/TP", "Quận/Huyện", "Xã/Phường", ""].map((h, i) => <th key={i} style={i === 6 ? { ...gh, width: 40 } : gh}>{h}</th>)}</tr></thead>
                  <tbody>
                    {shipAddrs.length === 0 && <tr><td colSpan={7} style={{ padding: 22, textAlign: "center", color: "var(--tk-faint)", fontSize: "12px" }}>Chưa có địa chỉ giao hàng.</td></tr>}
                    {shipAddrs.map((a, i) => (
                      <tr key={i}>
                        <td style={gtd}><input value={a.recipient} onChange={(e) => setShip(i, { recipient: e.target.value })} style={gi} /></td>
                        <td style={gtd}><input value={a.phone} onChange={(e) => setShip(i, { phone: e.target.value })} style={{ ...gi, fontVariantNumeric: "tabular-nums" }} /></td>
                        <td style={gtd}><input value={a.address} onChange={(e) => setShip(i, { address: e.target.value })} style={gi} /></td>
                        <td style={gtd}><input value={a.province} onChange={(e) => setShip(i, { province: e.target.value })} style={gi} /></td>
                        <td style={gtd}><input value={a.district} onChange={(e) => setShip(i, { district: e.target.value })} style={gi} /></td>
                        <td style={gtd}><input value={a.ward} onChange={(e) => setShip(i, { ward: e.target.value })} style={gi} /></td>
                        <td style={{ ...gtd, textAlign: "center" }}><button type="button" onClick={() => setShipAddrs((arr) => arr.filter((_, j) => j !== i))} style={{ width: 24, height: 24, border: "none", borderRadius: 5, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button type="button" onClick={() => setShipAddrs((arr) => [...arr, emptyShipAddr()])} style={{ display: "flex", alignItems: "center", gap: 6, height: 30, padding: "0 12px", border: "1px dashed var(--tk-border2)", borderRadius: 7, background: "transparent", color: "var(--tk-primary)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Thêm dòng</button>
                {shipAddrs.length > 0 && <button type="button" onClick={() => setShipAddrs([])} style={{ height: 30, padding: "0 12px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Xóa hết dòng</button>}
              </div>
              <div style={{ marginTop: 8, fontSize: "11px", color: "var(--tk-faint)" }}>Địa chỉ đầu tiên là địa chỉ giao hàng mặc định.</div>
            </div>
          );
        })()}

        {tab === "note" && (
          <div><label style={lb}>Ghi chú</label><textarea value={f.note} onChange={(e) => set({ note: e.target.value })} rows={5} style={{ ...fi, height: "auto", padding: "8px 9px", resize: "vertical" }} /></div>
        )}

        {tab === "ext" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>5 trường mở rộng — đặt tên nhãn theo nhu cầu quản lý riêng.</div>
            {([1, 2, 3, 4, 5] as const).map((n) => {
              const lk = `ext_label_${n}` as keyof CusForm; const vk = `ext_value_${n}` as keyof CusForm;
              return (
                <div key={n} style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 10 }}>
                  <input value={f[lk] as string} onChange={(e) => set({ [lk]: e.target.value } as Partial<CusForm>)} placeholder={`Tên trường ${n}`} style={{ ...fi, fontWeight: 600 }} />
                  <input value={f[vk] as string} onChange={(e) => set({ [vk]: e.target.value } as Partial<CusForm>)} placeholder="Giá trị" style={fi} />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer */}
      <div style={{ display: "flex", gap: 8, padding: "12px 18px", borderTop: "1px solid var(--tk-border)", flex: "none" }}>
        <SheetClose asChild><button type="button" onClick={onClose} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Hủy</button></SheetClose>
        <div style={{ flex: 1 }} />
        <button type="button" disabled={busy} onClick={() => void doSave(false)} style={{ height: 34, padding: "0 18px", border: "1px solid var(--tk-primary)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-primary)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1, fontFamily: "inherit" }}>Cất</button>
        {mode === "create" && <button type="button" disabled={busy} onClick={() => void doSave(true)} style={{ height: 34, padding: "0 18px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1, fontFamily: "inherit" }}>Cất và Thêm</button>}
      </div>
    </SheetContent>
  );
}
