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
 * cột phải viewer. 3 báo cáo core — mỗi cái đọc ĐÚNG shape backend riêng:
 *   - S05 Bảng cân đối tài khoản   → GET /trial-balance   → {rows[], summary{}}
 *   - B01 Bảng cân đối kế toán      → GET /reports/bctc/balance-sheet    → {sections[], summary}
 *   - B02 Báo cáo kết quả kinh doanh → GET /reports/bctc/income-statement → {revenue_rows[], expense_rows[], profit}
 * ------------------------------------------------------------------------- */

type ReportKind = "trial-balance" | "balance-sheet" | "income-statement";

type ReportDef = {
  code: string;
  name: string;
  group: string;
  endpoint: string;
  kind: ReportKind;
  icon: typeof Scale;
};

const REPORTS: ReportDef[] = [
  { code: "S05", name: "Bảng cân đối tài khoản", group: "Sổ kế toán", endpoint: "/trial-balance", kind: "trial-balance", icon: Scale },
  { code: "B01", name: "Bảng cân đối kế toán", group: "Báo cáo tài chính", endpoint: "/reports/bctc/balance-sheet", kind: "balance-sheet", icon: FileSpreadsheet },
  { code: "B02", name: "Báo cáo kết quả kinh doanh", group: "Báo cáo tài chính", endpoint: "/reports/bctc/income-statement", kind: "income-statement", icon: TrendingUp },
];

/** Kỳ mặc định = tháng hiện tại (yyyy-MM). */
function currentPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** yyyy-MM → khoảng ngày [từ, đến] để lọc GL theo posting_date (backend không dùng period_id kiểu tháng). */
function monthRange(period: string): { from: string; to: string } {
  const [y, m] = period.split("-").map(Number);
  if (!y || !m) return { from: "", to: "" };
  const last = new Date(y, m, 0).getDate();
  return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, "0")}` };
}

/* ===== Types theo shape THẬT backend (worker/routes) ===== */

/** GET /trial-balance (gl.ts): rows[] + summary object. */
type TbRow = {
  account_id: string;
  account_number: string | null;
  account_name: string;
  opening_debit: number;
  opening_credit: number;
  period_debit: number;
  period_credit: number;
  closing_debit: number;
  closing_credit: number;
};
type TrialBalanceResponse = {
  rows: TbRow[];
  summary: {
    total_period_debit: number;
    total_period_credit: number;
    total_closing_debit: number;
    total_closing_credit: number;
    balanced: boolean;
  };
};

/** Dòng TK trong BCTC (reports.ts): account_number/account_name + amount. */
type BctcRow = {
  account_id: string;
  account_number: string | null;
  account_name: string;
  amount: number;
};

/** GET /reports/bctc/balance-sheet: sections[] + summary. */
type BsSection = { code: string; label: string; total: number; rows: BctcRow[] };
type BalanceSheetResponse = {
  as_of: string | null;
  sections: BsSection[];
  summary: {
    total_assets: number;
    total_liabilities: number;
    total_equity: number;
    total_liabilities_equity: number;
    balanced: boolean;
  };
};

/** GET /reports/bctc/income-statement: revenue/expense rows + profit. */
type IncomeStatementResponse = {
  from: string | null;
  to: string | null;
  revenue: number;
  expense: number;
  profit: number;
  revenue_rows: BctcRow[];
  expense_rows: BctcRow[];
};

/** Tiền có dấu: âm → đỏ bọc ngoặc (doc 44 §I.3). */
function SignedMoney({ value, className }: { value: number | null | undefined; className?: string }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return <span className="tabular-nums">{String(value)}</span>;
  const neg = n < 0;
  return (
    <span className={cn("tabular-nums", neg && "text-danger", n === 0 && "text-muted-foreground", className)}>
      {neg ? `(${formatMoney(Math.abs(n))})` : formatMoney(n)}
    </span>
  );
}

/** Ô phát sinh/số dư: 0 → dấu chấm mờ cho dễ đọc. */
function AmountCell({ value }: { value: number }) {
  return value ? <span className="tabular-nums">{formatMoney(value)}</span> : <span className="text-muted-foreground/50">·</span>;
}

/* ===== Viewer: S05 Bảng cân đối tài khoản (Trial Balance) ===== */

function TrialBalanceView({ report }: { report: ReportDef }) {
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);
  const [period, setPeriod] = useState(currentPeriod());

  const query = useQuery({
    queryKey: ["trial-balance", currentId, period],
    enabled: !!currentId,
    queryFn: () => api.get<TrialBalanceResponse>(report.endpoint, monthRange(period)),
  });

  const rows = query.data?.rows ?? [];
  const summary = query.data?.summary;
  const balanced = summary?.balanced ?? false;

  const totals = useMemo(() => {
    return rows.reduce(
      (a, r) => ({
        periodDebit: a.periodDebit + (r.period_debit || 0),
        periodCredit: a.periodCredit + (r.period_credit || 0),
        closingDebit: a.closingDebit + (r.closing_debit || 0),
        closingCredit: a.closingCredit + (r.closing_credit || 0),
      }),
      { periodDebit: 0, periodCredit: 0, closingDebit: 0, closingCredit: 0 },
    );
  }, [rows]);

  const state: ViewState = !currentId
    ? "loading"
    : query.isLoading
      ? "loading"
      : query.isError
        ? "error"
        : rows.length === 0
          ? "empty-new"
          : "success";

  return (
    <div className="space-y-3">
      <ViewerHeader
        report={report}
        rightBadge={
          rows.length > 0 ? (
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
            <label className="text-xs font-medium text-muted-foreground">Kỳ (tháng)</label>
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
        emptyDescription="Kỳ đã chọn chưa có phát sinh nào để tổng hợp."
      >
        {isMobile ? (
          <div className="space-y-2">
            {rows.map((r) => (
              <Card key={r.account_id} className="p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold tabular-nums text-primary">{r.account_number}</span>
                  <span className="text-xs text-muted-foreground">
                    Dư cuối:{" "}
                    <b className="text-foreground">
                      {r.closing_debit ? `Nợ ${formatMoney(r.closing_debit)}` : r.closing_credit ? `Có ${formatMoney(r.closing_credit)}` : "0"}
                    </b>
                  </span>
                </div>
                <div className="mt-0.5 truncate text-sm">{r.account_name}</div>
                <div className="mt-1.5 grid grid-cols-2 gap-1 text-xs text-muted-foreground">
                  <span>PS Nợ: <b className="tabular-nums text-foreground">{formatMoney(r.period_debit)}</b></span>
                  <span>PS Có: <b className="tabular-nums text-foreground">{formatMoney(r.period_credit)}</b></span>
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
                  <TableHead className="text-right">PS Nợ</TableHead>
                  <TableHead className="text-right">PS Có</TableHead>
                  <TableHead className="text-right">Dư cuối Nợ</TableHead>
                  <TableHead className="text-right">Dư cuối Có</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.account_id}>
                    <TableCell className="font-medium tabular-nums text-primary">{r.account_number}</TableCell>
                    <TableCell><span className="line-clamp-1">{r.account_name}</span></TableCell>
                    <TableCell className="text-right"><AmountCell value={r.period_debit} /></TableCell>
                    <TableCell className="text-right"><AmountCell value={r.period_credit} /></TableCell>
                    <TableCell className="text-right"><AmountCell value={r.closing_debit} /></TableCell>
                    <TableCell className="text-right"><AmountCell value={r.closing_credit} /></TableCell>
                  </TableRow>
                ))}
                <TableRow className="border-t-2 border-border bg-muted/40 font-semibold">
                  <TableCell colSpan={2}>Tổng cộng</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(summary?.total_period_debit ?? totals.periodDebit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(summary?.total_period_credit ?? totals.periodCredit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(summary?.total_closing_debit ?? totals.closingDebit)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(summary?.total_closing_credit ?? totals.closingCredit)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        )}

        {rows.length > 0 && (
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

/* ===== Viewer: B01 Bảng cân đối kế toán (balance-sheet) ===== */

function BalanceSheetView({ report }: { report: ReportDef }) {
  const currentId = useCompanyStore((s) => s.currentId);

  const query = useQuery({
    queryKey: ["balance-sheet", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<BalanceSheetResponse>(report.endpoint),
  });

  const sections = query.data?.sections ?? [];
  const summary = query.data?.summary;
  const balanced = summary?.balanced ?? false;
  const hasData = sections.some((s) => s.rows.length > 0);

  const state: ViewState = !currentId
    ? "loading"
    : query.isLoading
      ? "loading"
      : query.isError
        ? "error"
        : !hasData
          ? "empty-new"
          : "success";

  return (
    <div className="space-y-3">
      <ViewerHeader
        report={report}
        rightBadge={
          hasData ? (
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
      />

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có số liệu"
        emptyDescription="Chưa có số dư tài khoản để lên bảng cân đối. Ghi sổ chứng từ rồi thử lại."
      >
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="w-28">Số hiệu</TableHead>
                <TableHead>Chỉ tiêu</TableHead>
                <TableHead className="text-right">Số tiền</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sections.map((sec) => (
                <SectionRows key={sec.code} label={sec.label} total={sec.total} rows={sec.rows} />
              ))}
            </TableBody>
          </Table>
        </div>

        {summary && (
          <div className="grid gap-2 sm:grid-cols-2">
            <SummaryTile label="Tổng tài sản" value={summary.total_assets} accent="primary" />
            <SummaryTile label="Tổng nguồn vốn (Nợ + Vốn CSH)" value={summary.total_liabilities_equity} accent="primary" />
          </div>
        )}
      </StateBlock>
    </div>
  );
}

/* ===== Viewer: B02 Báo cáo kết quả kinh doanh (income-statement) ===== */

function IncomeStatementView({ report }: { report: ReportDef }) {
  const currentId = useCompanyStore((s) => s.currentId);

  const query = useQuery({
    queryKey: ["income-statement", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<IncomeStatementResponse>(report.endpoint),
  });

  const data = query.data;
  const revenueRows = data?.revenue_rows ?? [];
  const expenseRows = data?.expense_rows ?? [];
  const hasData = revenueRows.length > 0 || expenseRows.length > 0;
  const profit = data?.profit ?? 0;

  const state: ViewState = !currentId
    ? "loading"
    : query.isLoading
      ? "loading"
      : query.isError
        ? "error"
        : !hasData
          ? "empty-new"
          : "success";

  return (
    <div className="space-y-3">
      <ViewerHeader report={report} onRefresh={() => void query.refetch()} refreshing={query.isFetching} />

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có số liệu"
        emptyDescription="Kỳ này chưa có doanh thu / chi phí để lên biểu. Ghi sổ chứng từ rồi thử lại."
      >
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="w-28">Số hiệu</TableHead>
                <TableHead>Chỉ tiêu</TableHead>
                <TableHead className="text-right">Số tiền</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <SectionRows label="Doanh thu" total={data?.revenue ?? 0} rows={revenueRows} />
              <SectionRows label="Chi phí" total={data?.expense ?? 0} rows={expenseRows} />
              <TableRow className="border-t-2 border-border bg-primary/5 font-semibold">
                <TableCell />
                <TableCell>Lợi nhuận (Doanh thu − Chi phí)</TableCell>
                <TableCell className="text-right"><SignedMoney value={profit} className="font-semibold" /></TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <SummaryTile label="Doanh thu" value={data?.revenue ?? 0} accent="success" />
          <SummaryTile label="Chi phí" value={data?.expense ?? 0} accent="danger" />
          <SummaryTile label="Lợi nhuận" value={profit} accent={profit >= 0 ? "success" : "danger"} />
        </div>
      </StateBlock>
    </div>
  );
}

/* ===== Khối hàng 1 section (header nhóm + các dòng TK + tổng nhóm) ===== */

function SectionRows({ label, total, rows }: { label: string; total: number; rows: BctcRow[] }) {
  return (
    <>
      <TableRow className="bg-muted/30 font-semibold">
        <TableCell />
        <TableCell>{label}</TableCell>
        <TableCell className="text-right"><SignedMoney value={total} className="font-semibold" /></TableCell>
      </TableRow>
      {rows.length === 0 ? (
        <TableRow>
          <TableCell />
          <TableCell className="pl-6 text-sm italic text-muted-foreground">Không có số liệu</TableCell>
          <TableCell className="text-right text-muted-foreground/50">·</TableCell>
        </TableRow>
      ) : (
        rows.map((r) => (
          <TableRow key={r.account_id}>
            <TableCell className="tabular-nums font-medium text-primary">{r.account_number}</TableCell>
            <TableCell className="pl-6"><span className="line-clamp-1">{r.account_name}</span></TableCell>
            <TableCell className="text-right"><SignedMoney value={r.amount} /></TableCell>
          </TableRow>
        ))
      )}
    </>
  );
}

/* ===== Ô tổng (KPI) dưới báo cáo ===== */

function SummaryTile({ label, value, accent }: { label: string; value: number; accent: "primary" | "success" | "danger" }) {
  const tone =
    accent === "success" ? "text-success" : accent === "danger" ? "text-danger" : "text-primary";
  return (
    <Card className="p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-0.5 text-lg font-semibold tabular-nums", tone)}>
        <SignedMoney value={value} className="text-lg font-semibold" />
      </div>
    </Card>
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
    report.kind === "trial-balance" ? (
      <TrialBalanceView report={report} />
    ) : report.kind === "balance-sheet" ? (
      <BalanceSheetView report={report} />
    ) : (
      <IncomeStatementView report={report} />
    );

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
