import { useState, type CSSProperties, type ReactNode } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { LinkField } from "@/components/kit/LinkField";
import { SheetContent, SheetTitle, SheetDescription, SheetClose } from "@/components/ui/sheet";

/* ============================================================================
 * Form gốc Tài khoản (COA) — port 1:1 sang side panel (Sheet phải) theo design
 * Toka masters/MasterSidePanel.vue (inline-style + --tk-*, base 13.5px). GIỮ NGUYÊN
 * wiring REST KeToan + logic: POST /accounts · PUT /accounts/:id (chặn sửa số hiệu
 * khi đã có GL → ACCOUNT_HAS_GL 409), TK cha = LinkField accounts is_group=1 (nested
 * create). Trả <SheetContent>; nơi gọi (AccountsPage/LinkField) bọc <Sheet>/<Dialog>
 * cùng primitive @radix-ui/react-dialog nên tương thích cả hai.
 * ========================================================================== */

/** Bản ghi tài khoản tối thiểu dùng cho LinkField + form (khớp accounts backend). */
export type AccountLite = {
  id: string;
  account_code: string;
  account_number: string | null;
  account_name: string;
  account_type?: string | null;
  root_type?: string | null;
  parent_account_id?: string | null;
  is_group?: number;
  status?: string;
};

const ROOT_TYPES = [
  { value: "Asset", label: "Tài sản" },
  { value: "Liability", label: "Nợ phải trả" },
  { value: "Equity", label: "Vốn chủ sở hữu" },
  { value: "Income", label: "Doanh thu" },
  { value: "Expense", label: "Chi phí" },
] as const;

/** root_type (viết hoa) → account_type (chữ thường) khớp enum backend. */
const ROOT_TO_TYPE: Record<string, string> = {
  Asset: "asset",
  Liability: "liability",
  Equity: "equity",
  Income: "income",
  Expense: "expense",
};

const ACCOUNT_ERR: Record<string, string> = {
  UNIQUE_CONFLICT: "Số hiệu tài khoản đã tồn tại trong công ty.",
  ACCOUNT_HAS_GL: "Tài khoản đã phát sinh sổ cái — không đổi được số hiệu/loại.",
  ACCOUNT_PARENT_NOT_FOUND: "Tài khoản cha không hợp lệ.",
  VALIDATION_ERROR: "Dữ liệu chưa hợp lệ.",
};
function accountErrorMessage(e: unknown): string {
  if (e instanceof ApiError) return ACCOUNT_ERR[e.code] ?? e.message;
  return "Không lưu được tài khoản.";
}

/** Vẽ 1 option/nhãn tài khoản: số hiệu (đậm, primary) + tên. Dùng chung cho mọi LinkField accounts. */
export function renderAccountOption(a: AccountLite): ReactNode {
  return (
    <>
      <span className="shrink-0 font-semibold tabular-nums text-primary">{a.account_number ?? a.account_code}</span>
      <span className="truncate">{a.account_name}</span>
    </>
  );
}

const schema = z.object({
  account_number: z.string().trim().min(1, "Nhập số hiệu tài khoản").max(64),
  account_name: z.string().trim().min(1, "Nhập tên tài khoản").max(255),
  root_type: z.enum(["Asset", "Liability", "Equity", "Income", "Expense"]),
  parent_account_id: z.string().nullable(),
  is_group: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

export type AccountFormDialogProps = {
  mode?: "create" | "edit";
  /** Bản ghi cần sửa (mode="edit"). */
  account?: AccountLite | null;
  /** Điền sẵn tên (từ khoá gõ ở LinkField). */
  defaultName?: string;
  /** Giá trị is_group mặc định khi tạo (JournalGrid ép TK chi tiết = false). */
  defaultIsGroup?: boolean;
  /** Khoá công tắc is_group (vd tạo TK chi tiết từ lưới hạch toán). */
  lockIsGroup?: boolean;
  /** Gọi sau khi lưu thành công — trả bản ghi để nơi gọi tự chọn/đóng. */
  onSaved: (record: AccountLite) => void;
};

/* --- style tokens dùng chung (khớp MasterSidePanel.vue) --- */
const lb: CSSProperties = { display: "block", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 5 };
const fi: CSSProperties = { width: "100%", height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 9px", fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
const fiNum: CSSProperties = { ...fi, fontWeight: 600, fontVariantNumeric: "tabular-nums" };
const errStyle: CSSProperties = { fontSize: 11, color: "var(--tk-danger)", marginTop: 4 };
const hint: CSSProperties = { fontSize: 11, color: "var(--tk-faint)", marginTop: 4, lineHeight: 1.5 };

/**
 * Form gốc Tài khoản (COA) — side panel Sheet phải. Số hiệu, tên, loại (root_type/
 * account_type), TK cha (LinkField accounts is_group=1 — nested link), is_group.
 */
export function AccountFormDialog({
  mode = "create",
  account,
  defaultName,
  defaultIsGroup = false,
  lockIsGroup = false,
  onSaved,
}: AccountFormDialogProps) {
  const qc = useQueryClient();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      account_number: account?.account_number ?? account?.account_code ?? "",
      account_name: account?.account_name ?? defaultName ?? "",
      root_type: (account?.root_type as FormValues["root_type"]) ?? "Asset",
      parent_account_id: account?.parent_account_id ?? null,
      is_group: account ? account.is_group === 1 : defaultIsGroup,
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
      account_code: values.account_number,
      account_number: values.account_number,
      account_name: values.account_name,
      root_type: values.root_type,
      account_type: ROOT_TO_TYPE[values.root_type],
      parent_account_id: values.parent_account_id || null,
      is_group: values.is_group,
      status: account?.status ?? "active",
    };
    setSubmitting(true);
    try {
      const res =
        mode === "edit" && account
          ? await api.put<{ item: AccountLite }>(`/accounts/${account.id}`, payload)
          : await api.post<{ item: AccountLite }>("/accounts", payload);
      toast.success(mode === "edit" ? "Đã cập nhật tài khoản." : "Đã tạo tài khoản.");
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      onSaved(res.item);
    } catch (e) {
      toast.error(accountErrorMessage(e));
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
          {mode === "edit" ? "Sửa tài khoản" : "Thêm tài khoản"}
        </SheetTitle>
        <SheetDescription style={{ fontSize: "11.5px", color: "var(--tk-faint)", margin: 0 }}>Hệ thống tài khoản</SheetDescription>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        <div style={{ flex: 1, overflow: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 10 }}>
            <div>
              <label style={lb}>Số hiệu</label>
              <input {...register("account_number")} placeholder="Vd 1111" style={fiNum} />
              {errors.account_number && <div style={errStyle}>{errors.account_number.message}</div>}
            </div>
            <div>
              <label style={lb}>Tên tài khoản</label>
              <input {...register("account_name")} placeholder="Vd Tiền mặt tại quỹ" style={fi} />
              {errors.account_name && <div style={errStyle}>{errors.account_name.message}</div>}
            </div>
          </div>

          <div>
            <label style={lb}>Loại tài khoản</label>
            <Controller
              control={control}
              name="root_type"
              render={({ field }) => (
                <select value={field.value} onChange={(e) => field.onChange(e.target.value)} style={fi}>
                  {ROOT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              )}
            />
          </div>

          <div>
            <label style={lb}>Tài khoản cha</label>
            <Controller
              control={control}
              name="parent_account_id"
              render={({ field }) => (
                <LinkField<AccountLite>
                  resource="accounts"
                  value={field.value}
                  onChange={(id) => field.onChange(id || null)}
                  params={{ is_group: "1" }}
                  renderOption={renderAccountOption}
                  placeholder="— Không (tài khoản gốc) —"
                  searchPlaceholder="Tìm tài khoản tổng hợp…"
                  emptyText="Không thấy tài khoản nhóm."
                  createLabel="Tạo tài khoản nhóm"
                  createForm={(query, onCreated) => (
                    <AccountFormDialog
                      mode="create"
                      defaultName={query}
                      defaultIsGroup
                      lockIsGroup
                      onSaved={(rec) => onCreated(rec)}
                    />
                  )}
                />
              )}
            />
            <div style={hint}>Bỏ trống nếu là tài khoản cấp gốc. Chọn cha là tài khoản nhóm (tổng hợp).</div>
          </div>

          <div style={{ opacity: lockIsGroup ? 0.7 : 1 }}>
            <Controller
              control={control}
              name="is_group"
              render={({ field }) => (
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: lockIsGroup ? "not-allowed" : "pointer", fontSize: "12.5px", color: "var(--tk-text)" }}>
                  <input
                    type="checkbox"
                    checked={field.value}
                    disabled={lockIsGroup}
                    onChange={(e) => field.onChange(e.target.checked)}
                    style={{ width: 15, height: 15, accentColor: "var(--tk-primary)", cursor: lockIsGroup ? "not-allowed" : "pointer" }}
                  />
                  Tài khoản tổng hợp (nhóm)
                </label>
              )}
            />
            <div style={hint}>Bật nếu là TK cha; chỉ TK chi tiết mới được hạch toán trực tiếp.</div>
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
