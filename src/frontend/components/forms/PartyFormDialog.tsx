import { useState, type CSSProperties, type ReactNode } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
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

const schema = z.object({
  code: z.string().trim().min(1, "Nhập mã đối tượng").max(64),
  name: z.string().trim().min(1, "Nhập tên đối tượng").max(255),
  party_type: z.enum(["customer", "supplier", "employee"]),
  tax_code: z.string().trim().max(64).optional().or(z.literal("")),
  phone: z.string().trim().max(64).optional().or(z.literal("")),
  email: z.string().trim().email("Email không hợp lệ").max(255).optional().or(z.literal("")),
});
type FormValues = z.infer<typeof schema>;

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
    },
  });

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = form;

  async function onSubmit(values: FormValues) {
    const payload = {
      code: values.code.trim(),
      name: values.name,
      party_type: values.party_type,
      tax_code: values.tax_code?.trim() || null,
      phone: values.phone?.trim() || null,
      email: values.email?.trim() || null,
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
      style={{ display: "flex", flexDirection: "column", gap: 0, padding: 0, width: 380, maxWidth: "100vw", background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "13.5px" }}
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
