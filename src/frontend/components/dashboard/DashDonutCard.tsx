import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { formatMoney } from "@/shared/format";
import { SLICE_COLORS, type BreakdownItem } from "./shared";

/* ============================================================================
 * DashDonutCard — cơ cấu doanh thu / chi phí (biểu đồ tròn khoét lỗ). Vẽ vành
 * bằng stroke-dasharray (bền với trường hợp 1 phần = 100%). Tổng ở giữa +
 * chú giải từng khoản mục (số tiền + %). Màu lấy từ SLICE_COLORS (token CSS).
 * ========================================================================== */
export function DashDonutCard({
  title,
  items,
  icon,
  tone,
}: {
  title: string;
  items: BreakdownItem[];
  icon: ReactNode;
  tone: "primary" | "warning";
}) {
  const total = items.reduce((s, it) => s + it.amount, 0);
  const chip = tone === "primary" ? "bg-primary/12 text-primary" : "bg-warning/15 text-warning";

  if (!items.length || total <= 0) {
    return (
      <Card className="flex flex-col p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-muted-foreground">{title}</span>
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg [&_svg]:size-5", chip)} aria-hidden>
            {icon}
          </span>
        </div>
        <div className="flex min-h-[132px] flex-1 items-center justify-center text-center text-sm text-muted-foreground">
          Chưa có số liệu trong kỳ này.
        </div>
      </Card>
    );
  }

  const SIZE = 132;
  const R = 52;
  const TH = 20;
  const C = 2 * Math.PI * R;
  const cx = SIZE / 2;

  let acc = 0;
  const arcs = items.map((it, i) => {
    const frac = total > 0 ? it.amount / total : 0;
    const len = frac * C;
    const offset = -acc * C;
    acc += frac;
    return { key: i, color: SLICE_COLORS[i % SLICE_COLORS.length], len, offset };
  });

  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">{title}</span>
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg [&_svg]:size-5", chip)} aria-hidden>
          {icon}
        </span>
      </div>

      <div className="mt-3 flex flex-col items-center gap-5 sm:flex-row sm:items-center">
        {/* Vành tròn */}
        <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
          <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="size-full -rotate-90" role="img" aria-label={title}>
            <circle cx={cx} cy={cx} r={R} fill="none" stroke="hsl(var(--muted))" strokeWidth={TH} />
            {arcs.map((a) => (
              <circle
                key={a.key}
                cx={cx}
                cy={cx}
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth={TH}
                strokeDasharray={`${Math.max(0, a.len)} ${C - Math.max(0, a.len)}`}
                strokeDashoffset={a.offset}
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[11px] text-muted-foreground">Tổng</span>
            <span className="max-w-[110px] truncate text-sm font-semibold tabular-nums">{formatMoney(total)}</span>
          </div>
        </div>

        {/* Chú giải khoản mục */}
        <ul className="min-w-0 flex-1 space-y-1.5 self-stretch">
          {items.map((it, i) => {
            const pct = total > 0 ? Math.round((it.amount / total) * 100) : 0;
            return (
              <li key={`${it.account_number ?? "other"}-${i}`} className="flex items-center gap-2 text-xs">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ background: SLICE_COLORS[i % SLICE_COLORS.length] }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  {it.account_number && <span className="font-medium text-muted-foreground">{it.account_number} </span>}
                  {it.account_name}
                </span>
                <span className="shrink-0 tabular-nums font-medium">{formatMoney(it.amount)}</span>
                <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">{pct}%</span>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
