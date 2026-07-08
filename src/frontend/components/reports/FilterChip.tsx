import { type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/* ---------------------------------------------------------------------------
 * FilterChip (doc 44 §I.3): pill lọc dạng chip. Có `children` → bấm mở Popover
 * chứa control (ngày / khoảng kỳ…); không có `children` → pill tĩnh chỉ đọc
 * (vd "Số liệu tính đến …"). Nhãn xám + giá trị đậm.
 * ------------------------------------------------------------------------- */

export type FilterChipProps = {
  label: string;
  /** Giá trị hiển thị cạnh nhãn (đậm). */
  value?: ReactNode;
  icon?: ReactNode;
  /** Đang có lọc (đổi tông sang primary-soft). */
  active?: boolean;
  /** Nội dung popover — có thì chip mở được; không thì là pill tĩnh. */
  children?: ReactNode;
  /** Phần tử phụ bên phải (vd nút ↻ cho pill "tính đến"). */
  trailing?: ReactNode;
  className?: string;
  contentClassName?: string;
};

export function FilterChip({
  label,
  value,
  icon,
  active,
  children,
  trailing,
  className,
  contentClassName,
}: FilterChipProps) {
  const body = (
    <span className="flex min-w-0 items-center gap-1.5">
      {icon && <span className="text-muted-foreground [&_svg]:size-3.5">{icon}</span>}
      <span className="text-muted-foreground">{label}</span>
      {value !== undefined && value !== null && value !== "" && (
        <span className="truncate font-medium text-foreground">{value}</span>
      )}
    </span>
  );

  // Pill tĩnh (chỉ đọc) — không popover.
  if (!children) {
    return (
      <div
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-muted/40 px-3 text-xs",
          className,
        )}
      >
        {body}
        {trailing}
      </div>
    );
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "h-8 gap-1.5 rounded-full px-3 text-xs font-normal",
            active && "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15",
            className,
          )}
        >
          {body}
          <ChevronDown className="size-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn("w-auto min-w-56 p-3", contentClassName)}>
        {children}
      </PopoverContent>
    </Popover>
  );
}
