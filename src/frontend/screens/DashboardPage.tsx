import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  FileClock,
  Lock,
  PieChart,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore, currentCompany } from "@/stores/company";
import { formatMoney, formatDateVN } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock } from "@/components/kit/StateBlock";
import { StatCard } from "@/components/kit/StatCard";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DashBlock, DashEmpty } from "@/components/dashboard/DashBlock";
import { DashKpiCard } from "@/components/dashboard/DashKpiCard";
import { DashChart } from "@/components/dashboard/DashChart";
import { DashAgingCard } from "@/components/dashboard/DashAgingCard";
import { DashDonutCard } from "@/components/dashboard/DashDonutCard";
import { DashChecklist } from "@/components/dashboard/DashChecklist";
import {
  MILLION,
  PERIOD_TABS,
  defaultPeriod,
  periodKey,
  rangeForKind,
  type AgingResp,
  type BreakdownResp,
  type ChecklistResp,
  type KpisResp,
  type PeriodKind,
  type PeriodState,
  type SeriesResp,
} from "@/components/dashboard/shared";

/* ============================================================================
 * Dashboard "Tổng quan" — số THẬT từ API, phong cách MISA (doc 44 §B.1).
 *   GET /api/dashboard/{kpis,revenue-expense-series,breakdown,aging,setup-checklist}
 *   (header X-Company-Id tự gắn ở apiClient). Tiền INTEGER đồng.
 *
 * Mỗi section = 1 query riêng + 1 <DashBlock> quản 6 trạng thái (skeleton/error/
 * empty/success). Đổi kỳ (segmented) → mọi query đổi queryKey → reload đồng loạt.
 * Biểu đồ vẽ SVG nội bộ (token màu hsl(var(--x)) → dark-mode tự khớp).
 * ========================================================================== */

/* -------- Skeleton từng khối -------------------------------------------------*/
function KpiSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <StatCard key={i} loading label="" value="" />
      ))}
    </div>
  );
}

function ChartSkeleton() {
  return (
    <div>
      <Skeleton className="h-[240px] w-full" />
      <div className="mt-3 flex gap-4">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
  );
}

function AgingSkeleton() {
  return (
    <Card className="p-5">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-3 h-7 w-32" />
      <Skeleton className="mt-3 h-2.5 w-full" />
      <div className="mt-3 grid grid-cols-2 gap-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-3 w-full" />
        ))}
      </div>
    </Card>
  );
}

function DonutSkeleton() {
  return (
    <Card className="flex items-center gap-5 p-5">
      <Skeleton className="size-[132px] shrink-0 rounded-full" />
      <div className="flex-1 space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-3 w-full" />
        ))}
      </div>
    </Card>
  );
}

/* ========================================================================== */
export default function DashboardPage() {
  const company = useCompanyStore(currentCompany);
  const currentId = useCompanyStore((s) => s.currentId);

  const [period, setPeriod] = useState<PeriodState>(() => defaultPeriod());
  const [draftFrom, setDraftFrom] = useState(period.from);
  const [draftTo, setDraftTo] = useState(period.to);

  function onTab(v: string) {
    if (!v) return;
    const kind = v as PeriodKind;
    if (kind === "custom") {
      setPeriod((p) => ({ kind: "custom", from: draftFrom || p.from, to: draftTo || p.to }));
      return;
    }
    const r = rangeForKind(kind);
    setPeriod({ kind, ...r });
    setDraftFrom(r.from);
    setDraftTo(r.to);
  }

  function applyCustom() {
    if (draftFrom && draftTo && draftFrom <= draftTo) {
      setPeriod({ kind: "custom", from: draftFrom, to: draftTo });
    }
  }

  const pk = periodKey(period);
  const range = { from: period.from, to: period.to };

  const kpisQ = useQuery({
    queryKey: ["dashboard", "kpis", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<KpisResp>("/dashboard/kpis", range),
  });
  const seriesQ = useQuery({
    queryKey: ["dashboard", "series", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<SeriesResp>("/dashboard/revenue-expense-series", { months: 12 }),
  });
  const breakdownQ = useQuery({
    queryKey: ["dashboard", "breakdown", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<BreakdownResp>("/dashboard/breakdown", range),
  });
  const arQ = useQuery({
    queryKey: ["dashboard", "aging", "customer", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<AgingResp>("/dashboard/aging", { party_type: "customer" }),
  });
  const apQ = useQuery({
    queryKey: ["dashboard", "aging", "supplier", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<AgingResp>("/dashboard/aging", { party_type: "supplier" }),
  });
  const checklistQ = useQuery({
    queryKey: ["dashboard", "checklist", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<ChecklistResp>("/dashboard/setup-checklist"),
  });

  const allQueries = [kpisQ, seriesQ, breakdownQ, arQ, apQ, checklistQ];
  const isFetchingAny = allQueries.some((q) => q.isFetching);
  function refetchAll() {
    for (const q of allQueries) void q.refetch();
  }

  // Sparkline KPI lấy từ chuỗi 12 tháng (đơn vị triệu để biên độ dễ nhìn).
  const series = seriesQ.data?.items ?? [];
  const revSpark = useMemo(() => series.map((m) => m.revenue / MILLION), [series]);
  const profitSpark = useMemo(() => series.map((m) => m.profit / MILLION), [series]);

  const updated = kpisQ.dataUpdatedAt ? new Date(kpisQ.dataUpdatedAt) : null;
  const updatedStr = updated
    ? `${String(updated.getHours()).padStart(2, "0")}:${String(updated.getMinutes()).padStart(2, "0")}`
    : "";

  const year = new Date(period.to || period.from).getFullYear();

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tổng quan"
        subtitle={company ? `${company.name} · Năm ${year}` : "Chọn công ty để bắt đầu"}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ToggleGroup
              type="single"
              value={period.kind}
              onValueChange={onTab}
              variant="outline"
              size="sm"
              className="rounded-lg border border-border bg-muted/40 p-0.5"
            >
              {PERIOD_TABS.map((p) => (
                <ToggleGroupItem
                  key={p.value}
                  value={p.value}
                  className="h-8 border-0 px-3 text-sm data-[state=on]:bg-background data-[state=on]:text-primary data-[state=on]:shadow-sm"
                >
                  {p.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            {period.kind === "custom" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Input
                  type="date"
                  value={draftFrom}
                  max={draftTo || undefined}
                  onChange={(e) => setDraftFrom(e.target.value)}
                  className="h-8 w-[9.5rem]"
                  aria-label="Từ ngày"
                />
                <span className="text-sm text-muted-foreground">→</span>
                <Input
                  type="date"
                  value={draftTo}
                  min={draftFrom || undefined}
                  onChange={(e) => setDraftTo(e.target.value)}
                  className="h-8 w-[9.5rem]"
                  aria-label="Đến ngày"
                />
                <Button size="sm" className="h-8" onClick={applyCustom} disabled={!draftFrom || !draftTo || draftFrom > draftTo}>
                  Áp dụng
                </Button>
              </div>
            )}

            {currentId && updatedStr && (
              <span className="hidden text-xs text-muted-foreground sm:inline">Số liệu tính đến {updatedStr}</span>
            )}
            <Button
              variant="outline"
              size="icon"
              className="size-8"
              onClick={refetchAll}
              disabled={!currentId}
              aria-label="Tải lại số liệu"
            >
              <RefreshCw className={cn("size-4", isFetchingAny && "animate-spin")} />
            </Button>
          </div>
        }
      />

      {!currentId ? (
        <StateBlock
          state="empty-new"
          emptyTitle="Chưa chọn công ty làm việc"
          emptyDescription="Vui lòng chọn công ty ở thanh trên để xem số liệu tổng quan."
        />
      ) : (
        <div className="space-y-5">
          {/* Hàng KPI */}
          <DashBlock query={kpisQ} skeleton={<KpiSkeleton />}>
            {(k) => (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <DashKpiCard
                  label="Số chứng từ nháp"
                  value={k.draft_count.toLocaleString("vi-VN")}
                  tone={k.draft_count > 0 ? "warning" : "muted"}
                  icon={<FileClock />}
                  foot="Chứng từ chưa hoàn thiện"
                />
                <DashKpiCard
                  label="Tổng phát sinh kỳ"
                  value={formatMoney(k.period_turnover)}
                  unit="₫"
                  tone="primary"
                  icon={<Activity />}
                  spark={revSpark.length >= 2 ? revSpark : undefined}
                  sparkTone="primary"
                  foot="Phát sinh Nợ trong kỳ"
                />
                <DashKpiCard
                  label="Lãi / lỗ tạm tính"
                  value={formatMoney(k.profit_estimate)}
                  unit="₫"
                  tone={k.profit_estimate >= 0 ? "success" : "danger"}
                  valueClassName={k.profit_estimate >= 0 ? "text-success" : "text-danger"}
                  icon={k.profit_estimate >= 0 ? <TrendingUp /> : <TrendingDown />}
                  spark={profitSpark.length >= 2 ? profitSpark : undefined}
                  sparkTone={k.profit_estimate >= 0 ? "success" : "danger"}
                  foot={k.profit_estimate >= 0 ? "Đang có lãi" : "Đang lỗ"}
                />
                <DashKpiCard
                  label="Ngày khóa sổ hiện hành"
                  value={k.closing_date ? formatDateVN(k.closing_date) : "Chưa khóa sổ"}
                  tone="locked"
                  icon={<Lock />}
                  valueClassName={k.closing_date ? undefined : "text-muted-foreground"}
                  foot="Chứng từ ≤ ngày này bị khóa sổ"
                />
              </div>
            )}
          </DashBlock>

          {/* Hàng 2: biểu đồ 12 tháng (trái) + 2 card tuổi nợ AR/AP (phải) */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold">Doanh thu – Chi phí – Lợi nhuận 12 tháng</div>
                  <p className="mt-0.5 text-xs text-muted-foreground">Cột doanh thu &amp; chi phí, đường lợi nhuận theo tháng.</p>
                </div>
              </div>
              <div className="mt-4">
                <DashBlock
                  query={seriesQ}
                  skeleton={<ChartSkeleton />}
                  isEmpty={(d) => d.items.every((m) => m.revenue === 0 && m.expense === 0 && m.profit === 0)}
                  empty={<DashEmpty title="Chưa có phát sinh" description="Chưa đủ dữ liệu để dựng biểu đồ 12 tháng." />}
                >
                  {(d) => <DashChart data={d.items} />}
                </DashBlock>
              </div>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <DashBlock query={arQ} skeleton={<AgingSkeleton />}>
                {(d) => (
                  <DashAgingCard
                    title="Tuổi nợ phải thu (KH)"
                    buckets={d.buckets}
                    icon={<ArrowDownLeft />}
                    tone="primary"
                    hint="Xấp xỉ: xếp theo số ngày kể từ giao dịch gần nhất của đối tượng (core chưa có hạn thanh toán)."
                  />
                )}
              </DashBlock>
              <DashBlock query={apQ} skeleton={<AgingSkeleton />}>
                {(d) => (
                  <DashAgingCard
                    title="Tuổi nợ phải trả (NCC)"
                    buckets={d.buckets}
                    icon={<ArrowUpRight />}
                    tone="warning"
                    hint="Xấp xỉ: xếp theo số ngày kể từ giao dịch gần nhất của đối tượng (core chưa có hạn thanh toán)."
                  />
                )}
              </DashBlock>
            </div>
          </div>

          {/* Hàng 3: 2 biểu đồ tròn cơ cấu doanh thu / chi phí */}
          <DashBlock
            query={breakdownQ}
            skeleton={
              <div className="grid gap-4 lg:grid-cols-2">
                <DonutSkeleton />
                <DonutSkeleton />
              </div>
            }
          >
            {(b) => (
              <div className="grid gap-4 lg:grid-cols-2">
                <DashDonutCard title="Cơ cấu doanh thu" items={b.revenue} icon={<PieChart />} tone="primary" />
                <DashDonutCard title="Cơ cấu chi phí" items={b.expense} icon={<PieChart />} tone="warning" />
              </div>
            )}
          </DashBlock>
        </div>
      )}

      {/* Checklist thiết lập ban đầu (nổi góc phải-dưới) */}
      {currentId && <DashChecklist query={checklistQ} />}
    </div>
  );
}
