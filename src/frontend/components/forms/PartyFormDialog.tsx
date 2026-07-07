import { useState, type ReactNode } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Save } from "lucide-react";
import { api, ApiError } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Đối tượng công nợ (KH/NCC) — khớp contract parties {ok,data:{item}}. */
export type PartyLite = {
  id: string;
  party_code: string;
  party_name: string;
  party_type?: string | null;
  tax_code?: string | null;
  phone?: string | null;
  email?: string | null;
};

const PARTY_TYPES = [
  { value: "Customer", label: "Khách hàng (131)" },
  { value: "Supplier", label: "Nhà cung cấp (331)" },
  { value: "Employee", label: "Nhân viên (141/334)" },
] as const;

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
      <span className="shrink-0 font-semibold tabular-nums text-primary">{p.party_code}</span>
      <span className="truncate">{p.party_name}</span>
    </>
  );
}

const schema = z.object({
  party_code: z.string().trim().max(64).optional().or(z.literal("")),
  party_name: z.string().trim().min(1, "Nhập tên đối tượng").max(255),
  party_type: z.enum(["Customer", "Supplier", "Employee"]),
  tax_code: z.string().trim().max(32).optional().or(z.literal("")),
  phone: z.string().trim().max(32).optional().or(z.literal("")),
  email: z.string().trim().email("Email không hợp lệ").max(255).optional().or(z.literal("")),
});
type FormValues = z.infer<typeof schema>;

export type PartyFormDialogProps = {
  mode?: "create" | "edit";
  party?: PartyLite | null;
  /** Điền sẵn tên (từ khoá gõ ở LinkField). */
  defaultName?: string;
  /** Loại đối tượng mặc định khi tạo. */
  defaultType?: "Customer" | "Supplier" | "Employee";
  onSaved: (record: PartyLite) => void;
};

/**
 * Form gốc Đối tượng công nợ (KH/NCC/NV) — doc 44 §C/§D.9: mã, tên, loại, MST, đt, email.
 * POST/PUT /api/parties (contract {ok,data:{item}}). Trả <DialogContent>; nơi gọi bọc <Dialog open>.
 */
export function PartyFormDialog({
  mode = "create",
  party,
  defaultName,
  defaultType = "Customer",
  onSaved,
}: PartyFormDialogProps) {
  const qc = useQueryClient();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      party_code: party?.party_code ?? "",
      party_name: party?.party_name ?? defaultName ?? "",
      party_type: (party?.party_type as FormValues["party_type"]) ?? defaultType,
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
      party_code: values.party_code?.trim() || undefined,
      party_name: values.party_name,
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
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{mode === "edit" ? "Sửa đối tượng" : "Thêm đối tượng"}</DialogTitle>
        <DialogDescription>Khách hàng / Nhà cung cấp — dùng cho công nợ 131/331.</DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="party-code">Mã đối tượng</Label>
            <Input id="party-code" placeholder="Tự sinh nếu bỏ trống" {...register("party_code")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="party-name">Tên đối tượng</Label>
            <Input id="party-name" placeholder="Vd Công ty TNHH ABC" {...register("party_name")} />
            {errors.party_name && <p className="text-xs text-danger">{errors.party_name.message}</p>}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Loại đối tượng</Label>
          <Controller
            control={control}
            name="party_type"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger><SelectValue placeholder="Chọn loại" /></SelectTrigger>
                <SelectContent>
                  {PARTY_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="party-tax">Mã số thuế (MST)</Label>
          <Input id="party-tax" placeholder="Vd 0312345678" {...register("tax_code")} />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="party-phone">Điện thoại</Label>
            <Input id="party-phone" placeholder="Vd 0901234567" {...register("phone")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="party-email">Email</Label>
            <Input id="party-email" type="email" placeholder="Vd ketoan@abc.vn" {...register("email")} />
            {errors.email && <p className="text-xs text-danger">{errors.email.message}</p>}
          </div>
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
