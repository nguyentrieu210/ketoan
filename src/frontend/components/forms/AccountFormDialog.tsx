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
  // Khối 3 (0025): chi tiết TK 1:1 MISA.
  nature: z.enum(["", "debit", "credit", "dual", "none"]),
  description: z.string(),
  is_foreign_currency: z.boolean(),
  english_name: z.string(),
  chinese_name: z.string(),
  korean_name: z.string(),
  track_party: z.boolean(), track_cost_center: z.boolean(), track_sales_order: z.boolean(),
  track_purchase_contract: z.boolean(), track_dept: z.boolean(), track_cashflow: z.boolean(),
  track_bank_account: z.boolean(), track_project: z.boolean(), track_sales_contract: z.boolean(),
  track_expense_item: z.boolean(), track_stat_code: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

const NATURES = [
  { value: "", label: "— Chọn —" }, { value: "debit", label: "Dư Nợ" },
  { value: "credit", label: "Dư Có" }, { value: "dual", label: "Lưỡng tính" },
  { value: "none", label: "Không có số dư" },
] as const;
// Mức kiểm tra từng chiều theo dõi (giống MISA: chỉ cảnh báo vs bắt buộc nhập).
const TRACK_MODES = [
  { value: "warn", label: "Chỉ cảnh báo" },
  { value: "required", label: "Bắt buộc" },
] as const;
const TRACK_FLAGS: { key: keyof FormValues; label: string }[] = [
  { key: "track_party", label: "Đối tượng" }, { key: "track_cost_center", label: "Đối tượng THCP" },
  { key: "track_sales_order", label: "Đơn đặt hàng" }, { key: "track_purchase_contract", label: "Hợp đồng mua" },
  { key: "track_dept", label: "Đơn vị" }, { key: "track_cashflow", label: "Mục thu/chi" },
  { key: "track_bank_account", label: "Tài khoản ngân hàng" }, { key: "track_project", label: "Công trình" },
  { key: "track_sales_contract", label: "Hợp đồng bán" }, { key: "track_expense_item", label: "Khoản mục CP" },
  { key: "track_stat_code", label: "Mã thống kê" },
];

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

  const a = (account ?? {}) as Record<string, unknown>;
  const flag0 = (k: string) => Number(a[k]) === 1;
  const str0 = (k: string) => (a[k] == null ? "" : String(a[k]));
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      account_number: account?.account_number ?? account?.account_code ?? "",
      account_name: account?.account_name ?? defaultName ?? "",
      root_type: (account?.root_type as FormValues["root_type"]) ?? "Asset",
      parent_account_id: account?.parent_account_id ?? null,
      is_group: account ? account.is_group === 1 : defaultIsGroup,
      nature: (str0("nature") as FormValues["nature"]) || "",
      description: str0("description"), is_foreign_currency: flag0("is_foreign_currency"),
      english_name: str0("english_name"), chinese_name: str0("chinese_name"), korean_name: str0("korean_name"),
      track_party: flag0("track_party"), track_cost_center: flag0("track_cost_center"), track_sales_order: flag0("track_sales_order"),
      track_purchase_contract: flag0("track_purchase_contract"), track_dept: flag0("track_dept"), track_cashflow: flag0("track_cashflow"),
      track_bank_account: flag0("track_bank_account"), track_project: flag0("track_project"), track_sales_contract: flag0("track_sales_contract"),
      track_expense_item: flag0("track_expense_item"), track_stat_code: flag0("track_stat_code"),
    },
  });

  // Mức kiểm tra từng chiều (JSON track_config) — state riêng ngoài RHF.
  const [trackModes, setTrackModes] = useState<Record<string, string>>(() => {
    try { return JSON.parse(str0("track_config") || "{}") as Record<string, string>; } catch { return {}; }
  });
  const setMode = (k: string, v: string) => setTrackModes((m) => ({ ...m, [k]: v }));

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = form;

  async function onSubmit(values: FormValues, addNew = false) {
    const b01 = (v: boolean) => (v ? 1 : 0);
    const payload = {
      account_code: values.account_number,
      account_number: values.account_number,
      account_name: values.account_name,
      root_type: values.root_type,
      account_type: ROOT_TO_TYPE[values.root_type],
      parent_account_id: values.parent_account_id || null,
      is_group: values.is_group,
      status: account?.status ?? "active",
      // Khối 3 (0025)
      nature: values.nature || null,
      description: values.description.trim() || null,
      is_foreign_currency: b01(values.is_foreign_currency),
      english_name: values.english_name.trim() || null,
      chinese_name: values.chinese_name.trim() || null,
      korean_name: values.korean_name.trim() || null,
      track_party: b01(values.track_party), track_cost_center: b01(values.track_cost_center), track_sales_order: b01(values.track_sales_order),
      track_purchase_contract: b01(values.track_purchase_contract), track_dept: b01(values.track_dept), track_cashflow: b01(values.track_cashflow),
      track_bank_account: b01(values.track_bank_account), track_project: b01(values.track_project), track_sales_contract: b01(values.track_sales_contract),
      track_expense_item: b01(values.track_expense_item), track_stat_code: b01(values.track_stat_code),
      // Mức kiểm tra: chỉ lưu mode cho chiều đang bật (mặc định 'warn').
      track_config: JSON.stringify(Object.fromEntries(
        TRACK_FLAGS.filter((fl) => (values as Record<string, unknown>)[fl.key]).map((fl) => [fl.key, trackModes[fl.key] ?? "warn"]),
      )),
    };
    setSubmitting(true);
    try {
      const res =
        mode === "edit" && account
          ? await api.put<{ item: AccountLite }>(`/accounts/${account.id}`, payload)
          : await api.post<{ item: AccountLite }>("/accounts", payload);
      toast.success(mode === "edit" ? "Đã cập nhật tài khoản." : "Đã tạo tài khoản.");
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      if (addNew && mode === "create") { reset(); setTrackModes({}); } // giữ mở, xóa form để thêm tiếp
      else onSaved(res.item);
    } catch (e) {
      toast.error(accountErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SheetContent
      side="right"
      style={{ display: "flex", flexDirection: "column", gap: 0, padding: 0, width: 560, maxWidth: "100vw", background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "13.5px" }}
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", borderBottom: "1px solid var(--tk-border)", flex: "none" }}>
        <SheetTitle style={{ fontSize: 14, fontWeight: 600, color: "var(--tk-text)" }}>
          {mode === "edit" ? "Sửa tài khoản" : "Thêm tài khoản"}
        </SheetTitle>
        <SheetDescription style={{ fontSize: "11.5px", color: "var(--tk-faint)", margin: 0 }}>Hệ thống tài khoản</SheetDescription>
      </div>

      <form onSubmit={handleSubmit((v) => onSubmit(v, false))} style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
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

          {/* Tính chất + hạch toán ngoại tệ */}
          <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 10 }}>
            <div>
              <label style={lb}>Tính chất</label>
              <Controller control={control} name="nature" render={({ field }) => (
                <select value={field.value} onChange={(e) => field.onChange(e.target.value)} style={fi}>{NATURES.map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}</select>
              )} />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, alignSelf: "end", height: 32, cursor: "pointer", fontSize: "12.5px" }}>
              <Controller control={control} name="is_foreign_currency" render={({ field }) => (
                <input type="checkbox" checked={field.value} onChange={(e) => field.onChange(e.target.checked)} style={{ width: 15, height: 15, accentColor: "var(--tk-primary)" }} />
              )} />
              Có hạch toán ngoại tệ
            </label>
          </div>

          <div>
            <label style={lb}>Diễn giải</label>
            <textarea {...register("description")} rows={2} style={{ ...fi, height: "auto", padding: "7px 9px", resize: "vertical" }} />
          </div>

          {/* Theo dõi chi tiết theo (11 chiều) */}
          <div style={{ border: "1px solid var(--tk-border)", borderRadius: 9, padding: "10px 12px" }}>
            <div style={{ fontSize: "11.5px", fontWeight: 700, marginBottom: 8 }}>Theo dõi chi tiết theo</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 16px" }}>
              {TRACK_FLAGS.map((fl) => (
                <Controller key={fl.key} control={control} name={fl.key} render={({ field }) => {
                  const on = !!field.value;
                  return (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", fontSize: "12px", color: "var(--tk-text)", flex: 1, minWidth: 0 }}>
                        <input type="checkbox" checked={on} onChange={(e) => field.onChange(e.target.checked)} style={{ width: 14, height: 14, accentColor: "var(--tk-primary)", flexShrink: 0 }} />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{fl.label}</span>
                      </label>
                      <select value={trackModes[fl.key] ?? "warn"} disabled={!on} onChange={(e) => setMode(fl.key, e.target.value)} style={{ height: 27, width: 116, flexShrink: 0, border: "1px solid var(--tk-border)", borderRadius: 6, padding: "0 6px", fontSize: "11px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", opacity: on ? 1 : 0.4, cursor: on ? "pointer" : "not-allowed" }}>
                        {TRACK_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                      </select>
                    </div>
                  );
                }} />
              ))}
            </div>
          </div>

          {/* Tên tài khoản theo ngôn ngữ */}
          <div style={{ border: "1px solid var(--tk-border)", borderRadius: 9, padding: "10px 12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <div style={{ fontSize: "11.5px", fontWeight: 700 }}>Tên tài khoản theo ngôn ngữ</div>
              <button type="button" onClick={() => toast.info("Tự động dịch chưa hỗ trợ — vui lòng nhập tay.")} style={{ height: 24, padding: "0 9px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-primary)", fontSize: "11px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Dịch từ tên Tiếng Việt</button>
            </div>
            <div style={{ display: "grid", gap: 8 }}>
              <div><label style={lb}>Tên tiếng Anh</label><input {...register("english_name")} style={fi} /></div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <div><label style={lb}>Tên tiếng Trung</label><input {...register("chinese_name")} style={fi} /></div>
                <div><label style={lb}>Tên tiếng Hàn</label><input {...register("korean_name")} style={fi} /></div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{ display: "flex", gap: 8, padding: "12px 16px", borderTop: "1px solid var(--tk-border)", flex: "none" }}>
          <div style={{ flex: 1 }} />
          <SheetClose asChild>
            <button type="button" style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Hủy</button>
          </SheetClose>
          <button type="submit" disabled={submitting} style={{ height: 34, padding: "0 20px", border: mode === "create" && !lockIsGroup ? "1px solid var(--tk-primary)" : "none", borderRadius: 7, background: mode === "create" && !lockIsGroup ? "var(--tk-surface)" : "var(--tk-primary)", color: mode === "create" && !lockIsGroup ? "var(--tk-primary)" : "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: submitting ? 0.6 : 1, fontFamily: "inherit" }}>
            {submitting ? "Đang lưu…" : "Cất"}
          </button>
          {mode === "create" && !lockIsGroup && (
            <button type="button" disabled={submitting} onClick={handleSubmit((v) => onSubmit(v, true))} style={{ height: 34, padding: "0 18px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: submitting ? 0.6 : 1, fontFamily: "inherit" }}>
              Cất và Thêm
            </button>
          )}
        </div>
      </form>
    </SheetContent>
  );
}
