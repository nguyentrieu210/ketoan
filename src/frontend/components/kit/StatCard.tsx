import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export type StatCardProps = {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  onClick?: () => void;
  loading?: boolean;
  tone?: "default" | "primary" | "success" | "warning" | "danger" | "locked";
  className?: string;
};

const TONE_ICON: Record<NonNullable<StatCardProps["tone"]>, string> = {
  default: "bg-muted text-muted-foreground",
  primary: "bg-primary/12 text-primary",
  success: "bg-success/12 text-success",
  warning: "bg-warning/15 text-warning",
  danger: "bg-danger/12 text-danger",
  locked: "bg-locked/15 text-locked",
};

export function StatCard({ label, value, hint, icon, onClick, loading, tone = "default", className }: StatCardProps) {
  if (loading) {
    return (
      <Card className="p-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-9 rounded-lg" />
        </div>
        <Skeleton className="mt-3 h-7 w-28" />
        <Skeleton className="mt-2 h-3 w-20" />
      </Card>
    );
  }

  const clickable = !!onClick;
  const Comp = clickable ? "button" : "div";

  return (
    <Card className={cn("p-0", className)}>
      <Comp
        type={clickable ? "button" : undefined}
        onClick={onClick}
        className={cn(
          "flex w-full flex-col p-4 text-left",
          clickable && "cursor-pointer rounded-lg transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="text-sm font-medium text-muted-foreground">{label}</span>
          {icon && (
            <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg [&_svg]:size-5", TONE_ICON[tone])} aria-hidden>
              {icon}
            </span>
          )}
        </div>
        <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      </Comp>
    </Card>
  );
}
