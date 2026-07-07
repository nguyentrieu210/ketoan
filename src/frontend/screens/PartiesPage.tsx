import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  Plus, Pencil, Trash2, RefreshCw, Search, Users, ChevronLeft, ChevronRight, Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { PartyFormDialog, type PartyLite } from "@/components/forms/PartyFormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const ALL = "__all__";
const LIMIT = 20;

/**
 * Đối tượng công nợ như backend trả (routes/parties.ts): code / name / party_type
 * là chữ THƯỜNG (customer|supplier|employee|other). PartyFormDialog dùng party_code/
 * party_name + type viết hoa → adapter toPartyLite() ở ranh giới màn hình.
 */
type PartyRow = {
  id: string;
  company_id: string;
  party_type: string;
  code: string;
  name: string;
  tax_code: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  status: string;
};

type PartyListResponse = {
  items: PartyRow[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
};

/** Meta hiển thị theo party_type (nhãn + tông badge + type tương ứng của form gốc). */
const PARTY_TYPE_META: Record<
  string,
  { label: string; tone: string; formType: "Customer" | "Supplier" | "Employee" }
> = {
  customer: { label: "Khách hàng", tone: "border-transparent bg-primary/10 text-primary", formType: "Customer" },
  supplier: { label: "Nhà cung cấp", tone: "border-transparent bg-warning/15 text-warning", formType: "Supplier" },
  employee: { label: "Nhân viên", tone: "border-transparent bg-success/12 text-success", formType: "Employee" },
  other: { label: "Khác", tone: "border-transparent bg-muted text-muted-foreground", formType: "Customer" },
};

const TYPE_FILTERS = [
  { value: "customer", label: "Khách hàng (131)" },
  { value: "supplier", label: "Nhà cung cấp (331)" },
  { value: "employee", label: "Nhân viên (141/334)" },
  { value: "other", label: "Khác" },
];

function typeMeta(t: string) {
  return PARTY_TYPE_META[t] ?? PARTY_TYPE_META.other;
}

/** Row backend → PartyLite mà PartyFormDialog kỳ vọng (đổi tên trường + hoa loại). */
function toPartyLite(p: PartyRow): PartyLite {
  return {
    id: p.id,
    party_code: p.code,
    party_name: p.name,
    party_type: typeMeta(p.party_type).formType,
    tax_code: p.tax_code,
    phone: p.phone,
    email: p.email,
  };
}

function TypeBadge({ type }: { type: string }) {
  const m = typeMeta(type);
  return <Badge className={cn("font-medium", m.tone)}>{m.label}</Badge>;
}

const PARTY_DELETE_ERR: Record<string, string> = {
  PARTY_IN_USE: "Đối tượng đã phát sinh chứng từ — không thể xóa.",
  PARTY_NOT_FOUND: "Không tìm thấy đối tượng (có thể đã xóa).",
};

/**
 * Danh mục / Đối tượng (KH/NCC) — doc 44 §C/§D.9. List + lọc loại + tìm kiếm,
 * thêm/sửa qua PartyFormDialog (form gốc dùng chung với LinkField), xóa mềm.
 */
export default function PartiesPage() {
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);

  const canView = can(perms, "Party", "view");
  const canCreate = can(perms, "Party", "create");
  const canUpdate = can(perms, "Party", "update");
  const canDelete = can(perms, "Party", "delete");

  const [partyType, setPartyType] = useState<string>(ALL);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);

  /** Form thêm/sửa (null = đóng). */
  const [form, setForm] = useState<{ mode: "create" | "edit"; party: PartyLite | null } | null>(null);
  /** Đối tượng đang chờ xác nhận xóa. */
  const [delTarget, setDelTarget] = useState<PartyRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtersActive = partyType !== ALL || q.trim() !== "";

  const query = useQuery({
    queryKey: ["parties", currentId, partyType, q.trim(), page],
    enabled: !!currentId && canView,
    queryFn: () =>
      api.get<PartyListResponse>("/parties", {
        party_type: partyType === ALL ? undefined : partyType,
        q: q.trim() || undefined,
        limit: LIMIT,
        offset: page * LIMIT,
      }),
  });

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  function clearFilters() {
    setPartyType(ALL);
    setQ("");
    setPage(0);
  }

  function openCreate() {
    setForm({ mode: "create", party: null });
  }

  async function doDelete() {
    if (!delTarget) return;
    setDeleting(true);
    try {
      await api.del(`/parties/${delTarget.id}`);
      toast.success("Đã xóa đối tượng.");
      setDelTarget(null);
      void qc.invalidateQueries({ queryKey: ["parties"] });
    } catch (e) {
      const msg = e instanceof ApiError ? PARTY_DELETE_ERR[e.code] ?? e.message : "Không xóa được đối tượng.";
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  }

  const columns = useMemo<ColumnDef<PartyRow>[]>(() => [
    {
      id: "stt",
      header: "STT",
      cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{page * LIMIT + row.index + 1}</span>,
      size: 48,
    },
    {
      id: "code",
      header: "Mã",
      cell: ({ row }) => <span className="font-semibold tabular-nums text-primary">{row.original.code}</span>,
      size: 120,
    },
    {
      id: "name",
      header: "Tên đối tượng",
      cell: ({ row }) => <span className="truncate">{row.original.name}</span>,
    },
    {
      id: "type",
      header: "Loại",
      cell: ({ row }) => <TypeBadge type={row.original.party_type} />,
      size: 130,
    },
    {
      id: "tax",
      header: "MST",
      cell: ({ row }) => <span className="tabular-nums">{row.original.tax_code || <span className="text-muted-foreground">—</span>}</span>,
      size: 130,
    },
    {
      id: "contact",
      header: "Liên hệ",
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="min-w-0 text-sm">
            <div className="tabular-nums">{p.phone || <span className="text-muted-foreground">—</span>}</div>
            {p.email && <div className="truncate text-xs text-muted-foreground">{p.email}</div>}
          </div>
        );
      },
    },
    {
      id: "actions",
      header: () => <div className="text-right">Hành động</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {canUpdate && (
            <Button variant="ghost" size="icon" aria-label="Sửa đối tượng" onClick={() => setForm({ mode: "edit", party: toPartyLite(row.original) })}>
              <Pencil className="size-4" />
            </Button>
          )}
          {canDelete && (
            <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-danger" aria-label="Xóa đối tượng" onClick={() => setDelTarget(row.original)}>
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      ),
      size: 96,
    },
  ], [page, canUpdate, canDelete]);

  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });

  const state: ViewState = !currentId
    ? "loading"
    : !canView
      ? "permission-denied"
      : query.isLoading
        ? "loading"
        : query.isError
          ? "error"
          : items.length === 0
            ? (filtersActive ? "empty-filtered" : "empty-new")
            : "success";

  const from = total === 0 ? 0 : page * LIMIT + 1;
  const to = page * LIMIT + items.length;
  /** Loại mặc định khi tạo mới = loại đang lọc (nếu có). */
  const defaultCreateType = partyType !== ALL ? typeMeta(partyType).formType : "Customer";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Đối tượng"
        subtitle="Danh mục / Khách hàng & Nhà cung cấp — công nợ 131 / 331 (doc 44 §C)"
        icon={<Users />}
        actions={
          canCreate && (
            <Button onClick={openCreate}>
              <Plus className="size-4" /> Thêm đối tượng
            </Button>
          )
        }
      />

      {/* Toolbar lọc */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(0); }}
            placeholder="Tìm mã / tên / MST / điện thoại"
            className="pl-8"
          />
        </div>
        <Select value={partyType} onValueChange={(v) => { setPartyType(v); setPage(0); }}>
          <SelectTrigger className="w-48"><SelectValue placeholder="Loại đối tượng" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Tất cả loại</SelectItem>
            {TYPE_FILTERS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {filtersActive && <Button variant="ghost" size="sm" onClick={clearFilters}>Xóa lọc</Button>}
        <Button variant="outline" size="icon" onClick={() => void query.refetch()} aria-label="Tải lại" className="ml-auto">
          <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} />
        </Button>
      </div>

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có đối tượng"
        emptyDescription="Thêm khách hàng / nhà cung cấp để theo dõi công nợ 131 / 331."
        createLabel="Thêm đối tượng"
        createIcon={<Plus />}
        onCreate={canCreate ? openCreate : undefined}
        onClearFilter={clearFilters}
      >
        {isMobile ? (
          <div className="space-y-2">
            {items.map((p, i) => (
              <Card key={p.id} className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums text-primary">{p.code}</span>
                      <TypeBadge type={p.party_type} />
                    </div>
                    <div className="mt-0.5 truncate text-sm">{p.name}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {p.tax_code ? `MST ${p.tax_code}` : "Chưa có MST"}
                      {p.phone ? ` · ${p.phone}` : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <span className="mr-1 text-xs text-muted-foreground tabular-nums">{page * LIMIT + i + 1}</span>
                    {canUpdate && (
                      <Button variant="ghost" size="icon" className="size-8" aria-label="Sửa" onClick={() => setForm({ mode: "edit", party: toPartyLite(p) })}>
                        <Pencil className="size-4" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-danger" aria-label="Xóa" onClick={() => setDelTarget(p)}>
                        <Trash2 className="size-4" />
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
                  <TableRow key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {/* Footer đếm + phân trang server */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="tabular-nums">{from}–{to} / {total} đối tượng</span>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" disabled={page === 0 || query.isFetching} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              <ChevronLeft className="size-4" /> Trước
            </Button>
            <Button variant="outline" size="sm" disabled={!query.data?.has_more || query.isFetching} onClick={() => setPage((p) => p + 1)}>
              Sau <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </StateBlock>

      {/* Form gốc Đối tượng (thêm/sửa) — PartiesPage làm chủ <Dialog>, form trả <DialogContent>. */}
      <Dialog open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        {form && (
          <PartyFormDialog
            mode={form.mode}
            party={form.party}
            defaultType={form.mode === "create" ? defaultCreateType : undefined}
            onSaved={() => { setForm(null); void qc.invalidateQueries({ queryKey: ["parties"] }); }}
          />
        )}
      </Dialog>

      {/* Xác nhận xóa mềm */}
      <AlertDialog open={!!delTarget} onOpenChange={(o) => { if (!o) setDelTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa đối tượng {delTarget?.code}?</AlertDialogTitle>
            <AlertDialogDescription>
              {delTarget?.name} sẽ được ẩn khỏi danh mục (xóa mềm). Không xóa được nếu đối tượng đã phát sinh chứng từ.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Hủy</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-white hover:bg-danger/90"
              disabled={deleting}
              onClick={(e) => { e.preventDefault(); void doDelete(); }}
            >
              {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />} Xóa
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
