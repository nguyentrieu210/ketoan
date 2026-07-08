import { useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/shared/format";
import { MILLION, fmtTrieu, monthLabel, type SeriesPoint } from "./shared";

/* ============================================================================
 * DashChart — biểu đồ Doanh thu / Chi phí (cột) + Lợi nhuận (đường) 12 tháng.
 * Vẽ SVG nội bộ (token màu hsl(var(--x)) → dark-mode tự khớp), có tooltip hover.
 * Đơn vị trục Y: triệu ₫.
 * ========================================================================== */
function LegendDot({ className, label, line }: { className: string; label: string; line?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn(line ? "h-0.5 w-4 rounded-full" : "size-2.5 rounded-sm", className)} aria-hidden />
      {label}
    </span>
  );
}

export function DashChart({ data }: { data: SeriesPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);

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
      const rY = y(rev[i]);
      const eY = y(exp[i]);
      return {
        i,
        center,
        slotX: padL + i * slot,
        slot,
        rX: center - bw - 1,
        eX: center + 1,
        rY,
        rH: Math.max(0, y0 - rY),
        eY,
        eH: Math.max(0, y0 - eY),
        label: monthLabel(data[i].month),
      };
    });

    const linePts = data.map((_, i) => [padL + i * slot + slot / 2, y(prof[i])] as const);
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
  const active = hover != null ? data[hover] : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label="Biểu đồ doanh thu, chi phí và lợi nhuận 12 tháng"
      >
        {/* Lưới ngang + nhãn trục Y (triệu) */}
        {ticks.map((t, i) => {
          const yy = y(t);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={yy}
                x2={W - padR}
                y2={yy}
                stroke="hsl(var(--border))"
                strokeWidth={1}
                strokeDasharray={t === 0 ? undefined : "3 4"}
                opacity={t === 0 ? 0.9 : 0.55}
              />
              <text x={padL - 6} y={yy + 3.5} textAnchor="end" fontSize={11} fill="hsl(var(--muted-foreground))">
                {fmtTrieu(t)}
              </text>
            </g>
          );
        })}

        {vmin < 0 && <line x1={padL} y1={y0} x2={W - padR} y2={y0} stroke="hsl(var(--border))" strokeWidth={1.4} />}

        {/* Cột doanh thu (primary) + chi phí (warning) + vùng hover trong suốt */}
        {bars.map((b) => (
          <g key={b.i}>
            {hover === b.i && (
              <rect x={b.slotX} y={geom.padT} width={b.slot} height={H - geom.padT - 30} fill="hsl(var(--primary))" opacity={0.06} />
            )}
            <rect x={b.rX} y={b.rY} width={geom.bw} height={b.rH} rx={2} fill="hsl(var(--primary))" />
            <rect x={b.eX} y={b.eY} width={geom.bw} height={b.eH} rx={2} fill="hsl(var(--warning))" />
            <text x={b.center} y={H - 12} textAnchor="middle" fontSize={11} fill="hsl(var(--muted-foreground))">
              {b.label}
            </text>
            {/* Vùng bắt hover cả cột (trong suốt) */}
            <rect
              x={b.slotX}
              y={geom.padT}
              width={b.slot}
              height={H - geom.padT - 30}
              fill="transparent"
              onMouseEnter={() => setHover(b.i)}
              onMouseLeave={() => setHover((h) => (h === b.i ? null : h))}
            />
          </g>
        ))}

        {/* Đường lợi nhuận (success) */}
        <path d={linePath} fill="none" stroke="hsl(var(--success))" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
        {linePts.map((pt, i) => (
          <circle
            key={i}
            cx={pt[0]}
            cy={pt[1]}
            r={hover === i ? 4 : 2.75}
            fill="hsl(var(--card))"
            stroke="hsl(var(--success))"
            strokeWidth={1.75}
          />
        ))}
      </svg>

      {/* Tooltip hover */}
      {active && (
        <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-md">
          <div className="mb-1 font-semibold">{active.month}</div>
          <div className="flex items-center justify-between gap-4 tabular-nums">
            <span className="text-muted-foreground">Doanh thu</span>
            <span className="font-medium text-primary">{formatMoney(active.revenue)} ₫</span>
          </div>
          <div className="flex items-center justify-between gap-4 tabular-nums">
            <span className="text-muted-foreground">Chi phí</span>
            <span className="font-medium text-warning">{formatMoney(active.expense)} ₫</span>
          </div>
          <div className="flex items-center justify-between gap-4 tabular-nums">
            <span className="text-muted-foreground">Lợi nhuận</span>
            <span className={cn("font-medium", active.profit >= 0 ? "text-success" : "text-danger")}>
              {formatMoney(active.profit)} ₫
            </span>
          </div>
        </div>
      )}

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
