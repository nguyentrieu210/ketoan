import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Download, Printer, RefreshCw, Scale, FileSpreadsheet, TrendingUp, CheckCircle2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatMoney } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/* ---------------------------------------------------------------------------
 * Trung tâm báo cáo (doc 44 §I). Master-detail: cột trái danh mục báo cáo,
 * cột phải viewer. 3 báo cáo core:
 *   - TB  Bảng cân đối tài khoản   → GET /trial-balance?period
 *   - B01 Bảng cân đối kế toán      → GET /reports/bctc/balance-sheet
 *   - B02 Báo cáo kết quả kinh doanh → GET /reports/bctc/income-statement
 * TB có shape cố định; B01/B02 render qua khung generic {columns, rows, summary}.
 * ------------------------------------------------------------------------- */

type ReportKind = "trial-balance" | "bctc";

type ReportDef = {
  code: string;
  name: string;
  group: string;
  endpoint: string;
  kind: ReportKind;
  icon: typeof Scale;
  /** TB cần chọn kỳ (period). */
  needsPeriod?: boolean;
};

const REPORTS: ReportDef[] = [
  { code: "S05", name: "Bảng cân đối tài khoản", group: "Sổ kế toán", endpoint: "/trial-balance", kind: "trial-balance", icon: Scale, needsPeriod: true },
  { code: "B01", name: "Bảng cân đối kế toán", group: "Báo cáo tài chính", endpoint: "/reports/bctc/balance-sheet", kind: "bctc", icon: FileSpreadsheet },
  { code: "B02", name: "Báo cáo kết quả kinh doanh", group: "Báo cáo tài chính", endpoint: "/reports/bctc/income-statement", kind: "bctc", icon: TrendingUp },
];

/** Kỳ mặc định = tháng hiện tại (yyyy-MM). */
function currentPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/* ===== Types theo hợp đồng API ===== */

type TrialBalanceItem = {
  account_code: string;
  account_name: string;
  opening: number;
  period_debit: number;
  period_credit: number;
  closing: number;
};
type TrialBalanceResponse = {
  items: TrialBalanceItem[];
  summary: { balanced: boolean; total_opening?: number; total_debit?: number; total_credit?: number; total_closing?: number };
};

/** Khung generic cho BCTC B01/B02 (doc 44 §I.3): cột + hàng dựng động. */
type RptColumn = { key: string; label: string; type?: "text" | "money" | "number"; align?: "left" | "right" };
type RptRow = {
  indent?: number;
  bold?: boolean;
  [key: string]: string | number | boolean | null | undefined;
};
type RptResponse = {
  title?: string;
  columns: RptColumn[];
  rows: RptRow[];
  summary?: Array<{ label: string; value: string | number }>;
};

/** Tiền có dấu: âm → đỏ bọc ngoặc (doc 44 §I.3). */
function SignedMoney({ value, className }: { value: number | null | undefined; className?: string }) {
  if (value === null || value === undefined || value === "") return <span className="text-muted-foreground">—</span>;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return <span className="tabular-nums">{String(value)}</span>;
  const neg = n < 0;
  return (
    <span className={cn("tabular-nums", neg && "text-danger", n === 0 && "text-muted-foreground", className)}>
      {neg ? `(${formatMoney(Math.abs(n))})` : formatMoney(n)}
    </span>
  );
}

/* ===== Viewer: Bảng cân đối tài khoản (Trial Balance) ===== */

function TrialBalanceView({ report }: { report: ReportDef }) {
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);
  const [period, setPeriod] = useState(currentPeriod());

  const query = useQuery({
    queryKey: ["trial-balance", currentId, period],
    enabled: !!currentId,
    queryFn: () => api.get<TrialBalanceResponse>(report.endpoint, { period }),
  });

  const items = query.data?.items ?? [];
  const summary = query.data?.summary;
  const balanced = summary?.balanced ?? false;

  const totals = useMemo(() => {
    return items.reduce(
      (a, it) => ({
        opening: a.opening + (it.opening || 0),
        debit: a.debit + (it.period_debit || 0),
        credit: a.credit + (it.period_credit || 0),
        closing: a.closing + (it.closing || 0),
      }),
      { opening: 0, debit: 0, credit: 0, closing: 0 },
    );
  }, [items]);

  const state: ViewState = !currentId
    ? "loading"
    : query.isLoading
      ? "loading"
      : query.isError
        ? "error"
        : items.length === 0
          ? "empty-new"
          : "success";

  return (
    <div className="space-y-3">
      <ViewerHeader
        report={report}
        rightBadge={
          items.length > 0 ? (
            <Badge
              className={cn(
                "gap-1.5 border-transparent font-medium",
                balanced ? "bg-success/12 text-success" : "bg-danger/12 text-danger",
              )}
            >
              {balanced ? <CheckCircle2 className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
              {balanced ? "Cân ✓" : "Lệch — kiểm tra"}
            </Badge>
          ) : undefined
        }
        onRefresh={() => void query.refetch()}
        refreshing={query.isFetching}
        filters={
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Kỳ</label>
            <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-40" />
          </div>
        }
      />

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có số liệu"
        emptyDescription="Kỳ đã chọn chưa có số dư / phát sinh nào để tổng hợp."
      >
        {isMobile ? (
          <div className="space-y-2">
            {items.map((it) => (
              <Card key={it.account_code} className="p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold tabular-nums text-primary">{it.account_code}</span>
                  <SignedMoney value={it.closing} className="font-medium" />
                </div>
                <div className="mt-0.5 truncate text-sm">{it.account_name}</div>
                <div className="mt-1.5 grid grid-cols-3 gap-1 text-xs text-muted-foreground">
                  <span>Đầu: <b className="tabular-nums text-foreground">{formatMoney(it.opening)}</b></span>
                  <span>PS Nợ: <b className="tabular-nums text-foreground">{formatMoney(it.period_debit)}</b></span>
                  <span>PS Có: <b className="tabular-nums text-foreground">{formatMoney(it.period_credit)}</b></span>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="w-28">Tài khoản</TableHead>
                  <TableHead>Tên tài khoản</TableHead>
                  <TableHead className="text-right">Dư đầu kỳ</TableHead>
                  <TableHead className="text-right">PS Nợ</TableHead>
                  <TableHead className="text-right">PS Có</TableHead>
                  <TableHead className="text-right">Dư cuối kỳ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((it) => (
                  <TableRow key={it.account_code}>
                    <TableCell className="font-medium tabular-nums text-primary">{it.account_code}</TableCell>
                    <TableCell><span className="line-clamp-1">{it.account_name}</span></TableCell>
                    <TableCell className="text-right"><SignedMoney value={it.opening} /></TableCell>
                    <TableCell className="text-right tabular-nums">{it.period_debit ? formatMoney(it.period_debit) : <span className="text-muted-foreground/50">·</span>}</TableCell>
                    <TableCell className="text-right tabular-nums">{it.period_credit ? formatMoney(it.period_credit) : <span className="text-muted-foreground/50">·</span>}</TableCell>
                    <TableCell className="text-right"><SignedMoney value={it.closing} /></TableCell>
                  </TableRow>
                ))}
                <TableRow className="border-t-2 border-border bg-muted/40 font-semibold">
                  <TableCell colSpan={2}>Tổng cộng</TableCell>
                  <TableCell className="text-right"><SignedMoney value={summary?.total_opening ?? totals.opening} className="font-semibold" /></TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(summary?.total_debit ?? totals.debit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(summary?.total_credit ?? totals.credit)}</TableCell>
                  <TableCell className="text-right"><SignedMoney value={summary?.total_closing ?? totals.closing} className="font-semibold" /></TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        )}

        {/* Dòng kiểm cân Nợ = Có */}
        {items.length > 0 && (
          <div
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
              balanced ? "border-success/30 bg-success/8 text-success" : "border-danger/30 bg-danger/8 text-danger",
            )}
          >
            {balanced ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
            {balanced
              ? "Cân đối: Tổng phát sinh Nợ = Tổng phát sinh Có."
              : "Chưa cân: Tổng phát sinh Nợ ≠ Tổng phát sinh Có — rà soát chứng từ / số dư đầu."}
          </div>
        )}
      </StateBlock>
    </div>
  );
}

/* ===== Viewer: BCTC B01/B02 (khung generic columns/rows) ===== */

function BctcView({ report }: { report: ReportDef }) {
  const currentId = useCompanyStore((s) => s.currentId);

  const query = useQuery({
    queryKey: ["bctc", report.code, currentId],
    enabled: !!currentId,
    queryFn: () => api.get<RptResponse>(report.endpoint),
  });

  const columns = query.data?.columns ?? [];
  const rows = query.data?.rows ?? [];
  const summary = query.data?.summary ?? [];

  const state: ViewState = !currentId
    ? "loading"
    : query.isLoading
      ? "loading"
      : query.isError
        ? "error"
        : rows.length === 0
          ? "empty-new"
          : "success";

  function isNumericCol(c: RptColumn) {
    return c.type === "money" || c.type === "number" || c.align === "right";
  }

  return (
    <div className="space-y-3">
      <ViewerHeader
        report={report}
        onRefresh={() => void query.refetch()}
        refreshing={query.isFetching}
      />

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có số liệu"
        emptyDescription="Báo cáo này chưa có dữ liệu để lên biểu. Ghi sổ chứng từ rồi thử lại."
      >
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                {columns.map((c) => (
                  <TableHead key={c.key} className={cn(isNumericCol(c) && "text-right")}>
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, ri) => (
                <TableRow key={ri} className={cn(r.bold && "bg-muted/30 font-semibold")}>
                  {columns.map((c, ci) => {
                    const raw = r[c.key];
                    const numeric = isNumericCol(c);
                    return (
                      <TableCell key={c.key} className={cn(numeric && "text-right")}>
                        {ci === 0 && !numeric ? (
                          <span style={{ paddingLeft: (r.indent ?? 0) * 16 }} className="inline-block">
                            {raw === null || raw === undefined || raw === "" ? "—" : String(raw)}
                          </span>
                        ) : numeric ? (
                          <SignedMoney value={raw as number | null | undefined} className={cn(r.bold && "font-semibold")} />
                        ) : (
                          <span>{raw === null || raw === undefined || raw === "" ? "—" : String(raw)}</span>
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {summary.length > 0 && (
          <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
            {summary.map((s, i) => (
              <span key={i} className="text-muted-foreground">
                {s.label}:{" "}
                <b className="tabular-nums text-foreground">
                  {typeof s.value === "number" ? formatMoney(s.value) : s.value}
                </b>
              </span>
            ))}
          </div>
        )}
      </StateBlock>
    </div>
  );
}

/* ===== Header viewer dùng chung (tên + mã + nút xuất/in + filter) ===== */

function ViewerHeader({
  report,
  rightBadge,
  filters,
  onRefresh,
  refreshing,
}: {
  report: ReportDef;
  rightBadge?: ReactNode;
  filters?: ReactNode;
  onRefresh: () => void;
  refreshing?: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono text-xs tabular-nums">{report.code}</Badge>
          <h2 className="text-base font-semibold sm:text-lg">{report.name}</h2>
          {rightBadge}
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={() => toast.info("Xuất Excel sẽ được bổ sung ở phase sau.")}>
            <Download className="size-4" /> Xuất
          </Button>
          <Button variant="outline" size="sm" onClick={() => toast.info("In / PDF sẽ được bổ sung ở phase sau.")}>
            <Printer className="size-4" /> In
          </Button>
          <Button variant="outline" size="icon" onClick={onRefresh} aria-label="Tải lại">
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
          </Button>
        </div>
      </div>
      {filters && <div className="flex flex-wrap items-end gap-2">{filters}</div>}
    </div>
  );
}

/* ===== Trang: Trung tâm báo cáo ===== */

export default function BaoCaoPage() {
  const isMobile = useIsMobile();
  const [selected, setSelected] = useState<string>(REPORTS[0].code);
  const report = REPORTS.find((r) => r.code === selected) ?? REPORTS[0];

  // Gom theo nhóm cho panel trái.
  const groups = useMemo(() => {
    const map = new Map<string, ReportDef[]>();
    for (const r of REPORTS) {
      const arr = map.get(r.group) ?? [];
      arr.push(r);
      map.set(r.group, arr);
    }
    return Array.from(map.entries());
  }, []);

  const viewer =
    report.kind === "trial-balance" ? <TrialBalanceView report={report} /> : <BctcView report={report} />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Trung tâm báo cáo"
        subtitle="Sổ sách & Báo cáo tài chính — chọn báo cáo bên trái (doc 44 §I)"
        icon={<BarChart3 />}
      />

      {isMobile ? (
        <div className="space-y-3">
          {/* Chọn báo cáo bằng dải nút cuộn ngang trên mobile */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {REPORTS.map((r) => (
              <Button
                key={r.code}
                variant={r.code === selected ? "default" : "outline"}
                size="sm"
                className="shrink-0"
                onClick={() => setSelected(r.code)}
              >
                <r.icon className="size-4" /> {r.name}
              </Button>
            ))}
          </div>
          {viewer}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
          {/* Cột trái: danh mục báo cáo */}
          <aside className="space-y-4">
            {groups.map(([group, list]) => (
              <div key={group}>
                <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</div>
                <div className="space-y-1">
                  {list.map((r) => {
                    const active = r.code === selected;
                    return (
                      <button
                        key={r.code}
                        onClick={() => setSelected(r.code)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                          active
                            ? "border-primary/30 bg-primary/10 text-primary"
                            : "border-transparent hover:bg-accent",
                        )}
                      >
                        <r.icon className={cn("size-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
                        <span className="min-w-0 flex-1 truncate">{r.name}</span>
                        <Badge variant="outline" className="shrink-0 font-mono text-[10px] tabular-nums">{r.code}</Badge>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </aside>

          {/* Cột phải: viewer */}
          <section className="min-w-0">{viewer}</section>
        </div>
      )}
    </div>
  );
}
