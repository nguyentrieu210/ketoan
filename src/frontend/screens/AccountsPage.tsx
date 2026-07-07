import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useReactTable,
  getCoreRowModel,
  getExpandedRowModel,
  flexRender,
  type ColumnDef,
  type ExpandedState,
  type RowSelectionState,
} from "@tanstack/react-table";
import { ChevronRight, ChevronDown, Plus, Pencil, RefreshCw, ListTree, Search } from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useIsMobile } from "@/hooks/useIsMobile";
import { accountTypeLabel, rootTypeTone } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { AccountFormDialog, type AccountLite } from "@/components/forms/AccountFormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type AccountNode = {
  id: string;
  company_id: string;
  account_code: string;
  account_number: string | null;
  account_name: string;
  account_type: string | null;
  root_type: string | null;
  parent_account_id: string | null;
  is_group: number;
  currency: string;
  status: string;
  has_gl?: number;
  children: AccountNode[];
};

type AccountsResponse = { items: AccountNode[]; tree?: AccountNode[] };

const ROOT_TYPES = [
  { value: "Asset", label: "Tài sản" },
  { value: "Liability", label: "Nợ phải trả" },
  { value: "Equity", label: "Vốn chủ sở hữu" },
  { value: "Income", label: "Doanh thu" },
  { value: "Expense", label: "Chi phí" },
];

const ALL = "__all__";

/** Cây → phẳng (kèm depth) cho card list mobile. */
function flatten(nodes: AccountNode[], depth = 0, out: Array<{ node: AccountNode; depth: number }> = []) {
  for (const n of nodes) {
    out.push({ node: n, depth });
    if (n.children?.length) flatten(n.children, depth + 1, out);
  }
  return out;
}

function GroupBadge({ isGroup }: { isGroup: number }) {
  return isGroup
    ? <Badge className="border-transparent bg-locked/15 text-locked">Nhóm</Badge>
    : <Badge variant="secondary">Chi tiết</Badge>;
}

function GlBadge({ hasGl }: { hasGl?: number }) {
  if (hasGl === undefined) return <span className="text-xs text-muted-foreground">—</span>;
  return hasGl
    ? <Badge className="border-transparent bg-success/12 text-success">Đã phát sinh</Badge>
    : <Badge variant="outline" className="text-muted-foreground">Chưa</Badge>;
}

/** COA — Hệ thống tài khoản dạng cây (doc 44 §C.3). Read-only slice. */
export default function AccountsPage() {
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);

  const [rootType, setRootType] = useState<string>(ALL);
  const [isGroup, setIsGroup] = useState<string>(ALL);
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<ExpandedState>(true);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  /** Form thêm/sửa tài khoản (null = đóng). */
  const [form, setForm] = useState<{ mode: "create" | "edit"; account: AccountLite | null } | null>(null);

  const filtersActive = rootType !== ALL || isGroup !== ALL || q.trim() !== "";

  const query = useQuery({
    queryKey: ["accounts", currentId, rootType, isGroup, q.trim()],
    enabled: !!currentId,
    queryFn: () =>
      api.get<AccountsResponse>("/accounts", {
        include: "tree",
        root_type: rootType === ALL ? undefined : rootType,
        is_group: isGroup === ALL ? undefined : isGroup,
        q: q.trim() || undefined,
      }),
  });

  const tree = useMemo<AccountNode[]>(() => query.data?.tree ?? query.data?.items ?? [], [query.data]);
  const flat = useMemo(() => flatten(tree), [tree]);

  const columns = useMemo<ColumnDef<AccountNode>[]>(() => [
    {
      id: "select",
      header: ({ table }) => (
        <Checkbox
          checked={table.getIsAllRowsSelected() ? true : table.getIsSomeRowsSelected() ? "indeterminate" : false}
          onCheckedChange={(v) => table.toggleAllRowsSelected(!!v)}
          aria-label="Chọn tất cả"
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(v) => row.toggleSelected(!!v)}
          aria-label="Chọn dòng"
        />
      ),
      size: 36,
      enableSorting: false,
    },
    {
      id: "stt",
      header: "STT",
      cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{row.index + 1}</span>,
      size: 48,
    },
    {
      id: "number",
      header: "Số hiệu",
      cell: ({ row }) => {
        const a = row.original;
        const canExpand = row.getCanExpand();
        return (
          <div className="flex items-center gap-1" style={{ paddingLeft: row.depth * 18 }}>
            {canExpand ? (
              <button onClick={row.getToggleExpandedHandler()} className="grid size-5 place-items-center rounded hover:bg-accent" aria-label="Mở/đóng nhánh">
                {row.getIsExpanded() ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              </button>
            ) : (
              <span className="inline-block w-5" />
            )}
            <span className="font-semibold tabular-nums text-primary">{a.account_number ?? a.account_code}</span>
          </div>
        );
      },
    },
    {
      id: "name",
      header: "Tên tài khoản",
      cell: ({ row }) => <span className="truncate">{row.original.account_name}</span>,
    },
    {
      id: "type",
      header: "Loại",
      cell: ({ row }) => {
        const a = row.original;
        return (
          <Badge className={cn("font-medium", rootTypeTone(a.root_type))}>
            {accountTypeLabel(a.account_type, a.root_type)}
          </Badge>
        );
      },
    },
    {
      id: "group",
      header: "Tính chất",
      cell: ({ row }) => <GroupBadge isGroup={row.original.is_group} />,
      size: 100,
    },
    {
      id: "gl",
      header: "Ghi sổ",
      cell: ({ row }) => <GlBadge hasGl={row.original.has_gl} />,
      size: 110,
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Sửa tài khoản"
            onClick={() => setForm({ mode: "edit", account: row.original })}
          >
            <Pencil className="size-4" />
          </Button>
        </div>
      ),
      size: 56,
    },
  ], []);

  const table = useReactTable({
    data: tree,
    columns,
    state: { expanded, rowSelection },
    onExpandedChange: setExpanded,
    onRowSelectionChange: setRowSelection,
    getSubRows: (row) => row.children,
    getRowId: (row) => row.id,
    enableRowSelection: true,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
  });

  const selectedCount = Object.keys(rowSelection).length;

  function clearFilters() {
    setRootType(ALL);
    setIsGroup(ALL);
    setQ("");
  }

  // Trạng thái hiển thị (6 states).
  const state: ViewState = !currentId
    ? "loading"
    : query.isLoading
      ? "loading"
      : query.isError
        ? "error"
        : flat.length === 0
          ? (filtersActive ? "empty-filtered" : "empty-new")
          : "success";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Hệ thống tài khoản"
        subtitle="Danh mục / Hệ thống tài khoản (COA)"
        actions={
          <Button onClick={() => setForm({ mode: "create", account: null })}>
            <Plus className="size-4" /> Thêm tài khoản
          </Button>
        }
      />

      {/* Toolbar lọc */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm số hiệu / tên tài khoản" className="pl-8" />
        </div>
        <Select value={rootType} onValueChange={setRootType}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Loại tài khoản" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Tất cả loại</SelectItem>
            {ROOT_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={isGroup} onValueChange={setIsGroup}>
          <SelectTrigger className="w-40"><SelectValue placeholder="Tính chất" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Tất cả tính chất</SelectItem>
            <SelectItem value="1">Tài khoản nhóm</SelectItem>
            <SelectItem value="0">Tài khoản chi tiết</SelectItem>
          </SelectContent>
        </Select>
        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>Xóa lọc</Button>
        )}
        <Button variant="outline" size="icon" onClick={() => void query.refetch()} aria-label="Tải lại" className="ml-auto">
          <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} />
        </Button>
      </div>

      {/* Dải chọn hàng loạt (placeholder read-only) */}
      {selectedCount > 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-border bg-accent/40 px-3 py-2 text-sm">
          <span className="font-medium">{selectedCount} đã chọn</span>
          <Button
            variant="ghost"
            size="sm"
            disabled={selectedCount !== 1}
            onClick={() => {
              const id = Object.keys(rowSelection)[0];
              const found = flat.find((f) => f.node.id === id)?.node;
              if (found) setForm({ mode: "edit", account: found });
            }}
          >
            <Pencil className="size-4" /> Sửa
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setRowSelection({})}>Bỏ chọn</Button>
        </div>
      )}

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có tài khoản"
        emptyDescription="Công ty này chưa có hệ thống tài khoản. Seed COA theo Thông tư 99 để bắt đầu."
        onClearFilter={clearFilters}
      >
        {isMobile ? (
          <div className="space-y-2">
            {flat.map(({ node, depth }) => (
              <Card key={node.id} className="p-3" style={{ marginLeft: depth * 12 }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums text-primary">{node.account_number ?? node.account_code}</span>
                      <GroupBadge isGroup={node.is_group} />
                    </div>
                    <div className="mt-0.5 truncate text-sm">{node.account_name}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Badge className={cn("font-medium", rootTypeTone(node.root_type))}>
                      {accountTypeLabel(node.account_type, node.root_type)}
                    </Badge>
                    <Button variant="ghost" size="icon" className="size-8" aria-label="Sửa tài khoản" onClick={() => setForm({ mode: "edit", account: node })}>
                      <Pencil className="size-4" />
                    </Button>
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
                  <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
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
        <ListTree className="size-3.5" />
        {flat.length} tài khoản · thêm / sửa tại chỗ (xóa hàng loạt ở phase sau)
      </div>

      {/* Form gốc COA (thêm/sửa) — AccountsPage làm chủ <Dialog>, AccountFormDialog trả <DialogContent>. */}
      <Dialog open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        {form && (
          <AccountFormDialog
            mode={form.mode}
            account={form.account}
            onSaved={() => { setForm(null); void query.refetch(); }}
          />
        )}
      </Dialog>
    </div>
  );
}
