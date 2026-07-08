import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { formatMoney } from "@/shared/format";
import { AGING_COLORS, type AgingBucket } from "./shared";

/* ============================================================================
 * DashAgingCard — tuổi nợ công nợ (AR 131 / AP 331): tổng + thanh phân đoạn theo
 * 4 bucket tuổi nợ + chú giải từng bucket (số tiền + %). Mới → xanh, cũ → đỏ.
 * ========================================================================== */
export function DashAgingCard({
  title,
  buckets,
  icon,
  tone,
  hint,
}: {
  title: string;
  buckets: AgingBucket[];
  icon: ReactNode;
  tone: "primary" | "warning";
  hint?: string;
}) {
  const total = buckets.reduce((s, b) => s + b.amount, 0);
  const chip = tone === "primary" ? "bg-primary/12 text-primary" : "bg-warning/15 text-warning";

  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">{title}</span>
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg [&_svg]:size-5", chip)} aria-hidden>
          {icon}
        </span>
      </div>

      <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">
        {formatMoney(total)} <span className="text-base font-normal text-muted-foreground">₫</span>
      </div>

      {total <= 0 ? (
        <div className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-success/12 px-2.5 py-1 text-xs font-medium text-success">
          Không có công nợ tồn đọng theo tuổi nợ
        </div>
      ) : (
        <>
          {/* Thanh phân đoạn theo bucket tuổi nợ */}
          <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
            {buckets.map((b, i) =>
              b.amount > 0 ? (
                <div
                  key={b.label}
                  style={{ width: `${(b.amount / total) * 100}%`, background: AGING_COLORS[i] }}
                  title={`${b.label}: ${formatMoney(b.amount)} ₫`}
                />
              ) : null,
            )}
          </div>

          {/* Chú giải bucket */}
          <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
            {buckets.map((b, i) => {
              const pct = total > 0 ? Math.round((b.amount / total) * 100) : 0;
              return (
                <li key={b.label} className="flex items-center gap-2 text-xs">
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ background: AGING_COLORS[i] }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{b.label}</span>
                  <span className="shrink-0 tabular-nums font-medium">{formatMoney(b.amount)}</span>
                  <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">{pct}%</span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {hint && <p className="mt-3 text-[11px] leading-snug text-muted-foreground">{hint}</p>}
    </Card>
  );
}
