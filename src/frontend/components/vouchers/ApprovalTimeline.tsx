import { Check, X, History } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDateVN } from "@/shared/format";
import { Card } from "@/components/ui/card";
import type { VoucherApproval } from "@/shared/vouchers";

/** Nhãn hành động duyệt/từ chối cho từng cấp. */
function actionLabel(a: VoucherApproval): string {
  return a.action === "reject" ? "Từ chối" : `Duyệt cấp ${a.level}`;
}

export type ApprovalTimelineProps = {
  approvals: VoucherApproval[];
  className?: string;
};

/**
 * Dòng thời gian duyệt đa cấp (doc 44 §D.5) — dựng từ GET /vouchers/:id .approvals[].
 * Rỗng → không render gì (nơi gọi khỏi phải bọc điều kiện).
 */
export function ApprovalTimeline({ approvals, className }: ApprovalTimelineProps) {
  if (!approvals.length) return null;

  return (
    <Card className={cn("space-y-3 p-4", className)}>
      <div className="flex items-center gap-2">
        <History className="size-4 text-muted-foreground" />
        <h2 className="text-base font-semibold">Lịch sử duyệt</h2>
      </div>
      <ol className="space-y-0">
        {approvals.map((a, i) => {
          const rejected = a.action === "reject";
          const last = i === approvals.length - 1;
          return (
            <li key={`${a.level}_${a.acted_at}_${i}`} className="flex gap-3">
              {/* Cột mốc + đường nối dọc */}
              <div className="flex flex-col items-center">
                <span
                  className={cn(
                    "inline-flex size-6 shrink-0 items-center justify-center rounded-full",
                    rejected ? "bg-danger/12 text-danger" : "bg-success/12 text-success",
                  )}
                >
                  {rejected ? <X className="size-3.5" /> : <Check className="size-3.5" />}
                </span>
                {!last && <span className="w-px flex-1 bg-border" aria-hidden />}
              </div>
              <div className={cn("min-w-0", last ? "pb-0" : "pb-4")}>
                <div className="text-sm font-medium">
                  {actionLabel(a)}
                  <span className="ml-1 font-normal text-muted-foreground">· {a.approver_role || "—"}</span>
                </div>
                <div className="text-xs text-muted-foreground">{formatDateVN(a.acted_at)}</div>
                {a.note && <div className="mt-0.5 text-xs text-foreground/80">“{a.note}”</div>}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
