import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

/* ============================================================================
 * DashKpiCard — thẻ KPI kiểu MISA: nhãn + chip icon + số lớn + sparkline/ghi chú.
 * Sparkline (area mini) vẽ SVG dùng currentColor → nhận màu theo sparkTone.
 * ========================================================================== */

const TONE_CHIP: Record<string, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/12 text-success",
  warning: "bg-warning/15 text-warning",
  danger: "bg-danger/12 text-danger",
  locked: "bg-locked/15 text-locked",
  muted: "bg-muted text-muted-foreground",
};

const SPARK_TONE: Record<string, string> = {
  primary: "text-primary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  locked: "text-locked",
  muted: "text-muted-foreground",
};

type Tone = keyof typeof TONE_CHIP;

/** Sparkline area mini — cần ≥2 điểm; dùng currentColor. */
export function DashSparkline({ values, className }: { values: number[]; className?: string }) {
  if (!values || values.length < 2) return null;
  const W = 100;
  const H = 28;
  const p = 2;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const step = (W - 2 * p) / (values.length - 1);
  const pts = values.map((v, i) => [p + i * step, p + (H - 2 * p) * (1 - (v - min) / range)] as const);
  const line = pts.map((pt, i) => `${i ? "L" : "M"}${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${H} L${pts[0][0].toFixed(1)} ${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn("h-7 w-full", className)} preserveAspectRatio="none" aria-hidden>
      <path d={area} fill="currentColor" opacity={0.12} />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function DashKpiCard({
  label,
  value,
  unit,
  tone = "muted",
  icon,
  valueClassName,
  spark,
  sparkTone,
  foot,
}: {
  label: string;
  value: ReactNode;
  /** Đơn vị nhỏ sau số (vd "₫"). */
  unit?: ReactNode;
  tone?: Tone;
  icon: ReactNode;
  valueClassName?: string;
  spark?: number[];
  sparkTone?: Tone;
  foot?: ReactNode;
}) {
  const hasSpark = !!spark && spark.length >= 2;
  return (
    <Card className="flex flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg [&_svg]:size-5", TONE_CHIP[tone])} aria-hidden>
          {icon}
        </span>
      </div>
      <div className={cn("mt-2 truncate text-2xl font-semibold tracking-tight tabular-nums", valueClassName)}>
        {value}
        {unit && <span className="ml-1 text-base font-normal text-muted-foreground">{unit}</span>}
      </div>
      {hasSpark ? (
        <div className={cn("mt-3", SPARK_TONE[sparkTone ?? tone])}>
          <DashSparkline values={spark} />
        </div>
      ) : (
        foot && <div className="mt-1 text-xs text-muted-foreground">{foot}</div>
      )}
    </Card>
  );
}
