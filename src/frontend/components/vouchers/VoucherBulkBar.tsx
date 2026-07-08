/**
 * Dải hành động hàng loạt nổi (doc 44 §D.2.3): fixed bottom-center khi chọn ≥1.
 * "{n} đã chọn | Ghi sổ | Huỷ | In | Xoá | ✕". Enable theo trạng thái hợp lệ:
 * Ghi sổ chỉ draft/approved · Huỷ chỉ posted · Xoá chỉ draft (chưa có API → khoá).
 */
import { BookCheck, Ban, Printer, Trash2, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export function VoucherBulkBar({
  count, busy,
  canPost, canCancel,
  postableCount, cancellableCount, deletableCount,
  onPost, onCancel, onPrint, onClear,
}: {
  count: number;
  busy: boolean;
  /** Quyền thao tác (RBAC). */
  canPost: boolean;
  canCancel: boolean;
  /** Số dòng đủ điều kiện cho từng thao tác trong tập đang chọn. */
  postableCount: number;
  cancellableCount: number;
  deletableCount: number;
  onPost: () => void;
  onCancel: () => void;
  onPrint: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;

  return (
    <div className="fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 lg:bottom-6">
      <div className="flex flex-wrap items-center gap-1 rounded-full border border-border bg-surface/95 px-2 py-1.5 shadow-lg backdrop-blur">
        <span className="px-2 text-sm font-medium tabular-nums">{count} đã chọn</span>
        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />

        <Button
          variant="ghost"
          size="sm"
          className="rounded-full"
          disabled={busy || !canPost || postableCount === 0}
          title={canPost ? `Ghi sổ ${postableCount} chứng từ (nháp/đã duyệt)` : "Không có quyền ghi sổ"}
          onClick={onPost}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <BookCheck className="size-4" />} Ghi sổ
        </Button>

        <Button
          variant="ghost"
          size="sm"
          className="rounded-full text-danger hover:text-danger"
          disabled={busy || !canCancel || cancellableCount === 0}
          title={canCancel ? `Huỷ ${cancellableCount} chứng từ đã ghi sổ` : "Không có quyền huỷ"}
          onClick={onCancel}
        >
          <Ban className="size-4" /> Huỷ
        </Button>

        <Button variant="ghost" size="sm" className="rounded-full" disabled={busy} onClick={onPrint}>
          <Printer className="size-4" /> In
        </Button>

        {/* Xoá: core chưa có endpoint xoá chứng từ → khoá trung thực (doc 44 §D.2.3). */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0}>
                <Button variant="ghost" size="sm" className="rounded-full text-muted-foreground" disabled>
                  <Trash2 className="size-4" /> Xoá
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {deletableCount > 0
                ? "Chưa hỗ trợ xoá chứng từ (core chưa có endpoint xoá)."
                : "Chỉ xoá được chứng từ nháp — hiện chưa hỗ trợ."}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />
        <Button variant="ghost" size="icon" className="size-8 rounded-full" aria-label="Bỏ chọn" disabled={busy} onClick={onClear}>
          <X className="size-4" />
        </Button>
      </div>
    </div>
  );
}
