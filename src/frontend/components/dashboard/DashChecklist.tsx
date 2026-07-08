import type { UseQueryResult } from "@tanstack/react-query";
import { CheckCircle2, Circle, ListChecks, PartyPopper } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ChecklistResp } from "./shared";

/* ============================================================================
 * DashChecklist — nút nổi góc phải-dưới "Thiết lập ban đầu · done/total" mở
 * Popover: Progress + danh sách bước tick (doc 44 §B.1 DashChecklist).
 * ========================================================================== */
export function DashChecklist({ query }: { query: UseQueryResult<ChecklistResp> }) {
  const data = query.data;
  const done = data?.done ?? 0;
  const total = data?.total ?? 0;
  const allDone = total > 0 && done >= total;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="fixed bottom-5 right-5 z-40 print:hidden">
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant={allDone ? "outline" : "default"}
            size="sm"
            className="shadow-lg"
            aria-label="Thiết lập ban đầu"
          >
            {allDone ? <PartyPopper className="size-4 text-success" /> : <ListChecks className="size-4" />}
            <span className="hidden sm:inline">Thiết lập ban đầu</span>
            <span className="ml-1 rounded-full bg-background/25 px-1.5 py-0.5 text-xs font-semibold tabular-nums">
              {done}/{total || "…"}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" side="top" sideOffset={8} className="w-80">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold">Thiết lập ban đầu</div>
            <span className="text-xs tabular-nums text-muted-foreground">{done}/{total} bước</span>
          </div>
          <Progress value={pct} className="mt-2" />

          {query.isError ? (
            <p className="mt-3 text-xs text-danger">Không tải được tiến độ thiết lập.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {(data?.items ?? []).map((it) => (
                <li key={it.key} className="flex items-start gap-2 text-sm">
                  {it.done ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                  ) : (
                    <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className={cn(it.done ? "text-muted-foreground line-through" : "font-medium")}>{it.label}</span>
                </li>
              ))}
              {query.isPending && <li className="text-xs text-muted-foreground">Đang tải…</li>}
            </ul>
          )}

          {allDone && (
            <p className="mt-3 rounded-md bg-success/10 px-2.5 py-1.5 text-xs font-medium text-success">
              Đã hoàn tất thiết lập ban đầu. Sẵn sàng hạch toán!
            </p>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
