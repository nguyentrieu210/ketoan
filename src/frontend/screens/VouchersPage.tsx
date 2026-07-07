import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  Plus, RefreshCw, Search, Lock, Eye, BookCheck, Ban, ChevronLeft, ChevronRight, ReceiptText,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  formatMoney, formatDateVN, voucherTypeLabel, voucherStatusLabel, voucherStatusTone,
  voucherErrorMessage, VOUCHER_TYPE_OPTIONS, VOUCHER_STATUS_OPTIONS,
} from "@/shared/format";
import type { VoucherHeader, VoucherListResponse } from "@/shared/vouchers";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const ALL = "__all__";
const LIMIT = 20;

/** Pill trạng thái (chấm tròn currentColor + nhãn) — doc 44 §0. */
function StatusBadge({ status }: { status: string }) {
  return (
    <Badge className={cn("gap-1.5 border-transparent font-medium", voucherStatusTone(status))}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      <span className={cn(status === "cancelled" && "line-through")}>{voucherStatusLabel(status)}</span>
    </Badge>
  );
}

/** Số phiếu (badge khóa nếu đã ghi sổ) — click để xem. */
function VoucherNoCell({ v, onView }: { v: VoucherHeader; onView: () => void }) {
  return (
    <button onClick={onView} className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
      {v.status === "posted" && <Lock className="size-3.5 text-locked" />}
      <span className="tabular-nums">{v.voucher_no ?? "(nháp)"}</span>
    </button>
  );
}

export default function VouchersPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);

  const canView = can(perms, "Voucher", "view");
  const canCreate = can(perms, "Voucher", "create");
  const canPost = can(perms, "Voucher", "post");
  const canCancel = can(perms, "Voucher", "delete");

  const [type, setType] = useState<string>(ALL);
  const [status, setStatus] = useState<string>(ALL);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);

  // Hủy chứng từ (posted): dialog nhập lý do.
  const [cancelTarget, setCancelTarget] = useState<VoucherHeader | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtersActive = type !== ALL || status !== ALL || q.trim() !== "";

  const query = useQuery({
    queryKey: ["vouchers", currentId, type, status, q.trim(), page],
    enabled: !!currentId && canView,
    queryFn: () =>
      api.get<VoucherListResponse>("/vouchers", {
        voucher_type: type === ALL ? undefined : type,
        status: status === ALL ? undefined : status,
        q: q.trim() || undefined,
        limit: LIMIT,
        offset: page * LIMIT,
      }),
  });

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  function clearFilters() {
    setType(ALL);
    setStatus(ALL);
    setQ("");
    setPage(0);
  }

  async function doPost(v: VoucherHeader) {
    setBusyId(v.id);
    try {
      await api.post(`/vouchers/${v.id}/post`);
      toast.success("Đã ghi sổ chứng từ.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không ghi sổ được chứng từ."));
    } finally {
      setBusyId(null);
    }
  }

  async function doCancel() {
    if (!cancelTarget) return;
    if (!cancelReason.trim()) {
      toast.error("Vui lòng nhập lý do hủy.");
      return;
    }
    setBusyId(cancelTarget.id);
    try {
      await api.post(`/vouchers/${cancelTarget.id}/cancel`, { cancel_reason: cancelReason.trim() });
      toast.success("Đã hủy chứng từ (sinh bút toán đảo).");
      setCancelTarget(null);
      setCancelReason("");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không hủy được chứng từ."));
    } finally {
      setBusyId(null);
    }
  }

  const columns = useMemo<ColumnDef<VoucherHeader>[]>(() => [
    {
      id: "stt",
      header: "STT",
      cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{page * LIMIT + row.index + 1}</span>,
      size: 48,
    },
    {
      id: "voucher_no",
      header: "Số phiếu",
      cell: ({ row }) => <VoucherNoCell v={row.original} onView={() => navigate(`/chung-tu/${row.original.id}`)} />,
    },
    {
      id: "date",
      header: "Ngày",
      cell: ({ row }) => <span className="tabular-nums">{formatDateVN(row.original.posting_date)}</span>,
      size: 110,
    },
    {
      id: "type",
      header: "Loại",
      cell: ({ row }) => <Badge variant="secondary" className="font-medium">{voucherTypeLabel(row.original.voucher_type)}</Badge>,
      size: 130,
    },
    {
      id: "remarks",
      header: "Diễn giải",
      cell: ({ row }) => <span className="line-clamp-1 max-w-[22rem]">{row.original.remarks || <span className="text-muted-foreground">—</span>}</span>,
    },
    {
      id: "total",
      header: () => <div className="text-right">Tổng tiền</div>,
      cell: ({ row }) => <div className="text-right font-medium tabular-nums">{formatMoney(row.original.total_debit)}</div>,
      size: 140,
    },
    {
      id: "status",
      header: "Trạng thái",
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
      size: 130,
    },
    {
      id: "actions",
      header: () => <div className="text-right">Hành động</div>,
      cell: ({ row }) => {
        const v = row.original;
        const busy = busyId === v.id;
        return (
          <div className="flex items-center justify-end gap-1">
            <Button variant="ghost" size="sm" onClick={() => navigate(`/chung-tu/${v.id}`)}>
              <Eye className="size-4" /> Xem
            </Button>
            {v.status === "draft" && canPost && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void doPost(v)}>
                <BookCheck className="size-4" /> Ghi sổ
              </Button>
            )}
            {v.status === "posted" && canCancel && (
              <Button variant="ghost" size="sm" className="text-danger" disabled={busy} onClick={() => { setCancelTarget(v); setCancelReason(""); }}>
                <Ban className="size-4" /> Hủy
              </Button>
            )}
          </div>
        );
      },
      size: 200,
    },
  ], [navigate, page, busyId, canPost, canCancel]); // eslint-disable-line react-hooks/exhaustive-deps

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

  return (
    <div className="space-y-4">
      <PageHeader
        title="Chứng từ"
        subtitle="Danh sách phiếu thu / phiếu chi / chứng từ chung (doc 44 §D.2)"
        icon={<ReceiptText />}
        actions={
          canCreate && (
            <Button onClick={() => navigate("/chung-tu/moi")}>
              <Plus className="size-4" /> Tạo chứng từ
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
            placeholder="Tìm số phiếu / diễn giải"
            className="pl-8"
          />
        </div>
        <Select value={type} onValueChange={(v) => { setType(v); setPage(0); }}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Loại chứng từ" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Tất cả loại</SelectItem>
            {VOUCHER_TYPE_OPTIONS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(0); }}>
          <SelectTrigger className="w-40"><SelectValue placeholder="Trạng thái" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Tất cả trạng thái</SelectItem>
            {VOUCHER_STATUS_OPTIONS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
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
        emptyTitle="Chưa có chứng từ"
        emptyDescription="Bắt đầu bằng cách tạo phiếu thu, phiếu chi hoặc chứng từ chung."
        createLabel="Tạo chứng từ"
        createIcon={<Plus />}
        onCreate={canCreate ? () => navigate("/chung-tu/moi") : undefined}
        onClearFilter={clearFilters}
      >
        {isMobile ? (
          <div className="space-y-2">
            {items.map((v, i) => (
              <Card key={v.id} className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <VoucherNoCell v={v} onView={() => navigate(`/chung-tu/${v.id}`)} />
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {formatDateVN(v.posting_date)} · {voucherTypeLabel(v.voucher_type)}
                    </div>
                  </div>
                  <StatusBadge status={v.status} />
                </div>
                <div className="mt-1.5 line-clamp-1 text-sm">{v.remarks || <span className="text-muted-foreground">—</span>}</div>
                <div className="mt-2 flex items-center justify-between">
                  <span className="font-semibold tabular-nums">{formatMoney(v.total_debit)} đ</span>
                  <div className="flex items-center gap-1">
                    <span className="mr-1 text-xs text-muted-foreground tabular-nums">{page * LIMIT + i + 1}</span>
                    {v.status === "draft" && canPost && (
                      <Button variant="ghost" size="sm" disabled={busyId === v.id} onClick={() => void doPost(v)}>
                        <BookCheck className="size-4" /> Ghi sổ
                      </Button>
                    )}
                    {v.status === "posted" && canCancel && (
                      <Button variant="ghost" size="sm" className="text-danger" disabled={busyId === v.id} onClick={() => { setCancelTarget(v); setCancelReason(""); }}>
                        <Ban className="size-4" /> Hủy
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
          <span className="tabular-nums">{from}–{to} / {total} chứng từ</span>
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

      {/* Dialog hủy chứng từ (bút toán đảo) */}
      <Dialog open={!!cancelTarget} onOpenChange={(o) => { if (!o) { setCancelTarget(null); setCancelReason(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hủy chứng từ {cancelTarget?.voucher_no ?? ""}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Hủy sẽ sinh bút toán đảo (không xóa sổ cái). Vui lòng nhập lý do hủy.
            </p>
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Lý do hủy…"
              rows={3}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setCancelTarget(null); setCancelReason(""); }}>Đóng</Button>
            <Button
              variant="destructive"
              disabled={!cancelReason.trim() || busyId === cancelTarget?.id}
              onClick={() => void doCancel()}
            >
              <Ban className="size-4" /> Xác nhận hủy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
