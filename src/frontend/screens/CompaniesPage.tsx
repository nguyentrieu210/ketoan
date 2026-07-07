import { useMemo, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  type ColumnDef,
} from "@tanstack/react-table";
import { Plus, Pencil, RefreshCw, Search, Building2, Loader2, Save, Lock } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore, type Company } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** Chế độ kế toán áp dụng (khớp enum backend companies: TT99|TT200|TT133). */
const REGIMES = [
  { value: "TT99", label: "TT99 — Doanh nghiệp siêu nhỏ" },
  { value: "TT200", label: "TT200 — Chế độ kế toán DN" },
  { value: "TT133", label: "TT133 — DN nhỏ và vừa" },
] as const;

const CURRENCIES = ["VND", "USD", "EUR", "JPY"] as const;

const REGIME_LABEL: Record<string, string> = Object.fromEntries(REGIMES.map((r) => [r.value, r.value]));

const COMPANY_ERR: Record<string, string> = {
  UNIQUE_CONFLICT: "Mã công ty đã tồn tại.",
  COMPANY_CODE_LOCKED: "Công ty đã phát sinh sổ cái — không được đổi mã.",
  COMPANY_FORBIDDEN: "Bạn không có quyền sửa công ty này.",
  COMPANY_NOT_FOUND: "Không tìm thấy công ty.",
  VALIDATION_ERROR: "Dữ liệu chưa hợp lệ.",
};
function companyErrorMessage(e: unknown): string {
  if (e instanceof ApiError) return COMPANY_ERR[e.code] ?? e.message;
  return "Không lưu được công ty.";
}

const schema = z.object({
  code: z.string().trim().min(1, "Nhập mã công ty").max(64),
  name: z.string().trim().min(1, "Nhập tên công ty").max(255),
  tax_code: z.string().trim().max(64).optional().or(z.literal("")),
  accounting_regime: z.enum(["TT99", "TT200", "TT133"]),
  base_currency: z.string().trim().min(1).max(8),
});
type FormValues = z.infer<typeof schema>;

/** Form gốc Công ty (inline) — POST /companies · PUT /companies/:id. Trả <DialogContent>. */
function CompanyFormDialog({
  mode,
  company,
  onSaved,
}: {
  mode: "create" | "edit";
  company: Company | null;
  onSaved: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      code: company?.code ?? "",
      name: company?.name ?? "",
      tax_code: company?.tax_code ?? "",
      accounting_regime: (company?.accounting_regime as FormValues["accounting_regime"]) ?? "TT99",
      base_currency: company?.base_currency ?? "VND",
    },
  });

  async function onSubmit(values: FormValues) {
    const payload = {
      code: values.code.trim(),
      name: values.name.trim(),
      tax_code: values.tax_code?.trim() || null,
      accounting_regime: values.accounting_regime,
      base_currency: values.base_currency.trim().toUpperCase(),
    };
    setSubmitting(true);
    try {
      if (mode === "edit" && company) {
        await api.put<{ item: Company }>(`/companies/${company.id}`, payload);
        toast.success("Đã cập nhật công ty.");
      } else {
        await api.post<{ item: Company }>("/companies", payload);
        toast.success("Đã tạo công ty.");
      }
      onSaved();
    } catch (e) {
      toast.error(companyErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{mode === "edit" ? "Sửa công ty" : "Thêm công ty"}</DialogTitle>
        <DialogDescription>
          Mã công ty là duy nhất toàn hệ thống.
          {mode === "edit" && " Không đổi được mã sau khi đã phát sinh sổ cái."}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="com-code">Mã công ty</Label>
            <Input id="com-code" placeholder="Vd CTY01" {...register("code")} />
            {errors.code && <p className="text-xs text-danger">{errors.code.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="com-name">Tên công ty</Label>
            <Input id="com-name" placeholder="Vd Công ty TNHH ABC" {...register("name")} />
            {errors.name && <p className="text-xs text-danger">{errors.name.message}</p>}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="com-tax">Mã số thuế (MST)</Label>
          <Input id="com-tax" placeholder="Vd 0312345678" {...register("tax_code")} />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Chế độ kế toán</Label>
            <Controller
              control={control}
              name="accounting_regime"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger><SelectValue placeholder="Chọn chế độ" /></SelectTrigger>
                  <SelectContent>
                    {REGIMES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Đơn vị tiền tệ</Label>
            <Controller
              control={control}
              name="base_currency"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger><SelectValue placeholder="Chọn tiền tệ" /></SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((cur) => <SelectItem key={cur} value={cur}>{cur}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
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

function StatusBadge({ status }: { status: string }) {
  const active = status === "active";
  return (
    <Badge className={cn("gap-1.5 border-transparent font-medium", active ? "bg-success/12 text-success" : "bg-muted text-muted-foreground")}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {active ? "Đang hoạt động" : "Ngừng"}
    </Badge>
  );
}

/**
 * Danh mục / Công ty — doc 44 §C. List công ty user được gán (GET /companies) +
 * form tạo/sửa inline (POST/PUT). Đổi mã bị khóa nếu đã có sổ cái (backend chặn,
 * màn chỉ hiện lỗi COMPANY_CODE_LOCKED).
 */
export default function CompaniesPage() {
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);

  const canView = can(perms, "Company", "view");
  const canCreate = can(perms, "Company", "create");
  const canUpdate = can(perms, "Company", "update");

  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ mode: "create" | "edit"; company: Company | null } | null>(null);

  const query = useQuery({
    queryKey: ["companies", "list", q.trim()],
    enabled: canView,
    queryFn: () => api.get<{ items: Company[] }>("/companies", { q: q.trim() || undefined }),
  });

  const items = query.data?.items ?? [];
  const filtersActive = q.trim() !== "";

  /** Sau khi tạo/sửa: đóng form + làm mới cả list lẫn cache switcher (["companies"]). */
  function afterSaved() {
    setForm(null);
    void qc.invalidateQueries({ queryKey: ["companies"] });
  }

  const columns = useMemo<ColumnDef<Company>[]>(() => [
    {
      id: "stt",
      header: "STT",
      cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{row.index + 1}</span>,
      size: 48,
    },
    {
      id: "code",
      header: "Mã",
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums text-primary">
          {row.original.code}
          {row.original.id === currentId && <Badge variant="secondary" className="font-normal">Hiện hành</Badge>}
        </span>
      ),
      size: 150,
    },
    {
      id: "name",
      header: "Tên công ty",
      cell: ({ row }) => <span className="truncate">{row.original.name}</span>,
    },
    {
      id: "tax",
      header: "MST",
      cell: ({ row }) => <span className="tabular-nums">{row.original.tax_code || <span className="text-muted-foreground">—</span>}</span>,
      size: 140,
    },
    {
      id: "regime",
      header: "Chế độ",
      cell: ({ row }) => <Badge variant="outline" className="font-medium">{REGIME_LABEL[row.original.accounting_regime] ?? row.original.accounting_regime}</Badge>,
      size: 90,
    },
    {
      id: "currency",
      header: "Tiền tệ",
      cell: ({ row }) => <span className="tabular-nums">{row.original.base_currency}</span>,
      size: 80,
    },
    {
      id: "status",
      header: "Trạng thái",
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
      size: 150,
    },
    {
      id: "actions",
      header: () => <div className="text-right">Hành động</div>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          {canUpdate && (
            <Button variant="ghost" size="icon" aria-label="Sửa công ty" onClick={() => setForm({ mode: "edit", company: row.original })}>
              <Pencil className="size-4" />
            </Button>
          )}
        </div>
      ),
      size: 72,
    },
  ], [currentId, canUpdate]);

  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });

  const state: ViewState = !canView
    ? "permission-denied"
    : query.isLoading
      ? "loading"
      : query.isError
        ? "error"
        : items.length === 0
          ? (filtersActive ? "empty-filtered" : "empty-new")
          : "success";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Công ty"
        subtitle="Danh mục / Đơn vị hạch toán — chế độ kế toán & đơn vị tiền tệ (doc 44 §C)"
        icon={<Building2 />}
        actions={
          canCreate && (
            <Button onClick={() => setForm({ mode: "create", company: null })}>
              <Plus className="size-4" /> Thêm công ty
            </Button>
          )
        }
      />

      {/* Toolbar lọc */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm mã / tên công ty" className="pl-8" />
        </div>
        {filtersActive && <Button variant="ghost" size="sm" onClick={() => setQ("")}>Xóa lọc</Button>}
        <Button variant="outline" size="icon" onClick={() => void query.refetch()} aria-label="Tải lại" className="ml-auto">
          <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} />
        </Button>
      </div>

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có công ty"
        emptyDescription="Tạo công ty (đơn vị hạch toán) đầu tiên để bắt đầu ghi sổ."
        createLabel="Thêm công ty"
        createIcon={<Plus />}
        onCreate={canCreate ? () => setForm({ mode: "create", company: null }) : undefined}
        onClearFilter={() => setQ("")}
      >
        {isMobile ? (
          <div className="space-y-2">
            {items.map((cpy) => (
              <Card key={cpy.id} className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums text-primary">{cpy.code}</span>
                      {cpy.id === currentId && <Badge variant="secondary" className="font-normal">Hiện hành</Badge>}
                    </div>
                    <div className="mt-0.5 truncate text-sm">{cpy.name}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {REGIME_LABEL[cpy.accounting_regime] ?? cpy.accounting_regime} · {cpy.base_currency}
                      {cpy.tax_code ? ` · MST ${cpy.tax_code}` : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <StatusBadge status={cpy.status} />
                    {canUpdate && (
                      <Button variant="ghost" size="icon" className="size-8" aria-label="Sửa" onClick={() => setForm({ mode: "edit", company: cpy })}>
                        <Pencil className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((hg) => (
                  <TableRow key={hg.id} className="bg-muted/40">
                    {hg.headers.map((h) => (
                      <TableHead key={h.id} style={{ width: h.getSize() }}>
                        {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow key={row.id} data-state={row.original.id === currentId ? "selected" : undefined}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </StateBlock>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Lock className="size-3.5" />
        {items.length} công ty · mã bị khóa sau khi công ty đã phát sinh sổ cái
      </div>

      {/* Form gốc Công ty (inline) */}
      <Dialog open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        {form && <CompanyFormDialog mode={form.mode} company={form.company} onSaved={afterSaved} />}
      </Dialog>
    </div>
  );
}
