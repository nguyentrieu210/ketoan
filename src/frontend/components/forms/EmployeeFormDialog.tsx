import { useState, useEffect, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { SheetContent, SheetTitle, SheetClose } from "@/components/ui/sheet";
import type { PartyLite } from "@/components/forms/PartyFormDialog";
import { DependentFormDialog, emptyDependent, type Dependent } from "@/components/forms/DependentFormDialog";

/* ============================================================================
 * Form NHÂN VIÊN — port 1:1 form "Thông tin nhân viên" của MISA AMIS: header
 * dual-role (Là KH / Là NCC) + phần chung (mã/tên/ngày sinh/giới tính/đơn vị/
 * chức danh/CMND/ngày-nơi cấp/hộ chiếu) + 4 tab (Liên hệ, Tiền lương, TK ngân hàng,
 * Người phụ thuộc) + footer Cất / Cất và Thêm. Lưu parties(party_type=employee) +
 * child table employee_dependents (PUT /parties/:id/dependents).
 * ========================================================================== */

// Loại hợp đồng theo cách MISA phân loại thuế TNCN (cư trú / không cư trú, ≥3 tháng...).
const CONTRACT_TYPES = [
  { value: "resident_3m", label: "Cư trú và có HĐLĐ từ 3 tháng trở lên" },
  { value: "resident_under_3m", label: "Cư trú và có HĐLĐ dưới 3 tháng" },
  { value: "resident_no_contract", label: "Cư trú và không có HĐLĐ (thời vụ, khoán)" },
  { value: "non_resident", label: "Cá nhân không cư trú" },
];
const DOC_TYPE_LABELS: Record<string, string> = { cccd: "CCCD", cmnd: "CMND", passport: "Hộ chiếu", birth_cert: "Giấy khai sinh" };
const toInt = (s: string) => { const n = Math.round(Number(String(s ?? "").replace(/[^\d]/g, ""))); return Number.isFinite(n) && n > 0 ? n : null; };

// Tài khoản ngân hàng NV (lưới nhiều dòng) — child table employee_bank_accounts.
type BankAcct = { account_number: string; bank_id: string; branch: string; province: string };
const emptyBankAcct = (): BankAcct => ({ account_number: "", bank_id: "", branch: "", province: "" });

type EmpForm = {
  is_customer: boolean; is_supplier: boolean;
  code: string; name: string; birth_date: string; gender: string; department_id: string; job_title: string;
  id_number: string; id_issue_date: string; id_issue_place: string; passport_number: string;
  address: string; email: string; phone: string; landline: string;
  base_salary: string; salary_coefficient: string; insurance_salary: string; allowance: string;
  personal_tax_code: string; dependents_count: string; contract_type: string;
  bank_account: string; bank_id: string; bank_branch: string;
};

function initFrom(p?: PartyLite | null): EmpForm {
  const g = (p ?? {}) as Record<string, unknown>;
  const s = (k: string) => (g[k] == null ? "" : String(g[k]));
  return {
    is_customer: Number(g.is_customer) === 1, is_supplier: Number(g.is_supplier) === 1,
    code: p?.code ?? "", name: p?.name ?? "", birth_date: s("birth_date"), gender: s("gender") || "male",
    department_id: s("department_id"), job_title: s("job_title"), id_number: s("id_number"),
    id_issue_date: s("id_issue_date"), id_issue_place: s("id_issue_place"), passport_number: s("passport_number"),
    address: p?.address ?? "", email: p?.email ?? "", phone: p?.phone ?? "", landline: s("landline"),
    base_salary: s("base_salary"), salary_coefficient: s("salary_coefficient"), insurance_salary: s("insurance_salary"),
    allowance: s("allowance"), personal_tax_code: s("personal_tax_code"), dependents_count: s("dependents_count"),
    contract_type: s("contract_type"), bank_account: s("bank_account"), bank_id: s("bank_id"), bank_branch: s("bank_branch"),
  };
}

const lb: CSSProperties = { display: "block", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4 };
const fi: CSSProperties = { width: "100%", height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 9px", fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
const fiNum: CSSProperties = { ...fi, textAlign: "right", fontVariantNumeric: "tabular-nums" };
const req: CSSProperties = { color: "var(--tk-danger)" };

export function EmployeeFormDialog({ mode = "create", party, onSaved, onClose }: {
  mode?: "create" | "edit"; party?: PartyLite | null; onSaved: (record: PartyLite, addNew: boolean) => void; onClose: () => void;
}) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [f, setF] = useState<EmpForm>(() => initFrom(party));
  const [deps, setDeps] = useState<Dependent[]>([]);
  const [bankAccts, setBankAccts] = useState<BankAcct[]>([]); // lưới TK ngân hàng nhiều dòng
  const [depForm, setDepForm] = useState<{ index: number | null } | null>(null); // modal người phụ thuộc
  const [tab, setTab] = useState<"contact" | "salary" | "bank" | "dependents">("contact");
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<EmpForm>) => setF((p) => ({ ...p, ...patch }));

  const depts = useQuery({ queryKey: ["departments", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/departments", { status: "active", limit: 500 }) });
  const banks = useQuery({ queryKey: ["banks", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/banks", { status: "active", limit: 500 }) });

  // Nạp người phụ thuộc + tài khoản ngân hàng khi sửa.
  useEffect(() => {
    if (mode === "edit" && party?.id) {
      api.get<{ items: Array<Record<string, string | null>> }>(`/parties/${party.id}/dependents`)
        .then((r) => setDeps(r.items.map((d) => {
          const base = emptyDependent();
          const out = { ...base };
          for (const k of Object.keys(base) as (keyof Dependent)[]) out[k] = d[k] ?? base[k];
          return out;
        }))).catch(() => {});
      api.get<{ items: Array<Record<string, string | null>> }>(`/parties/${party.id}/bank-accounts`)
        .then((r) => setBankAccts(r.items.map((b) => ({
          account_number: b.account_number ?? "", bank_id: b.bank_id ?? "", branch: b.branch ?? "", province: b.province ?? "",
        })))).catch(() => {});
    }
  }, [mode, party?.id]);

  async function doSave(addNew: boolean) {
    if (!f.code.trim()) { setTab("contact"); return toast.error("Chưa nhập mã nhân viên."); }
    if (!f.name.trim()) return toast.error("Chưa nhập tên nhân viên.");
    if (!f.contract_type) { setTab("salary"); return toast.error("Chưa chọn loại hợp đồng (bắt buộc để tính thuế TNCN)."); }
    setBusy(true);
    const filledDeps = deps.filter((d) => d.full_name.trim());
    const filledBanks = bankAccts.filter((b) => b.account_number.trim() || b.bank_id);
    const payload: Record<string, unknown> = {
      party_type: "employee", code: f.code.trim(), name: f.name.trim(),
      birth_date: f.birth_date || null, gender: f.gender || null, department_id: f.department_id || null,
      job_title: f.job_title.trim() || null, id_number: f.id_number.trim() || null,
      id_issue_date: f.id_issue_date || null, id_issue_place: f.id_issue_place.trim() || null,
      passport_number: f.passport_number.trim() || null,
      address: f.address.trim() || null, email: f.email.trim() || null, phone: f.phone.trim() || null, landline: f.landline.trim() || null,
      base_salary: toInt(f.base_salary), salary_coefficient: toInt(f.salary_coefficient), insurance_salary: toInt(f.insurance_salary),
      allowance: toInt(f.allowance), personal_tax_code: f.personal_tax_code.trim() || null,
      dependents_count: filledDeps.length || toInt(f.dependents_count) || null, contract_type: f.contract_type || null,
      is_customer: f.is_customer ? 1 : 0, is_supplier: f.is_supplier ? 1 : 0,
    };
    try {
      const res = mode === "edit" && party
        ? await api.put<{ item: PartyLite }>(`/parties/${party.id}`, payload)
        : await api.post<{ item: PartyLite }>("/parties", payload);
      // Lưu người phụ thuộc (thay toàn bộ) — gửi đủ field khai sinh/giấy tờ.
      await api.put(`/parties/${res.item.id}/dependents`, { items: filledDeps.map((d) => ({
        full_name: d.full_name.trim(), relationship: d.relationship || null, tax_code: d.tax_code || null,
        birth_date: d.birth_date || null, deduction_from: d.deduction_from || null, deduction_to: d.deduction_to || null,
        nationality: d.nationality || null, document_type: d.document_type || null, document_number: d.document_number || null,
        birth_book_no: d.birth_book_no || null, birth_country: d.birth_country || null,
        birth_province: d.birth_province || null, birth_district: d.birth_district || null, birth_ward: d.birth_ward || null,
      })) }).catch(() => {});
      // Lưu tài khoản ngân hàng (thay toàn bộ) — dòng đầu tự sync lên parties.bank_account.
      await api.put(`/parties/${res.item.id}/bank-accounts`, { items: filledBanks.map((b) => ({
        account_number: b.account_number.trim() || null, bank_id: b.bank_id || null,
        branch: b.branch.trim() || null, province: b.province.trim() || null,
      })) }).catch(() => {});
      toast.success(mode === "edit" ? "Đã cập nhật nhân viên." : "Đã tạo nhân viên.");
      if (addNew) { setF(initFrom(null)); setDeps([]); setBankAccts([]); setTab("contact"); onSaved(res.item, true); }
      else onSaved(res.item, false);
    } catch (e) {
      toast.error(e instanceof ApiError ? (e.code === "UNIQUE_CONFLICT" ? "Mã nhân viên đã tồn tại." : e.message) : "Không lưu được nhân viên.");
    } finally { setBusy(false); }
  }

  const TABS = [
    { k: "contact", l: "Thông tin liên hệ" }, { k: "salary", l: "Thông tin tiền lương" },
    { k: "bank", l: "Tài khoản ngân hàng" }, { k: "dependents", l: `Người phụ thuộc${deps.filter((d) => d.full_name.trim()).length ? ` (${deps.filter((d) => d.full_name.trim()).length})` : ""}` },
  ] as const;

  return (
    <SheetContent side="right" style={{ display: "flex", flexDirection: "column", gap: 0, padding: 0, width: 720, maxWidth: "100vw", background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "13.5px" }}>
      {/* Header + dual-role */}
      <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", flex: "none" }}>
        <SheetTitle style={{ fontSize: 16, fontWeight: 700, color: "var(--tk-text)" }}>Thông tin nhân viên</SheetTitle>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "12.5px", cursor: "pointer" }}>
          <input type="checkbox" checked={f.is_customer} onChange={(e) => set({ is_customer: e.target.checked })} style={{ width: 15, height: 15, accentColor: "var(--tk-primary)" }} />Là khách hàng
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "12.5px", cursor: "pointer" }}>
          <input type="checkbox" checked={f.is_supplier} onChange={(e) => set({ is_supplier: e.target.checked })} style={{ width: 15, height: 15, accentColor: "var(--tk-primary)" }} />Là nhà cung cấp
        </label>
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
        {/* Banner */}
        <div style={{ display: "flex", gap: 8, padding: "9px 12px", background: "var(--tk-success-soft)", border: "1px solid var(--tk-success-soft)", borderRadius: 8, fontSize: "11.5px", color: "var(--tk-muted)", lineHeight: 1.5 }}>
          Thông tin nhân viên phục vụ <b>đề nghị chi tạm ứng, đề nghị quyết toán, tính lương hàng tháng</b> và giảm trừ thuế TNCN.
        </div>

        {/* Phần chung */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
          <div><label style={lb}>Mã <span style={req}>*</span></label><input value={f.code} onChange={(e) => set({ code: e.target.value })} placeholder="NV00001" style={{ ...fi, fontVariantNumeric: "tabular-nums" }} /></div>
          <div style={{ gridColumn: "span 2" }}><label style={lb}>Tên <span style={req}>*</span></label><input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Họ và tên" style={fi} /></div>
          <div><label style={lb}>Ngày sinh</label><input type="date" value={f.birth_date} onChange={(e) => set({ birth_date: e.target.value })} style={fi} /></div>
          <div>
            <label style={lb}>Giới tính</label>
            <div style={{ display: "flex", gap: 14, height: 32, alignItems: "center" }}>
              {[["male", "Nam"], ["female", "Nữ"]].map(([v, t]) => (
                <label key={v} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: "12.5px", cursor: "pointer" }}>
                  <input type="radio" checked={f.gender === v} onChange={() => set({ gender: v })} style={{ accentColor: "var(--tk-primary)" }} />{t}
                </label>
              ))}
            </div>
          </div>
          <div><label style={lb}>Số CMND/CCCD</label><input value={f.id_number} onChange={(e) => set({ id_number: e.target.value })} style={{ ...fi, fontVariantNumeric: "tabular-nums" }} /></div>
          <div><label style={lb}>Đơn vị</label><select value={f.department_id} onChange={(e) => set({ department_id: e.target.value })} style={fi}><option value="">— Chọn —</option>{(depts.data?.items ?? []).map((d) => <option key={d.id} value={d.id}>{d.code} - {d.name}</option>)}</select></div>
          <div><label style={lb}>Ngày cấp</label><input type="date" value={f.id_issue_date} onChange={(e) => set({ id_issue_date: e.target.value })} style={fi} /></div>
          <div><label style={lb}>Số hộ chiếu</label><input value={f.passport_number} onChange={(e) => set({ passport_number: e.target.value })} style={fi} /></div>
          <div><label style={lb}>Chức danh</label><input value={f.job_title} onChange={(e) => set({ job_title: e.target.value })} placeholder="VD: Kế toán viên" style={fi} /></div>
          <div style={{ gridColumn: "span 2" }}><label style={lb}>Nơi cấp</label><input value={f.id_issue_place} onChange={(e) => set({ id_issue_place: e.target.value })} style={fi} /></div>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", gap: 2, borderBottom: "1px solid var(--tk-border)", marginTop: 4 }}>
          {TABS.map((t) => (
            <button key={t.k} type="button" onClick={() => setTab(t.k)} style={{ padding: "8px 14px", border: "none", borderBottom: `2px solid ${tab === t.k ? "var(--tk-primary)" : "transparent"}`, background: "transparent", color: tab === t.k ? "var(--tk-primary)" : "var(--tk-muted)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t.l}</button>
          ))}
        </div>

        {tab === "contact" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
            <div style={{ gridColumn: "span 3" }}><label style={lb}>Địa chỉ</label><input value={f.address} onChange={(e) => set({ address: e.target.value })} style={fi} /></div>
            <div><label style={lb}>Email</label><input value={f.email} onChange={(e) => set({ email: e.target.value })} style={fi} /></div>
            <div><label style={lb}>Điện thoại di động</label><input value={f.phone} onChange={(e) => set({ phone: e.target.value })} style={{ ...fi, fontVariantNumeric: "tabular-nums" }} /></div>
            <div><label style={lb}>ĐT cố định</label><input value={f.landline} onChange={(e) => set({ landline: e.target.value })} style={{ ...fi, fontVariantNumeric: "tabular-nums" }} /></div>
          </div>
        )}

        {tab === "salary" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div><label style={lb}>Lương thỏa thuận</label><input value={f.base_salary} onChange={(e) => set({ base_salary: e.target.value })} placeholder="0" style={fiNum} /></div>
            <div><label style={lb}>Hệ số lương (×1000)</label><input value={f.salary_coefficient} onChange={(e) => set({ salary_coefficient: e.target.value })} placeholder="VD 2340 = 2.34" style={fiNum} /></div>
            <div><label style={lb}>Lương đóng bảo hiểm</label><input value={f.insurance_salary} onChange={(e) => set({ insurance_salary: e.target.value })} placeholder="0" style={fiNum} /></div>
            <div><label style={lb}>Phụ cấp</label><input value={f.allowance} onChange={(e) => set({ allowance: e.target.value })} placeholder="0" style={fiNum} /></div>
            <div><label style={lb}>Mã số thuế cá nhân (TNCN)</label><input value={f.personal_tax_code} onChange={(e) => set({ personal_tax_code: e.target.value })} style={{ ...fi, fontVariantNumeric: "tabular-nums" }} /></div>
            <div><label style={lb}>Loại hợp đồng <span style={req}>*</span></label><select value={f.contract_type} onChange={(e) => set({ contract_type: e.target.value })} style={fi}><option value="">— Chọn —</option>{CONTRACT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
            <div><label style={lb}>Số người phụ thuộc</label><input value={deps.filter((d) => d.full_name.trim()).length ? String(deps.filter((d) => d.full_name.trim()).length) : f.dependents_count} onChange={(e) => set({ dependents_count: e.target.value })} disabled={deps.some((d) => d.full_name.trim())} title={deps.some((d) => d.full_name.trim()) ? "Tự đếm theo tab Người phụ thuộc" : ""} style={fiNum} /></div>
          </div>
        )}

        {tab === "bank" && (() => {
          const gh: CSSProperties = { padding: "7px 8px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
          const gtd: CSSProperties = { padding: "4px 6px", borderBottom: "1px solid var(--tk-border)" };
          const gi: CSSProperties = { width: "100%", height: 30, border: "1px solid transparent", borderRadius: 6, padding: "0 7px", fontSize: "12.5px", fontFamily: "inherit", background: "transparent", color: "var(--tk-text)", outline: "none" };
          const setBank = (i: number, patch: Partial<BankAcct>) => setBankAccts((arr) => arr.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          return (
            <div>
              <div style={{ border: "1px solid var(--tk-border)", borderRadius: 8, overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                  <thead><tr>
                    {["Số tài khoản", "Tên ngân hàng", "Chi nhánh", "Tỉnh/TP của ngân hàng", ""].map((h, i) => <th key={i} style={i === 4 ? { ...gh, width: 40 } : gh}>{h}</th>)}
                  </tr></thead>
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
                {bankAccts.length > 0 && <button type="button" onClick={() => setBankAccts([])} style={{ height: 30, padding: "0 12px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Xóa tất cả</button>}
              </div>
              <div style={{ marginTop: 8, fontSize: "11px", color: "var(--tk-faint)" }}>Tài khoản đầu tiên được dùng làm mặc định khi chi lương/thanh toán.</div>
            </div>
          );
        })()}

        {tab === "dependents" && (
          <div>
            <div style={{ border: "1px solid var(--tk-border)", borderRadius: 8, overflow: "auto" }}>
              <table style={{ width: "100%", minWidth: 640, borderCollapse: "separate", borderSpacing: 0, fontSize: "12.5px" }}>
                <thead><tr>
                  {["Họ và tên", "Quan hệ", "Ngày sinh", "Mã số thuế", "Loại giấy tờ", "Số giấy tờ", "Bắt đầu tính giảm trừ", ""].map((h, i) => (
                    <th key={i} style={{ padding: "7px 10px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {deps.length === 0 && <tr><td colSpan={8} style={{ padding: 22, textAlign: "center", color: "var(--tk-faint)", fontSize: "12px" }}>Không có người phụ thuộc.</td></tr>}
                  {deps.map((d, i) => {
                    const td: CSSProperties = { padding: "8px 10px", borderBottom: "1px solid var(--tk-border)", whiteSpace: "nowrap" };
                    const ym = (s: string) => { const [y, m] = (s || "").split("-"); return m ? `${m}/${y}` : "—"; };
                    return (
                      <tr key={i} className="tk-hv2" style={{ cursor: "pointer" }} onClick={() => setDepForm({ index: i })}>
                        <td style={{ ...td, fontWeight: 500 }}>{d.full_name || "(chưa đặt tên)"}</td>
                        <td style={{ ...td, color: "var(--tk-muted)" }}>{d.relationship || "—"}</td>
                        <td style={{ ...td, color: "var(--tk-muted)" }}>{d.birth_date || "—"}</td>
                        <td style={{ ...td, color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums" }}>{d.tax_code || "—"}</td>
                        <td style={{ ...td, color: "var(--tk-muted)" }}>{d.document_type ? (DOC_TYPE_LABELS[d.document_type] ?? d.document_type) : "—"}</td>
                        <td style={{ ...td, color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums" }}>{d.document_number || "—"}</td>
                        <td style={{ ...td, color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums" }}>{ym(d.deduction_from)}{d.deduction_to ? ` → ${ym(d.deduction_to)}` : ""}</td>
                        <td style={{ ...td, textAlign: "center" }} onClick={(e) => e.stopPropagation()}><button type="button" onClick={() => setDeps((arr) => arr.filter((_, j) => j !== i))} style={{ width: 24, height: 24, border: "none", borderRadius: 5, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button type="button" onClick={() => setDepForm({ index: null })} style={{ display: "flex", alignItems: "center", gap: 6, height: 30, padding: "0 12px", border: "1px dashed var(--tk-border2)", borderRadius: 7, background: "transparent", color: "var(--tk-primary)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Thêm người phụ thuộc</button>
              {deps.length > 0 && <button type="button" onClick={() => setDeps([])} style={{ height: 30, padding: "0 12px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Xóa tất cả</button>}
            </div>
            <div style={{ marginTop: 8, fontSize: "11px", color: "var(--tk-faint)" }}>Số người phụ thuộc dùng để giảm trừ gia cảnh khi tính thuế TNCN.</div>
          </div>
        )}
      </div>

      {/* Modal Người phụ thuộc (1:1 MISA) */}
      {depForm && (
        <DependentFormDialog
          initial={depForm.index != null ? deps[depForm.index] : null}
          onClose={() => setDepForm(null)}
          onSave={(dep, addNew) => {
            setDeps((arr) => {
              if (depForm.index != null) return arr.map((x, j) => (j === depForm.index ? dep : x));
              return [...arr, dep];
            });
            if (addNew && depForm.index == null) { /* modal tự reset, giữ mở để thêm tiếp */ }
            else setDepForm(null);
          }}
        />
      )}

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
