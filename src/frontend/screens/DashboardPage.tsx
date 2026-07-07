import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  BarChart3,
} from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore, currentCompany } from "@/stores/company";
import { formatMoney } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { StatCard } from "@/components/kit/StatCard";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/* ============================================================================
 * Dashboard "Tổng quan" — số THẬT từ API, phong cách MISA (doc 44 §B.1).
 *   GET /api/dashboard/summary?period=  (header X-Company-Id tự gắn ở apiClient)
 *   → { cash_total, ar_total, ap_total, revenue, expense, profit,
 *       monthly:[{month,revenue,expense,profit}] }  — tiền INTEGER đồng.
 *
 * Biểu đồ & sparkline vẽ bằng SVG nội bộ (dùng token màu hsl(var(--x)) nên
 * dark-mode tự khớp) — không phụ thuộc thư viện chart ngoài.
 * ========================================================================== */

type Monthly = { month: string; revenue: number; expense: number; profit: number };
type Summary = {
  cash_total: number;
  ar_total: number;
  ap_total: number;
  revenue: number;
  expense: number;
  profit: number;
  monthly?: Monthly[];
};

const PERIODS = [
  { value: "month", label: "Tháng này" },
  { value: "quarter", label: "Quý này" },
  { value: "year", label: "Năm nay" },
] as const;

const MILLION = 1_000_000;

/** "2026-01" | "01/2026" | "1" → "T1". Fallback: 3 ký tự cuối. */
function monthLabel(m: string): string {
  const s = String(m ?? "");
  const mm = s.includes("-") ? s.split("-")[1] : s.includes("/") ? s.split("/")[0] : s;
  const n = parseInt(mm, 10);
  return Number.isFinite(n) && n >= 1 && n <= 12 ? `T${n}` : s.slice(-3);
}

/** Số triệu → chuỗi VN gọn cho trục Y. */
function fmtTrieu(v: number): string {
  return Math.round(v).toLocaleString("vi-VN");
}

/* -------------------------------------------------------------------------- */
/* Sparkline mini (line + area) — vẽ trong ô KPI khi có chuỗi số liệu.         */
/* -------------------------------------------------------------------------- */
function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (!values || values.length < 2) return null;
  const W = 100;
  const H = 28;
  const p = 2;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const step = (W - 2 * p) / (values.length - 1);
  const pts = values.map((v, i) => {
    const x = p + i * step;
    const y = p + (H - 2 * p) * (1 - (v - min) / range);
    return [x, y] as const;
  });
  const line = pts.map((pt, i) => `${i ? "L" : "M"}${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${H} L${pts[0][0].toFixed(1)} ${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn("h-8 w-full", className)} preserveAspectRatio="none" aria-hidden>
      <path d={area} fill="currentColor" opacity={0.12} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Biểu đồ Doanh thu – Chi phí – Lợi nhuận 12 tháng (bar + bar + line, triệu). */
/* -------------------------------------------------------------------------- */
function RevenueExpenseChart({ data }: { data: Monthly[] }) {
  const geom = useMemo(() => {
    const W = 760;
    const H = 300;
    const padL = 48;
    const padR = 14;
    const padT = 14;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const rev = data.map((d) => d.revenue / MILLION);
    const exp = data.map((d) => d.expense / MILLION);
    const prof = data.map((d) => d.profit / MILLION);

    const vmax = Math.max(1, ...rev, ...exp, ...prof);
    const vmin = Math.min(0, ...prof);
    const range = vmax - vmin || 1;

    const y = (v: number) => padT + plotH * (1 - (v - vmin) / range);
    const y0 = y(0);

    const n = data.length;
    const slot = plotW / n;
    const bw = Math.max(3, slot * 0.28);

    const ticksCount = 4;
    const ticks = Array.from({ length: ticksCount + 1 }, (_, i) => vmin + (range * i) / ticksCount);

    const bars = data.map((_, i) => {
      const center = padL + i * slot + slot / 2;
      const rX = center - bw - 1;
      const eX = center + 1;
      const rY = y(rev[i]);
      const eY = y(exp[i]);
      return {
        i,
        center,
        rX,
        eX,
        rY,
        rH: Math.max(0, y0 - rY),
        eY,
        eH: Math.max(0, y0 - eY),
        label: monthLabel(data[i].month),
      };
    });

    const linePts = data.map((_, i) => {
      const center = padL + i * slot + slot / 2;
      return [center, y(prof[i])] as const;
    });
    const linePath = linePts.map((pt, i) => `${i ? "L" : "M"}${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`).join(" ");

    return { W, H, padL, padR, padT, plotW, y0, vmin, ticks, y, bars, linePts, linePath, bw };
  }, [data]);

  if (data.length === 0) {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center text-center text-sm text-muted-foreground">
        <BarChart3 className="mb-2 size-8 opacity-50" />
        Chưa có phát sinh để dựng biểu đồ 12 tháng.
      </div>
    );
  }

  const { W, H, padL, padR, y0, vmin, ticks, y, bars, linePts, linePath } = geom;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Biểu đồ doanh thu, chi phí và lợi nhuận 12 tháng">
        {/* Lưới ngang + nhãn trục Y (triệu) */}
        {ticks.map((t, i) => {
          const yy = y(t);
          return (
            <g key={i}>
              <line x1={padL} y1={yy} x2={W - padR} y2={yy} stroke="hsl(var(--border))" strokeWidth={1} strokeDasharray={t === 0 ? undefined : "3 4"} opacity={t === 0 ? 0.9 : 0.55} />
              <text x={padL - 6} y={yy + 3.5} textAnchor="end" fontSize={11} fill="hsl(var(--muted-foreground))">
                {fmtTrieu(t)}
              </text>
            </g>
          );
        })}

        {/* Baseline 0 khi có giá trị âm */}
        {vmin < 0 && <line x1={padL} y1={y0} x2={W - padR} y2={y0} stroke="hsl(var(--border))" strokeWidth={1.4} />}

        {/* Cột doanh thu (primary) + chi phí (warning) */}
        {bars.map((b) => (
          <g key={b.i}>
            <rect x={b.rX} y={b.rY} width={geom.bw} height={b.rH} rx={2} fill="hsl(var(--primary))" />
            <rect x={b.eX} y={b.eY} width={geom.bw} height={b.eH} rx={2} fill="hsl(var(--warning))" />
            <text x={b.center} y={H - 12} textAnchor="middle" fontSize={11} fill="hsl(var(--muted-foreground))">
              {b.label}
            </text>
          </g>
        ))}

        {/* Đường lợi nhuận (success) */}
        <path d={linePath} fill="none" stroke="hsl(var(--success))" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
        {linePts.map((pt, i) => (
          <circle key={i} cx={pt[0]} cy={pt[1]} r={2.75} fill="hsl(var(--card))" stroke="hsl(var(--success))" strokeWidth={1.75} />
        ))}
      </svg>

      {/* Chú giải */}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
        <LegendDot className="bg-primary" label="Doanh thu" />
        <LegendDot className="bg-warning" label="Chi phí" />
        <LegendDot className="bg-success" label="Lợi nhuận" line />
        <span className="ml-auto">Đơn vị: triệu ₫</span>
      </div>
    </div>
  );
}

function LegendDot({ className, label, line }: { className: string; label: string; line?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn(line ? "h-0.5 w-4 rounded-full" : "size-2.5 rounded-sm", className)} aria-hidden />
      {label}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* KPI card MISA-style: nhãn + chip icon + số lớn + sparkline/ghi chú.          */
/* -------------------------------------------------------------------------- */
const TONE_CHIP: Record<string, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/12 text-success",
  warning: "bg-warning/15 text-warning",
  danger: "bg-danger/12 text-danger",
};

function KpiCard({
  label,
  value,
  tone,
  icon,
  valueClassName,
  spark,
  sparkClassName,
  foot,
}: {
  label: string;
  value: number;
  tone: keyof typeof TONE_CHIP;
  icon: ReactNode;
  valueClassName?: string;
  spark?: number[];
  sparkClassName?: string;
  foot?: ReactNode;
}) {
  return (
    <Card className="flex flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg [&_svg]:size-5", TONE_CHIP[tone])} aria-hidden>
          {icon}
        </span>
      </div>
      <div className={cn("mt-2 text-2xl font-semibold tracking-tight tabular-nums", valueClassName)}>
        {formatMoney(value)} <span className="text-base font-normal text-muted-foreground">₫</span>
      </div>
      {spark && spark.length >= 2 ? (
        <div className={cn("mt-3", sparkClassName)}>
          <Sparkline values={spark} />
        </div>
      ) : (
        foot && <div className="mt-1 text-xs text-muted-foreground">{foot}</div>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Card công nợ (AR / AP) — số + trạng thái + meter tỉ trọng.                   */
/* -------------------------------------------------------------------------- */
function DebtCard({
  title,
  total,
  other,
  tone,
  icon,
  emptyText,
}: {
  title: string;
  total: number;
  other: number;
  tone: keyof typeof TONE_CHIP;
  icon: ReactNode;
  emptyText: string;
}) {
  const sum = total + other;
  const pct = sum > 0 ? Math.round((total / sum) * 100) : 0;
  const barColor = tone === "primary" ? "bg-primary" : "bg-warning";
  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">{title}</span>
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg [&_svg]:size-5", TONE_CHIP[tone])} aria-hidden>
          {icon}
        </span>
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">
        {formatMoney(total)} <span className="text-base font-normal text-muted-foreground">₫</span>
      </div>
      {total === 0 ? (
        <div className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-full bg-success/12 px-2.5 py-1 text-xs font-medium text-success">
          Không có công nợ tồn đọng
        </div>
      ) : (
        <>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", barColor)} style={{ width: `${Math.max(4, pct)}%` }} />
          </div>
          <div className="mt-1.5 text-xs text-muted-foreground">
            Chiếm {pct}% tổng công nợ hiện tại
          </div>
        </>
      )}
      <p className="sr-only">{emptyText}</p>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Skeleton toàn màn (loading).                                                */
/* -------------------------------------------------------------------------- */
function DashboardSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <StatCard key={i} loading label="" value="" />
        ))}
      </div>
      <Card className="p-5">
        <Skeleton className="h-5 w-56" />
        <Skeleton className="mt-4 h-[240px] w-full" />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <Card key={i} className="p-5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="mt-3 h-7 w-32" />
            <Skeleton className="mt-3 h-2 w-full" />
          </Card>
        ))}
      </div>
    </div>
  );
}

/* ========================================================================== */
export default function DashboardPage() {
  const company = useCompanyStore(currentCompany);
  const currentId = useCompanyStore((s) => s.currentId);
  const [period, setPeriod] = useState<string>("month");

  const q = useQuery({
    queryKey: ["dashboard", "summary", currentId, period],
    enabled: !!currentId,
    queryFn: () => api.get<Summary>("/dashboard/summary", { period }),
  });

  const data = q.data;
  const monthly = useMemo<Monthly[]>(() => data?.monthly ?? [], [data]);
  const profitSpark = useMemo(() => monthly.map((m) => m.profit / MILLION), [monthly]);

  const state: ViewState = !currentId
    ? "empty-new"
    : q.isLoading
      ? "loading"
      : q.isError
        ? "error"
        : "success";

  const updated = q.dataUpdatedAt ? new Date(q.dataUpdatedAt) : null;
  const updatedStr = updated
    ? `${String(updated.getHours()).padStart(2, "0")}:${String(updated.getMinutes()).padStart(2, "0")}`
    : "";

  const profit = data?.profit ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tổng quan"
        subtitle={
          company
            ? `${company.name} · ${company.accounting_regime} · ${company.base_currency}`
            : "Chọn công ty để bắt đầu"
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="single"
              value={period}
              onValueChange={(v) => v && setPeriod(v)}
              variant="outline"
              size="sm"
              className="rounded-lg border border-border bg-muted/40 p-0.5"
            >
              {PERIODS.map((p) => (
                <ToggleGroupItem
                  key={p.value}
                  value={p.value}
                  className="h-8 border-0 px-3 text-sm data-[state=on]:bg-background data-[state=on]:text-primary data-[state=on]:shadow-sm"
                >
                  {p.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {state === "success" && updatedStr && (
              <span className="hidden text-xs text-muted-foreground sm:inline">Số liệu tính đến {updatedStr}</span>
            )}
            <Button
              variant="outline"
              size="icon"
              onClick={() => void q.refetch()}
              disabled={!currentId}
              aria-label="Tải lại số liệu"
            >
              <RefreshCw className={cn("size-4", q.isFetching && "animate-spin")} />
            </Button>
          </div>
        }
      />

      <StateBlock
        state={state}
        loadingNode={<DashboardSkeleton />}
        errorMessage={q.error instanceof Error ? q.error.message : undefined}
        onRetry={() => void q.refetch()}
        emptyTitle="Chưa chọn công ty làm việc"
        emptyDescription="Vui lòng chọn công ty ở thanh trên để xem số liệu tổng quan."
      >
        {data && (
          <div className="space-y-5">
            {/* Hàng 4 KPI */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard
                label="Tổng tiền mặt + gửi"
                value={data.cash_total}
                tone="primary"
                icon={<Wallet />}
                foot="Tiền mặt & tiền gửi ngân hàng"
              />
              <KpiCard
                label="Phải thu khách hàng"
                value={data.ar_total}
                tone="success"
                icon={<ArrowDownLeft />}
                foot="Khách hàng còn nợ"
              />
              <KpiCard
                label="Phải trả nhà cung cấp"
                value={data.ap_total}
                tone="warning"
                icon={<ArrowUpRight />}
                foot="Còn phải trả NCC"
              />
              <KpiCard
                label="Lãi / lỗ trong kỳ"
                value={profit}
                tone={profit >= 0 ? "success" : "danger"}
                icon={profit >= 0 ? <TrendingUp /> : <TrendingDown />}
                valueClassName={profit >= 0 ? "text-success" : "text-danger"}
                spark={profitSpark.length >= 2 ? profitSpark : undefined}
                sparkClassName={profit >= 0 ? "text-success" : "text-danger"}
                foot={profit >= 0 ? "Đang có lãi" : "Đang lỗ"}
              />
            </div>

            {/* Biểu đồ doanh thu – chi phí – lợi nhuận 12 tháng */}
            <Card className="p-5">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold">Doanh thu – Chi phí – Lợi nhuận 12 tháng</div>
                  <p className="mt-0.5 text-xs text-muted-foreground">Cột doanh thu &amp; chi phí, đường lợi nhuận theo tháng.</p>
                </div>
                <div className="hidden items-center gap-4 text-sm sm:flex">
                  <span className="text-muted-foreground">Doanh thu kỳ</span>
                  <span className="font-semibold tabular-nums text-primary">{formatMoney(data.revenue)} ₫</span>
                </div>
              </div>
              <div className="mt-4">
                <RevenueExpenseChart data={monthly} />
              </div>
            </Card>

            {/* 2 card công nợ */}
            <div className="grid gap-4 lg:grid-cols-2">
              <DebtCard
                title="Nợ phải thu khách hàng"
                total={data.ar_total}
                other={data.ap_total}
                tone="primary"
                icon={<ArrowDownLeft />}
                emptyText="Không có công nợ phải thu tồn đọng"
              />
              <DebtCard
                title="Nợ phải trả nhà cung cấp"
                total={data.ap_total}
                other={data.ar_total}
                tone="warning"
                icon={<ArrowUpRight />}
                emptyText="Không có công nợ phải trả tồn đọng"
              />
            </div>
          </div>
        )}
      </StateBlock>
    </div>
  );
}
