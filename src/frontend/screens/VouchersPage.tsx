import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  type ColumnDef,
  type RowSelectionState,
  type VisibilityState,
} from "@tanstack/react-table";
import {
  Plus, RefreshCw, Search, ChevronLeft, ChevronRight, ChevronDown, ReceiptText,
  ArrowDownToLine, ArrowUpFromLine, Send, Check, X, BookCheck, Ban, Eye, ExternalLink,
  MoreHorizontal, Loader2, FileDown, Columns3, ArrowDownUp, ArrowUpDown, Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatMoney, formatDateVN, voucherTypeLabel, voucherStatusLabel, voucherStatusTone } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { StatCard } from "@/components/kit/StatCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  StatusBadge, VoucherNoCell, SignedMoney, thuChiOf, exportVouchersCsv,
  approvalErrorMessage, periodRange, PERIOD_OPTIONS, type PeriodKey, type VoucherListItem,
} from "@/components/vouchers/voucherHelpers";
import { VoucherWorkspaceTabs } from "@/components/vouchers/VoucherWorkspaceTabs";
import { VoucherBulkBar } from "@/components/vouchers/VoucherBulkBar";
import { VoucherPeekSheet } from "@/components/vouchers/VoucherPeekSheet";

const ALL = "__all__";
const LIMIT = 50;

type VoucherListResponse = {
  items: VoucherListItem[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
};

/** Trạng thái cho dropdown lọc (kèm chấm màu). */
const STATUS_FILTERS = ["draft", "pending_approval", "approved", "posted", "cancelled"] as const;

/** Nhãn cột (cho Popover ẩn/hiện cột). */
const COLUMN_LABELS: Record<string, string> = {
  date: "Ngày HT",
  party: "Đối tượng",
  remarks: "Diễn giải",
  type: "Loại",
  thu: "Thu",
  chi: "Chi",
};

/** Class sticky theo cột (checkbox + Số phiếu trái; Trạng thái + Hành động phải). */
function stickyCls(id: string, header: boolean): string {
  const bg = header ? "bg-muted" : "bg-background group-data-[state=selected]:bg-muted";
  switch (id) {
    case "select": return cn("sticky left-0 z-10", bg);
    case "voucher_no": return cn("sticky left-11 z-10", bg);
    case "status": return cn("sticky right-12 z-10", bg);
    case "actions": return cn("sticky right-0 z-10", bg);
    default: return "";
  }
}

/** Menu hành động 1 dòng (dropdown) — dùng chung bảng desktop & card mobile. */
function RowActionsMenu({
  v, busy, canSubmit, canApprove, canPost, canCancel,
  onPeek, onOpenFull, onSubmit, onApprove, onReject, onPost, onCancel,
}: {
  v: VoucherListItem;
  busy: boolean;
  canSubmit: boolean;
  canApprove: boolean;
  canPost: boolean;
  canCancel: boolean;
  onPeek: (v: VoucherListItem) => void;
  onOpenFull: (v: VoucherListItem) => void;
  onSubmit: (v: VoucherListItem) => void;
  onApprove: (v: VoucherListItem) => void;
  onReject: (v: VoucherListItem) => void;
  onPost: (v: VoucherListItem) => void;
  onCancel: (v: VoucherListItem) => void;
}) {
  const hasWorkflow =
    (v.status === "draft" && (canSubmit || canPost)) ||
    (v.status === "pending_approval" && canApprove) ||
    (v.status === "approved" && canPost) ||
    (v.status === "posted" && canCancel);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label="Hành động" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <MoreHorizontal className="size-4" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => onPeek(v)}><Eye className="size-4" /> Xem nhanh</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onOpenFull(v)}><ExternalLink className="size-4" /> Mở trang đầy đủ</DropdownMenuItem>
        {hasWorkflow && <DropdownMenuSeparator />}
        {v.status === "draft" && canSubmit && (
          <DropdownMenuItem onClick={() => onSubmit(v)}><Send className="size-4" /> Gửi duyệt</DropdownMenuItem>
        )}
        {v.status === "draft" && canPost && (
          <DropdownMenuItem onClick={() => onPost(v)}><BookCheck className="size-4" /> Ghi sổ</DropdownMenuItem>
        )}
        {v.status === "pending_approval" && canApprove && (
          <>
            <DropdownMenuItem className="text-success" onClick={() => onApprove(v)}><Check className="size-4" /> Duyệt</DropdownMenuItem>
            <DropdownMenuItem className="text-danger" onClick={() => onReject(v)}><X className="size-4" /> Từ chối</DropdownMenuItem>
          </>
        )}
        {v.status === "approved" && canPost && (
          <DropdownMenuItem onClick={() => onPost(v)}><BookCheck className="size-4" /> Ghi sổ</DropdownMenuItem>
        )}
        {v.status === "posted" && canCancel && (
          <DropdownMenuItem className="text-danger" onClick={() => onCancel(v)}><Ban className="size-4" /> Huỷ</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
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
  const canSubmit = can(perms, "Voucher", "update"); // gửi duyệt = quyền sửa (khớp backend)
  const canApprove = can(perms, "Voucher", "approve");
  const canViewParty = can(perms, "Party", "view");

  const [statusFilter, setStatusFilter] = useState<string>(ALL);
  const [periodKey, setPeriodKey] = useState<PeriodKey>("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [peekId, setPeekId] = useState<string | null>(null);

  // Dialog nhập lý do (hủy 1 dòng / từ chối / hủy hàng loạt).
  const [cancelTarget, setCancelTarget] = useState<VoucherListItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [rejectTarget, setRejectTarget] = useState<VoucherListItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [bulkCancelOpen, setBulkCancelOpen] = useState(false);
  const [bulkCancelReason, setBulkCancelReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const range = useMemo(() => periodRange(periodKey), [periodKey]);
  const filtersActive = statusFilter !== ALL || periodKey !== "all" || q.trim() !== "";

  const query = useQuery({
    queryKey: ["vouchers", currentId, statusFilter, periodKey, page],
    enabled: !!currentId && canView,
    queryFn: () =>
      api.get<VoucherListResponse>("/vouchers", {
        status: statusFilter === ALL ? undefined : statusFilter,
        from: range.from,
        to: range.to,
        limit: LIMIT,
        offset: page * LIMIT,
      }),
  });

  // Danh mục đối tượng (map id → tên) — tô đẹp cột Đối tượng + panel xem nhanh.
  const partiesQuery = useQuery({
    queryKey: ["parties", "map", currentId],
    enabled: !!currentId && canViewParty,
    queryFn: () => api.get<{ items: Array<{ id: string; name: string }> }>("/parties", { limit: 200 }),
  });
  const partyMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of partiesQuery.data?.items ?? []) m.set(p.id, p.name);
    return m;
  }, [partiesQuery.data]);
  const partyName = useCallback(
    (id: string | null) => (id ? partyMap.get(id) ?? id : "—"),
    [partyMap],
  );

  const items = useMemo<VoucherListItem[]>(() => query.data?.items ?? [], [query.data]);
  const total = query.data?.total ?? 0;

  // Tìm kiếm = lọc client trên trang đã tải (doc 44 §D.2).
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((v) =>
      (v.voucher_no ?? "").toLowerCase().includes(needle) ||
      (v.remarks ?? "").toLowerCase().includes(needle) ||
      partyName(v.party_id).toLowerCase().includes(needle) ||
      voucherTypeLabel(v.voucher_type).toLowerCase().includes(needle),
    );
  }, [items, q, partyName]);

  // 3 chỉ số (doc 44 §D.2): tổng thu / tổng chi / chênh lệch — từ danh sách đã tải.
  const kpis = useMemo(() => {
    let thu = 0;
    let chi = 0;
    for (const v of filtered) {
      const t = thuChiOf(v);
      if (t.thu) thu += t.thu;
      if (t.chi) chi += t.chi;
    }
    return { thu, chi, diff: thu - chi };
  }, [filtered]);

  function clearFilters() {
    setStatusFilter(ALL);
    setPeriodKey("all");
    setQ("");
    setPage(0);
  }

  // ---- Thao tác 1 dòng (giữ nguyên luồng submit/approve/reject/post/cancel) ----
  async function doPost(v: VoucherListItem) {
    setBusyId(v.id);
    try {
      await api.post(`/vouchers/${v.id}/post`);
      toast.success("Đã ghi sổ chứng từ.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
    } catch (e) {
      toast.error(approvalErrorMessage(e, "Không ghi sổ được chứng từ."));
    } finally {
      setBusyId(null);
    }
  }

  async function doSubmit(v: VoucherListItem) {
    setBusyId(v.id);
    try {
      const res = await api.post<{ approval_required?: boolean }>(`/vouchers/${v.id}/submit`);
      toast.success(res?.approval_required
        ? "Đã gửi duyệt chứng từ."
        : "Chứng từ dưới ngưỡng duyệt — có thể ghi sổ trực tiếp.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
    } catch (e) {
      toast.error(approvalErrorMessage(e, "Không gửi duyệt được chứng từ."));
    } finally {
      setBusyId(null);
    }
  }

  async function doApprove(v: VoucherListItem) {
    setBusyId(v.id);
    try {
      const res = await api.post<{ fully_approved?: boolean }>(`/vouchers/${v.id}/approve`, {});
      toast.success(res?.fully_approved
        ? "Đã duyệt — chứng từ đủ cấp, có thể ghi sổ."
        : "Đã duyệt cấp này. Chờ cấp tiếp theo.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
    } catch (e) {
      toast.error(approvalErrorMessage(e, "Không duyệt được chứng từ."));
    } finally {
      setBusyId(null);
    }
  }

  async function doReject() {
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      toast.error("Vui lòng nhập lý do từ chối.");
      return;
    }
    setBusyId(rejectTarget.id);
    try {
      await api.post(`/vouchers/${rejectTarget.id}/reject`, { note: rejectReason.trim() });
      toast.success("Đã từ chối — chứng từ trả về nháp.");
      setRejectTarget(null);
      setRejectReason("");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
    } catch (e) {
      toast.error(approvalErrorMessage(e, "Không từ chối được chứng từ."));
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
      toast.error(approvalErrorMessage(e, "Không hủy được chứng từ."));
    } finally {
      setBusyId(null);
    }
  }

  function openReject(v: VoucherListItem) { setRejectTarget(v); setRejectReason(""); }
  function openCancel(v: VoucherListItem) { setCancelTarget(v); setCancelReason(""); }

  // ---- Chọn hàng loạt ----
  const selected = useMemo(() => items.filter((v) => rowSelection[v.id]), [items, rowSelection]);
  const postable = selected.filter((v) => v.status === "draft" || v.status === "approved");
  const cancellable = selected.filter((v) => v.status === "posted");
  const deletable = selected.filter((v) => v.status === "draft");

  /** Ghi sổ hàng loạt (POST tuần tự) — chỉ draft/approved. */
  async function bulkPost() {
    setBulkBusy(true);
    let okN = 0;
    let failN = 0;
    for (const v of postable) {
      try { await api.post(`/vouchers/${v.id}/post`); okN += 1; }
      catch { failN += 1; }
    }
    setBulkBusy(false);
    setRowSelection({});
    void qc.invalidateQueries({ queryKey: ["vouchers"] });
    if (okN) toast.success(`Đã ghi sổ ${okN} chứng từ${failN ? ` · ${failN} lỗi` : ""}.`);
    else toast.error("Không ghi sổ được chứng từ nào.");
  }

  /** Hủy hàng loạt (POST tuần tự, kèm lý do) — chỉ posted. */
  async function bulkCancel() {
    if (!bulkCancelReason.trim()) {
      toast.error("Vui lòng nhập lý do hủy.");
      return;
    }
    setBulkBusy(true);
    let okN = 0;
    let failN = 0;
    for (const v of cancellable) {
      try { await api.post(`/vouchers/${v.id}/cancel`, { cancel_reason: bulkCancelReason.trim() }); okN += 1; }
      catch { failN += 1; }
    }
    setBulkBusy(false);
    setBulkCancelOpen(false);
    setBulkCancelReason("");
    setRowSelection({});
    void qc.invalidateQueries({ queryKey: ["vouchers"] });
    if (okN) toast.success(`Đã hủy ${okN} chứng từ${failN ? ` · ${failN} lỗi` : ""}.`);
    else toast.error("Không hủy được chứng từ nào.");
  }

  const columns = useMemo<ColumnDef<VoucherListItem>[]>(() => [
    {
      id: "select",
      size: 44,
      enableHiding: false,
      header: ({ table }) => (
        <Checkbox
          checked={table.getIsAllRowsSelected() ? true : table.getIsSomeRowsSelected() ? "indeterminate" : false}
          onCheckedChange={(v) => table.toggleAllRowsSelected(!!v)}
          aria-label="Chọn tất cả"
        />
      ),
      cell: ({ row }) => (
        <div onClick={(e) => e.stopPropagation()}>
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(v) => row.toggleSelected(!!v)}
            aria-label="Chọn dòng"
          />
        </div>
      ),
    },
    {
      id: "voucher_no",
      header: "Số phiếu",
      size: 150,
      enableHiding: false,
      cell: ({ row }) => <VoucherNoCell v={row.original} />,
    },
    {
      id: "date",
      header: "Ngày HT",
      size: 110,
      cell: ({ row }) => <span className="tabular-nums">{formatDateVN(row.original.posting_date)}</span>,
    },
    {
      id: "party",
      header: "Đối tượng",
      size: 170,
      cell: ({ row }) => <span className="line-clamp-1">{partyName(row.original.party_id)}</span>,
    },
    {
      id: "remarks",
      header: "Diễn giải",
      size: 260,
      cell: ({ row }) => (
        <span className="line-clamp-1 max-w-[20rem]">
          {row.original.remarks || <span className="text-muted-foreground">—</span>}
        </span>
      ),
    },
    {
      id: "type",
      header: "Loại",
      size: 120,
      cell: ({ row }) => <span className="text-sm">{voucherTypeLabel(row.original.voucher_type)}</span>,
    },
    {
      id: "thu",
      header: () => <div className="text-right">Thu</div>,
      size: 130,
      cell: ({ row }) => {
        const { thu } = thuChiOf(row.original);
        return (
          <div className="text-right font-medium tabular-nums text-success">
            {thu != null ? formatMoney(thu) : <span className="text-muted-foreground">—</span>}
          </div>
        );
      },
    },
    {
      id: "chi",
      header: () => <div className="text-right">Chi</div>,
      size: 130,
      cell: ({ row }) => {
        const { chi } = thuChiOf(row.original);
        return (
          <div className="text-right font-medium tabular-nums">
            {chi != null ? formatMoney(chi) : <span className="text-muted-foreground">—</span>}
          </div>
        );
      },
    },
    {
      id: "status",
      header: "Trạng thái",
      size: 128,
      enableHiding: false,
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      id: "actions",
      header: () => null,
      size: 48,
      enableHiding: false,
      cell: ({ row }) => (
        <div
          className="flex justify-end opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          <RowActionsMenu
            v={row.original}
            busy={busyId === row.original.id}
            canSubmit={canSubmit}
            canApprove={canApprove}
            canPost={canPost}
            canCancel={canCancel}
            onPeek={(x) => setPeekId(x.id)}
            onOpenFull={(x) => navigate(`/chung-tu/${x.id}`)}
            onSubmit={(x) => void doSubmit(x)}
            onApprove={(x) => void doApprove(x)}
            onReject={openReject}
            onPost={(x) => void doPost(x)}
            onCancel={openCancel}
          />
        </div>
      ),
    },
  ], [navigate, busyId, canSubmit, canApprove, canPost, canCancel, partyName]); // eslint-disable-line react-hooks/exhaustive-deps

  const table = useReactTable({
    data: filtered,
    columns,
    state: { rowSelection, columnVisibility },
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: setColumnVisibility,
    enableRowSelection: true,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });

  const permDenied = query.error instanceof ApiError && query.error.code === "PERMISSION_DENIED";
  const state: ViewState = !currentId
    ? "loading"
    : !canView || permDenied
      ? "permission-denied"
      : query.isLoading
        ? "loading"
        : query.isError
          ? "error"
          : filtered.length === 0
            ? (filtersActive ? "empty-filtered" : "empty-new")
            : "success";

  const from = total === 0 ? 0 : page * LIMIT + 1;
  const to = page * LIMIT + items.length;
  const periodLabel = PERIOD_OPTIONS.find((p) => p.value === periodKey)?.label ?? "Tất cả";
  const statusLabel = statusFilter === ALL ? "Tất cả trạng thái" : voucherStatusLabel(statusFilter);
  const hideableColumns = table.getAllLeafColumns().filter((c) => c.getCanHide());

  // Nội dung tab "Thu, chi tiền" (KPI + toolbar + bảng).
  const thuChiTab = (
    <div className="space-y-4">
      {/* 3 KPI */}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Tổng thu kỳ"
          value={<span className="text-success">{formatMoney(kpis.thu)}</span>}
          hint={`Kỳ: ${periodLabel}`}
          icon={<ArrowDownToLine />}
          tone="success"
          loading={query.isLoading}
        />
        <StatCard
          label="Tổng chi kỳ"
          value={formatMoney(kpis.chi)}
          hint={`Kỳ: ${periodLabel}`}
          icon={<ArrowUpFromLine />}
          tone="danger"
          loading={query.isLoading}
        />
        <StatCard
          label="Chênh lệch (thu − chi)"
          value={<SignedMoney value={kpis.diff} />}
          hint={`Kỳ: ${periodLabel}`}
          icon={<Wallet />}
          tone={kpis.diff >= 0 ? "primary" : "danger"}
          loading={query.isLoading}
        />
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        {canCreate && (
          <>
            {/* Split-button Thu tiền */}
            <div className="flex">
              <Button className="rounded-r-none" onClick={() => navigate("/chung-tu/moi?type=RV&mode=pt")}>
                <ArrowDownToLine className="size-4" /> Thu tiền
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button className="rounded-l-none border-l border-primary-foreground/25 px-2" aria-label="Loại phiếu thu">
                    <ChevronDown className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onClick={() => navigate("/chung-tu/moi?type=RV&mode=pt")}>Phiếu thu tiền mặt (111)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate("/chung-tu/moi?type=RV&mode=pt")}>Phiếu thu tiền gửi (112)</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {/* Split-button Chi tiền */}
            <div className="flex">
              <Button variant="outline" className="rounded-r-none" onClick={() => navigate("/chung-tu/moi?type=PV&mode=pc")}>
                <ArrowUpFromLine className="size-4" /> Chi tiền
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="rounded-l-none border-l-0 px-2" aria-label="Loại phiếu chi">
                    <ChevronDown className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onClick={() => navigate("/chung-tu/moi?type=PV&mode=pc")}>Phiếu chi tiền mặt (111)</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate("/chung-tu/moi?type=PV&mode=pc")}>Phiếu chi tiền gửi (112)</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled>Trả theo hoá đơn (phase sau)</DropdownMenuItem>
                  <DropdownMenuItem disabled>Quyết toán tạm ứng (phase sau)</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </>
        )}

        <div className="relative min-w-44 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm số phiếu / đối tượng / diễn giải"
            className="pl-8"
          />
        </div>

        {/* Kỳ */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="gap-1.5">
              <ArrowDownUp className="size-4" /> Kỳ: {periodLabel} <ChevronDown className="size-4 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Kỳ hạch toán</DropdownMenuLabel>
            {PERIOD_OPTIONS.map((p) => (
              <DropdownMenuItem key={p.value} onClick={() => { setPeriodKey(p.value); setPage(0); }}>
                {p.value === periodKey && <Check className="size-4" />}
                <span className={cn(p.value !== periodKey && "pl-6")}>{p.label}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Trạng thái */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="gap-1.5">
              <ArrowUpDown className="size-4" /> {statusLabel} <ChevronDown className="size-4 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Trạng thái</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => { setStatusFilter(ALL); setPage(0); }}>
              <span className={cn(statusFilter !== ALL && "pl-6", "flex items-center gap-2")}>
                {statusFilter === ALL && <Check className="size-4" />} Tất cả trạng thái
              </span>
            </DropdownMenuItem>
            {STATUS_FILTERS.map((s) => (
              <DropdownMenuItem key={s} onClick={() => { setStatusFilter(s); setPage(0); }}>
                {statusFilter === s ? <Check className="size-4" /> : <span className="w-4" />}
                <span className={cn("size-2 rounded-full", voucherStatusTone(s))} aria-hidden />
                {voucherStatusLabel(s)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Ẩn/hiện cột */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="icon" aria-label="Ẩn/hiện cột"><Columns3 className="size-4" /></Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-52">
            <p className="mb-2 text-sm font-medium">Hiển thị cột</p>
            <div className="space-y-2">
              {hideableColumns.map((col) => (
                <label key={col.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={col.getIsVisible()}
                    onCheckedChange={(v) => col.toggleVisibility(!!v)}
                  />
                  {COLUMN_LABELS[col.id] ?? col.id}
                </label>
              ))}
            </div>
          </PopoverContent>
        </Popover>

        <Button variant="outline" size="icon" aria-label="Xuất Excel" onClick={() => exportVouchersCsv(filtered, partyName)}>
          <FileDown className="size-4" />
        </Button>

        {filtersActive && <Button variant="ghost" size="sm" onClick={clearFilters}>Xóa lọc</Button>}

        <Button variant="outline" size="icon" onClick={() => void query.refetch()} aria-label="Tải lại">
          <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} />
        </Button>
      </div>

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có chứng từ"
        emptyDescription="Bắt đầu bằng cách lập phiếu thu hoặc phiếu chi."
        createLabel="Thu tiền"
        createIcon={<Plus />}
        onCreate={canCreate ? () => navigate("/chung-tu/moi?type=RV&mode=pt") : undefined}
        onClearFilter={clearFilters}
      >
        {isMobile ? (
          <div className="space-y-2">
            {filtered.map((v) => (
              <Card key={v.id} className="p-3" onClick={() => setPeekId(v.id)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <VoucherNoCell v={v} />
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {formatDateVN(v.posting_date)} · {voucherTypeLabel(v.voucher_type)} · {partyName(v.party_id)}
                    </div>
                  </div>
                  <StatusBadge status={v.status} />
                </div>
                <div className="mt-1.5 line-clamp-1 text-sm">{v.remarks || <span className="text-muted-foreground">—</span>}</div>
                <div className="mt-2 flex items-center justify-between" onClick={(e) => e.stopPropagation()}>
                  <span className="text-sm">
                    {(() => {
                      const { thu, chi } = thuChiOf(v);
                      if (thu != null) return <span className="font-semibold tabular-nums text-success">+{formatMoney(thu)}</span>;
                      if (chi != null) return <span className="font-semibold tabular-nums">−{formatMoney(chi)}</span>;
                      return <span className="text-muted-foreground tabular-nums">{formatMoney(v.total_debit)}</span>;
                    })()}
                  </span>
                  <RowActionsMenu
                    v={v}
                    busy={busyId === v.id}
                    canSubmit={canSubmit}
                    canApprove={canApprove}
                    canPost={canPost}
                    canCancel={canCancel}
                    onPeek={(x) => setPeekId(x.id)}
                    onOpenFull={(x) => navigate(`/chung-tu/${x.id}`)}
                    onSubmit={(x) => void doSubmit(x)}
                    onApprove={(x) => void doApprove(x)}
                    onReject={openReject}
                    onPost={(x) => void doPost(x)}
                    onCancel={openCancel}
                  />
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-border">
            <Table className="min-w-[1180px]">
              <TableHeader>
                {table.getHeaderGroups().map((hg) => (
                  <TableRow key={hg.id} className="bg-muted hover:bg-muted">
                    {hg.headers.map((h) => (
                      <TableHead
                        key={h.id}
                        className={stickyCls(h.column.id, true)}
                        style={{ width: h.getSize() }}
                      >
                        {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow
                    key={row.id}
                    className="group cursor-pointer"
                    data-state={row.getIsSelected() ? "selected" : undefined}
                    onClick={() => setPeekId(row.original.id)}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id} className={stickyCls(cell.column.id, false)}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {/* Footer đếm + phân trang server */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="tabular-nums">
            {from}–{to} / {total} chứng từ · kỳ {periodLabel}
            {q.trim() && ` · lọc "${q.trim()}"`}
          </span>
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
    </div>
  );

  return (
    <div className="space-y-4 pb-24">
      <PageHeader
        title="Chứng từ"
        subtitle="Thu, chi tiền — phiếu thu / phiếu chi / chứng từ chung (doc 44 §D.1–D.3)"
        icon={<ReceiptText />}
        actions={
          canCreate && (
            <Button variant="outline" onClick={() => navigate("/chung-tu/moi")}>
              <Plus className="size-4" /> Chứng từ chung
            </Button>
          )
        }
      />

      <VoucherWorkspaceTabs>{thuChiTab}</VoucherWorkspaceTabs>

      {/* Dải hành động hàng loạt nổi */}
      <VoucherBulkBar
        count={selected.length}
        busy={bulkBusy}
        canPost={canPost}
        canCancel={canCancel}
        postableCount={postable.length}
        cancellableCount={cancellable.length}
        deletableCount={deletable.length}
        onPost={() => void bulkPost()}
        onCancel={() => setBulkCancelOpen(true)}
        onPrint={() => window.print()}
        onClear={() => setRowSelection({})}
      />

      {/* Panel xem nhanh */}
      <VoucherPeekSheet
        voucherId={peekId}
        onOpenChange={(o) => { if (!o) setPeekId(null); }}
        onOpenFull={(id) => { setPeekId(null); navigate(`/chung-tu/${id}`); }}
        onChanged={() => void qc.invalidateQueries({ queryKey: ["vouchers"] })}
        partyName={partyName}
      />

      {/* Hủy 1 chứng từ (bút toán đảo) */}
      <AlertDialog open={!!cancelTarget} onOpenChange={(o) => { if (!o) { setCancelTarget(null); setCancelReason(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hủy chứng từ {cancelTarget?.voucher_no ?? ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              Hủy sẽ sinh bút toán đảo (không xóa sổ cái). Vui lòng nhập lý do hủy.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Lý do hủy…" rows={3} autoFocus />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyId === cancelTarget?.id}>Đóng</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-white hover:bg-danger/90"
              disabled={!cancelReason.trim() || busyId === cancelTarget?.id}
              onClick={(e) => { e.preventDefault(); void doCancel(); }}
            >
              <Ban className="size-4" /> Xác nhận hủy
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Từ chối duyệt (trả về nháp) */}
      <AlertDialog open={!!rejectTarget} onOpenChange={(o) => { if (!o) { setRejectTarget(null); setRejectReason(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Từ chối chứng từ {rejectTarget?.voucher_no ?? "(nháp)"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Từ chối sẽ trả chứng từ về trạng thái nháp để chỉnh sửa. Vui lòng nhập lý do.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Lý do từ chối…" rows={3} autoFocus />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyId === rejectTarget?.id}>Đóng</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-white hover:bg-danger/90"
              disabled={!rejectReason.trim() || busyId === rejectTarget?.id}
              onClick={(e) => { e.preventDefault(); void doReject(); }}
            >
              <X className="size-4" /> Xác nhận từ chối
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Hủy hàng loạt (1 lý do áp cho các chứng từ đã ghi sổ đang chọn) */}
      <AlertDialog open={bulkCancelOpen} onOpenChange={(o) => { if (!o) { setBulkCancelOpen(false); setBulkCancelReason(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hủy {cancellable.length} chứng từ đã ghi sổ?</AlertDialogTitle>
            <AlertDialogDescription>
              Mỗi chứng từ sẽ sinh bút toán đảo. Lý do dưới đây áp dụng cho tất cả.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea value={bulkCancelReason} onChange={(e) => setBulkCancelReason(e.target.value)} placeholder="Lý do hủy…" rows={3} autoFocus />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkBusy}>Đóng</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-white hover:bg-danger/90"
              disabled={!bulkCancelReason.trim() || bulkBusy || cancellable.length === 0}
              onClick={(e) => { e.preventDefault(); void bulkCancel(); }}
            >
              {bulkBusy ? <Loader2 className="size-4 animate-spin" /> : <Ban className="size-4" />} Xác nhận hủy
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
