import type { ReactNode } from "react";
import { AlertTriangle, FilterX, Inbox, Lock, PackageOpen, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * 6 trạng thái chuẩn cho MỌI màn (doc 44 §0):
 * loading | empty-new | empty-filtered | error | permission-denied | success.
 */
export type ViewState = "loading" | "empty-new" | "empty-filtered" | "error" | "permission-denied" | "success";

export type StateBlockProps = {
  state: ViewState;
  children?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  onCreate?: () => void;
  createLabel?: string;
  createIcon?: ReactNode;
  onClearFilter?: () => void;
  errorMessage?: string;
  onRetry?: () => void;
  loadingVariant?: "list" | "cards" | "table";
  loadingNode?: ReactNode;
  className?: string;
};

function Shell({ icon, title, description, action, tone = "muted" }: { icon: ReactNode; title: string; description?: string; action?: ReactNode; tone?: "muted" | "danger" }) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center px-6 py-12 text-center">
      <div className={cn("mb-4 grid h-14 w-14 place-items-center rounded-2xl [&_svg]:size-7", tone === "danger" ? "bg-danger/10 text-danger" : "bg-muted text-muted-foreground")} aria-hidden>
        {icon}
      </div>
      <p className="text-base font-semibold">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}

function LoadingSkeleton({ variant = "list" }: { variant?: "list" | "cards" | "table" }) {
  if (variant === "cards") {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-lg border border-border p-4">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="mt-3 h-3 w-full" />
            <Skeleton className="mt-2 h-3 w-4/5" />
          </div>
        ))}
      </div>
    );
  }
  if (variant === "table") {
    return (
      <div className="overflow-hidden rounded-lg border border-border">
        <div className="border-b border-border bg-muted/40 p-3">
          <Skeleton className="h-4 w-40" />
        </div>
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-border p-3 last:border-0">
            <Skeleton className="h-4 w-4" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-lg border border-border p-3">
          <Skeleton className="h-10 w-10 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function StateBlock(props: StateBlockProps) {
  const { state, children, className } = props;
  if (state === "success") return <>{children}</>;

  const inner = (() => {
    switch (state) {
      case "loading":
        return props.loadingNode ?? <LoadingSkeleton variant={props.loadingVariant} />;
      case "empty-new":
        return (
          <Shell
            icon={props.createIcon ?? <PackageOpen />}
            title={props.emptyTitle ?? "Chưa có dữ liệu"}
            description={props.emptyDescription ?? "Bắt đầu bằng cách tạo bản ghi đầu tiên."}
            action={props.onCreate && (
              <Button onClick={props.onCreate}>
                {props.createIcon ?? <Inbox />} {props.createLabel ?? "Thêm mới"}
              </Button>
            )}
          />
        );
      case "empty-filtered":
        return (
          <Shell
            icon={<FilterX />}
            title="Không có kết quả phù hợp"
            description="Không tìm thấy dữ liệu khớp bộ lọc hiện tại."
            action={props.onClearFilter && (
              <Button variant="outline" onClick={props.onClearFilter}>
                <FilterX /> Xóa bộ lọc
              </Button>
            )}
          />
        );
      case "error":
        return (
          <Shell
            tone="danger"
            icon={<AlertTriangle />}
            title="Không tải được dữ liệu"
            description={props.errorMessage ?? "Đã xảy ra lỗi khi tải. Vui lòng thử lại."}
            action={props.onRetry && (
              <Button variant="outline" onClick={props.onRetry}>
                <RefreshCw /> Tải lại
              </Button>
            )}
          />
        );
      case "permission-denied":
        return (
          <Shell
            icon={<Lock />}
            title="Bạn không có quyền xem nội dung này"
            description="Liên hệ quản trị viên nếu bạn cho rằng đây là nhầm lẫn."
          />
        );
      default:
        return null;
    }
  })();

  return <div className={cn(className)}>{inner}</div>;
}
