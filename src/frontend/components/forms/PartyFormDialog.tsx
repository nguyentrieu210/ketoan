import { useState, type CSSProperties, type ReactNode } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { SheetContent, SheetTitle, SheetDescription, SheetClose } from "@/components/ui/sheet";

/* ============================================================================
 * Form gốc Đối tượng công nợ (KH/NCC/NV) — port 1:1 sang side panel (Sheet phải)
 * theo design Toka masters/MasterSidePanel.vue (inline-style + --tk-*, base 13.5px).
 * GIỮ NGUYÊN wiring REST KeToan + logic: POST /parties · PUT /parties/:id (contract
 * {ok,data:{item}}). Trả <SheetContent> — nơi gọi (PartiesPage / QuickAddPartyDialog /
 * LinkField) bọc <Sheet>/<Dialog> cùng primitive @radix-ui/react-dialog nên tương thích.
 * ========================================================================== */

/**
 * Đối tượng công nợ (KH/NCC/NV) — KHỚP contract backend routes/parties.ts:
 * field `code` / `name` / `party_type` (chữ THƯỜNG: customer|supplier|employee|other).
 */
export type PartyLite = {
  id: string;
  code: string;
  name: string;
  party_type?: string | null;
  tax_code?: string | null;
  phone?: string | null;
  email?: string | null;
  // Phase 2: field mở rộng (đọc khi sửa) — đều optional để quick-add vẫn chạy.
  address?: string | null;
  is_organization?: number | null;
  group_id?: string | null;
  salesperson_id?: string | null;
  credit_limit?: number | null;
  payment_days?: number | null;
  ar_account_id?: string | null;
  ap_account_id?: string | null;
  foreign_name?: string | null;
  contact_person?: string | null;
  website?: string | null;
  invoice_email?: string | null;
  bank_account?: string | null;
  id_number?: string | null;
  // Nhân viên (0020)
  birth_date?: string | null;
  gender?: string | null;
  department_id?: string | null;
  job_title?: string | null;
  id_issue_date?: string | null;
  id_issue_place?: string | null;
  passport_number?: string | null;
  landline?: string | null;
  base_salary?: number | null;
  salary_coefficient?: number | null;
  insurance_salary?: number | null;
  allowance?: number | null;
  personal_tax_code?: string | null;
  dependents_count?: number | null;
  contract_type?: string | null;
  bank_id?: string | null;
  bank_branch?: string | null;
  is_customer?: number | null;
  is_supplier?: number | null;
};

/** 3 loại đối tượng lập tay ở core (backend còn có "other" cho hệ thống). */
const PARTY_TYPES = [
  { value: "customer", label: "Khách hàng (131)" },
  { value: "supplier", label: "Nhà cung cấp (331)" },
  { value: "employee", label: "Nhân viên (141/334)" },
] as const;

export type PartyType = (typeof PARTY_TYPES)[number]["value"];

const FORM_TYPE_VALUES = PARTY_TYPES.map((t) => t.value) as readonly string[];

/** party_type từ backend (có thể "other") → 1 trong 3 loại form chọn được. */
function coerceType(t: string | null | undefined, fallback: PartyType): PartyType {
  return t && FORM_TYPE_VALUES.includes(t) ? (t as PartyType) : fallback;
}

const PARTY_ERR: Record<string, string> = {
  UNIQUE_CONFLICT: "Mã đối tượng đã tồn tại trong công ty.",
  VALIDATION_ERROR: "Dữ liệu chưa hợp lệ.",
};
function partyErrorMessage(e: unknown): string {
  if (e instanceof ApiError) return PARTY_ERR[e.code] ?? e.message;
  return "Không lưu được đối tượng.";
}

/** Nhãn/option đối tượng: mã (đậm) + tên. Dùng chung cho LinkField parties. */
export function renderPartyOption(p: PartyLite): ReactNode {
  return (
    <>
      <span className="shrink-0 font-semibold tabular-nums text-primary">{p.code}</span>
      <span className="truncate">{p.name}</span>
    </>
  );
}

const optStr = z.string().trim().optional().or(z.literal(""));
const schema = z.object({
  code: z.string().trim().min(1, "Nhập mã đối tượng").max(64),
  name: z.string().trim().min(1, "Nhập tên đối tượng").max(255),
  party_type: z.enum(["customer", "supplier", "employee"]),
  tax_code: z.string().trim().max(64).optional().or(z.literal("")),
  phone: z.string().trim().max(64).optional().or(z.literal("")),
  email: z.string().trim().email("Email không hợp lệ").max(255).optional().or(z.literal("")),
  // Phase 2
  address: optStr,
  is_organization: z.enum(["1", "0", ""]).optional(),
  group_id: optStr,
  salesperson_id: optStr,
  account_id: optStr, // TK công nợ ngầm định (131 nếu KH, 331 nếu NCC)
  credit_limit: optStr,
  payment_days: optStr,
  contact_person: optStr,
  website: optStr,
  invoice_email: z.string().trim().email("Email không hợp lệ").max(255).optional().or(z.literal("")),
  bank_account: optStr,
  id_number: optStr,
  foreign_name: optStr,
});
type FormValues = z.infer<typeof schema>;

const toIntOrNull = (s?: string) => { const n = Math.round(Number(String(s ?? "").replace(/[^\d]/g, ""))); return Number.isFinite(n) && n > 0 ? n : null; };

export type PartyFormDialogProps = {
  mode?: "create" | "edit";
  party?: PartyLite | null;
  /** Điền sẵn tên (từ khoá gõ ở LinkField). */
  defaultName?: string;
  /** Loại đối tượng mặc định khi tạo. */
  defaultType?: PartyType;
  onSaved: (record: PartyLite) => void;
};

/* --- style tokens dùng chung (khớp MasterSidePanel.vue) --- */
const lb: CSSProperties = { display: "block", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 5 };
const fi: CSSProperties = { width: "100%", height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 9px", fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
const fiNum: CSSProperties = { ...fi, fontVariantNumeric: "tabular-nums" };
const errStyle: CSSProperties = { fontSize: 11, color: "var(--tk-danger)", marginTop: 4 };
const sectionLb: CSSProperties = { fontSize: 11, fontWeight: 700, color: "var(--tk-faint)", textTransform: "uppercase", letterSpacing: ".05em", marginTop: 4, marginBottom: -2, borderTop: "1px solid var(--tk-border)", paddingTop: 10 };

/**
 * Form gốc Đối tượng công nợ (KH/NCC/NV) — side panel Sheet phải. Mã, tên, loại,
 * MST, điện thoại, email. POST/PUT /api/parties.
 */
export function PartyFormDialog({
  mode = "create",
  party,
  defaultName,
  defaultType = "customer",
  onSaved,
}: PartyFormDialogProps) {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      code: party?.code ?? "",
      name: party?.name ?? defaultName ?? "",
      party_type: coerceType(party?.party_type, defaultType),
      tax_code: party?.tax_code ?? "",
      phone: party?.phone ?? "",
      email: party?.email ?? "",
      address: party?.address ?? "",
      is_organization: party?.is_organization == null ? "" : party.is_organization === 0 ? "0" : "1",
      group_id: party?.group_id ?? "",
      salesperson_id: party?.salesperson_id ?? "",
      account_id: party?.ar_account_id ?? party?.ap_account_id ?? "",
      credit_limit: party?.credit_limit != null ? String(party.credit_limit) : "",
      payment_days: party?.payment_days != null ? String(party.payment_days) : "",
      contact_person: party?.contact_person ?? "",
      website: party?.website ?? "",
      invoice_email: party?.invoice_email ?? "",
      bank_account: party?.bank_account ?? "",
      id_number: party?.id_number ?? "",
      foreign_name: party?.foreign_name ?? "",
    },
  });

  const {
    register,
    control,
    watch,
    handleSubmit,
    formState: { errors },
  } = form;

  const watchType = watch("party_type");
  const isEmployee = watchType === "employee";
  // Dropdown FK — chỉ tải khi có company. Nhóm lọc theo loại; NV bán hàng lấy employees;
  // TK công nợ ngầm định lọc 131 (KH) / 331 (NCC).
  const groupsQuery = useQuery({
    queryKey: ["party-groups", currentId, watchType], enabled: !!currentId && (watchType === "customer" || watchType === "supplier"), retry: false,
    queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/party-groups", { group_type: watchType, limit: 500 }),
  });
  const employeesQuery = useQuery({
    queryKey: ["parties-emp", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/parties", { party_type: "employee", limit: 500 }),
  });
  const acctPrefix = watchType === "supplier" ? "331" : "131";
  const acctQuery = useQuery({
    queryKey: ["accounts-debt", currentId, acctPrefix], enabled: !!currentId && !isEmployee, retry: false,
    queryFn: () => api.get<{ items: Array<{ id: string; account_number: string | null; account_name: string; is_group: number; deleted_at: string | null }> }>("/accounts", { q: acctPrefix, limit: 500 }),
  });
  const debtAccounts = (acctQuery.data?.items ?? []).filter((a) => a.is_group === 0 && !a.deleted_at && (a.account_number ?? "").startsWith(acctPrefix));

  async function onSubmit(values: FormValues) {
    const acct = values.account_id?.trim() || null;
    const payload = {
      code: values.code.trim(),
      name: values.name,
      party_type: values.party_type,
      tax_code: values.tax_code?.trim() || null,
      phone: values.phone?.trim() || null,
      email: values.email?.trim() || null,
      address: values.address?.trim() || null,
      is_organization: values.is_organization === "" || values.is_organization == null ? null : Number(values.is_organization),
      group_id: values.group_id?.trim() || null,
      salesperson_id: values.salesperson_id?.trim() || null,
      // 1 dropdown TK công nợ → gán vào ar (KH) hoặc ap (NCC) theo loại.
      ar_account_id: values.party_type === "customer" ? acct : null,
      ap_account_id: values.party_type === "supplier" ? acct : null,
      credit_limit: toIntOrNull(values.credit_limit),
      payment_days: toIntOrNull(values.payment_days),
      contact_person: values.contact_person?.trim() || null,
      website: values.website?.trim() || null,
      invoice_email: values.invoice_email?.trim() || null,
      bank_account: values.bank_account?.trim() || null,
      id_number: values.id_number?.trim() || null,
      foreign_name: values.foreign_name?.trim() || null,
    };
    setSubmitting(true);
    try {
      const res =
        mode === "edit" && party
          ? await api.put<{ item: PartyLite }>(`/parties/${party.id}`, payload)
          : await api.post<{ item: PartyLite }>("/parties", payload);
      toast.success(mode === "edit" ? "Đã cập nhật đối tượng." : "Đã tạo đối tượng.");
      void qc.invalidateQueries({ queryKey: ["parties"] });
      onSaved(res.item);
    } catch (e) {
      toast.error(partyErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SheetContent
      side="right"
      style={{ display: "flex", flexDirection: "column", gap: 0, padding: 0, width: 440, maxWidth: "100vw", background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "13.5px" }}
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", borderBottom: "1px solid var(--tk-border)", flex: "none" }}>
        <SheetTitle style={{ fontSize: 14, fontWeight: 600, color: "var(--tk-text)" }}>
          {mode === "edit" ? "Sửa đối tượng" : "Thêm đối tượng"}
        </SheetTitle>
        <SheetDescription style={{ fontSize: "11.5px", color: "var(--tk-faint)", margin: 0 }}>Khách hàng / Nhà cung cấp</SheetDescription>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        <div style={{ flex: 1, overflow: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "130px 1fr", gap: 10 }}>
            <div>
              <label style={lb}>Mã đối tượng</label>
              <input {...register("code")} placeholder="Vd KH001" style={fiNum} />
              {errors.code && <div style={errStyle}>{errors.code.message}</div>}
            </div>
            <div>
              <label style={lb}>Tên đối tượng</label>
              <input {...register("name")} placeholder="Vd Công ty TNHH ABC" style={fi} />
              {errors.name && <div style={errStyle}>{errors.name.message}</div>}
            </div>
          </div>

          <div>
            <label style={lb}>Loại đối tượng</label>
            <Controller
              control={control}
              name="party_type"
              render={({ field }) => (
                <select value={field.value} onChange={(e) => field.onChange(e.target.value)} style={fi}>
                  {PARTY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              )}
            />
          </div>

          <div>
            <label style={lb}>Mã số thuế (MST)</label>
            <input {...register("tax_code")} placeholder="Vd 0312345678" style={fiNum} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <label style={lb}>Điện thoại</label>
              <input {...register("phone")} placeholder="Vd 0901234567" style={fiNum} />
            </div>
            <div>
              <label style={lb}>Email</label>
              <input {...register("email")} type="email" placeholder="Vd ketoan@abc.vn" style={fi} />
              {errors.email && <div style={errStyle}>{errors.email.message}</div>}
            </div>
          </div>

          <div>
            <label style={lb}>Địa chỉ</label>
            <input {...register("address")} placeholder="Địa chỉ trụ sở" style={fi} />
          </div>

          {/* Phân loại + nhóm */}
          <div style={sectionLb}>Phân loại</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <label style={lb}>{isEmployee ? "Loại" : "Tổ chức / Cá nhân"}</label>
              <select {...register("is_organization")} style={fi}>
                <option value="">—</option>
                <option value="1">Tổ chức</option>
                <option value="0">Cá nhân</option>
              </select>
            </div>
            {!isEmployee && (
              <div>
                <label style={lb}>Nhóm {watchType === "supplier" ? "NCC" : "khách hàng"}</label>
                <select {...register("group_id")} style={fi}>
                  <option value="">— Không —</option>
                  {(groupsQuery.data?.items ?? []).map((g) => <option key={g.id} value={g.id}>{g.code} - {g.name}</option>)}
                </select>
              </div>
            )}
          </div>

          {/* Công nợ (chỉ KH/NCC) */}
          {!isEmployee && (
            <>
              <div style={sectionLb}>Công nợ</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={lb}>Hạn mức nợ (VND)</label>
                  <input {...register("credit_limit")} placeholder="0" style={fiNum} />
                </div>
                <div>
                  <label style={lb}>Số ngày được nợ</label>
                  <input {...register("payment_days")} placeholder="Vd 30" style={fiNum} />
                </div>
              </div>
              <div>
                <label style={lb}>TK công nợ ngầm định ({acctPrefix})</label>
                <select {...register("account_id")} style={fi}>
                  <option value="">— Mặc định {acctPrefix} —</option>
                  {debtAccounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}
                </select>
              </div>
            </>
          )}

          {/* Mở rộng */}
          <div style={sectionLb}>Thông tin thêm</div>
          <div>
            <label style={lb}>{isEmployee ? "Chức danh / phụ trách" : "Nhân viên phụ trách"}</label>
            <select {...register("salesperson_id")} style={fi}>
              <option value="">— Không —</option>
              {(employeesQuery.data?.items ?? []).map((e) => <option key={e.id} value={e.id}>{e.code} - {e.name}</option>)}
            </select>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div><label style={lb}>Người liên hệ</label><input {...register("contact_person")} style={fi} /></div>
            <div><label style={lb}>{isEmployee ? "CMND/CCCD" : "Số TK ngân hàng"}</label><input {...register(isEmployee ? "id_number" : "bank_account")} style={fiNum} /></div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div><label style={lb}>Website</label><input {...register("website")} style={fi} /></div>
            <div><label style={lb}>Email nhận HĐĐT</label><input {...register("invoice_email")} type="email" style={fi} />{errors.invoice_email && <div style={errStyle}>{errors.invoice_email.message}</div>}</div>
          </div>
          <div>
            <label style={lb}>Tên khác / viết tắt</label>
            <input {...register("foreign_name")} style={fi} />
          </div>
        </div>

        {/* Footer */}
        <div style={{ display: "flex", gap: 8, padding: "12px 16px", borderTop: "1px solid var(--tk-border)", flex: "none" }}>
          <div style={{ flex: 1 }} />
          <SheetClose asChild>
            <button type="button" style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Hủy</button>
          </SheetClose>
          <button type="submit" disabled={submitting} style={{ height: 34, padding: "0 20px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: submitting ? 0.6 : 1, fontFamily: "inherit" }}>
            {submitting ? "Đang lưu…" : "Cất"}
          </button>
        </div>
      </form>
    </SheetContent>
  );
}
