import { useState, type ReactNode } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Save } from "lucide-react";
import { api, ApiError } from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { LinkField } from "@/components/kit/LinkField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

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

/**
 * Form gốc Tài khoản (COA) — doc 44 §C: số hiệu, tên, loại (root_type/account_type),
 * TK cha (LinkField accounts is_group=1 — nested link), is_group. POST/PUT /api/accounts.
 * Trả <DialogContent>; nơi gọi (LinkField hoặc AccountsPage) bọc <Dialog open>.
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
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{mode === "edit" ? "Sửa tài khoản" : "Thêm tài khoản"}</DialogTitle>
        <DialogDescription>Hệ thống tài khoản (COA) — số hiệu là duy nhất trong công ty.</DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="acc-number">Số hiệu</Label>
            <Input id="acc-number" placeholder="Vd 1111" {...register("account_number")} />
            {errors.account_number && <p className="text-xs text-danger">{errors.account_number.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="acc-name">Tên tài khoản</Label>
            <Input id="acc-name" placeholder="Vd Tiền mặt tại quỹ" {...register("account_name")} />
            {errors.account_name && <p className="text-xs text-danger">{errors.account_name.message}</p>}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Loại tài khoản</Label>
          <Controller
            control={control}
            name="root_type"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger><SelectValue placeholder="Chọn loại" /></SelectTrigger>
                <SelectContent>
                  {ROOT_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          />
        </div>

        <div className="space-y-1.5">
          <Label>Tài khoản cha</Label>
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
          <p className="text-xs text-muted-foreground">Bỏ trống nếu là tài khoản cấp gốc. Chọn cha là tài khoản nhóm (tổng hợp).</p>
        </div>

        <div className={cn("flex items-center justify-between rounded-lg border border-border px-3 py-2.5", lockIsGroup && "opacity-70")}>
          <div>
            <Label htmlFor="acc-group">Tài khoản tổng hợp (nhóm)</Label>
            <p className="text-xs text-muted-foreground">Bật nếu là TK cha; TK chi tiết mới được hạch toán trực tiếp.</p>
          </div>
          <Controller
            control={control}
            name="is_group"
            render={({ field }) => (
              <Switch id="acc-group" checked={field.value} onCheckedChange={field.onChange} disabled={lockIsGroup} />
            )}
          />
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">Hủy</Button>
          </DialogClose>
          <Button type="submit" disabled={submitting}>
            {submitting ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Lưu
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
