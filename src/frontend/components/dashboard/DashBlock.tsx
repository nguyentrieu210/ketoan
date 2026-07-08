import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/* ============================================================================
 * DashBlock — bọc 6 trạng thái cho từng section Dashboard (doc 44 §0):
 * loading (skeleton) · error (+ Thử lại) · empty · success. Mỗi block tự quản
 * trạng thái theo query riêng nên đổi kỳ / lỗi 1 block không ảnh hưởng block khác.
 * ========================================================================== */
export function DashBlock<T>({
  query,
  skeleton,
  isEmpty,
  empty,
  children,
}: {
  query: UseQueryResult<T>;
  skeleton: ReactNode;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <>{skeleton}</>;
  if (query.isError) {
    return (
      <DashError
        message={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const data = query.data as T; // sau pending + error → chắc chắn có data (v5 success)
  if (isEmpty?.(data)) return <>{empty ?? <DashEmpty />}</>;
  return <>{children(data)}</>;
}

/** Ô lỗi gọn trong 1 block (căn giữa + nút Thử lại). */
export function DashError({ message, onRetry, className }: { message?: string; onRetry: () => void; className?: string }) {
  return (
    <div className={cn("flex min-h-[160px] flex-col items-center justify-center gap-3 px-4 py-8 text-center", className)}>
      <div className="grid size-12 place-items-center rounded-2xl bg-danger/10 text-danger [&_svg]:size-6" aria-hidden>
        <AlertTriangle />
      </div>
      <p className="text-sm text-muted-foreground">{message ?? "Không tải được số liệu. Vui lòng thử lại."}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw className="size-4" /> Tải lại
      </Button>
    </div>
  );
}

/** Ô rỗng gọn trong 1 block. */
export function DashEmpty({ title = "Chưa có số liệu", description, className }: { title?: string; description?: string; className?: string }) {
  return (
    <div className={cn("flex min-h-[160px] flex-col items-center justify-center gap-2 px-4 py-8 text-center", className)}>
      <div className="grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-6" aria-hidden>
        <Inbox />
      </div>
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="max-w-xs text-xs text-muted-foreground">{description}</p>}
    </div>
  );
}
