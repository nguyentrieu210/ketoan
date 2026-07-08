import { useMemo } from "react";
import { Star } from "lucide-react";
import { deburr } from "@/shared/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import {
  REPORT_CATALOG, REPORT_GROUP_ORDER, FAVORITES_GROUP, type ReportEntry,
} from "./reportCatalog";

/* ---------------------------------------------------------------------------
 * ReportListPanel (doc 44 §I.2) — danh mục báo cáo cột trái (348px).
 * Nhóm heading in HOA; nhóm "Yêu thích" luôn đầu. Mỗi item = badge mã + tên +
 * ⭐ toggle (lưu localStorage ở trang cha). Item disabled = badge "sắp có".
 * ------------------------------------------------------------------------- */

export type ReportListPanelProps = {
  selectedId: string;
  onSelect: (id: string) => void;
  search: string;
  favorites: string[];
  onToggleFavorite: (id: string) => void;
};

function matches(entry: ReportEntry, needle: string): boolean {
  if (!needle) return true;
  const hay = deburr(`${entry.name} ${entry.shortCode} ${entry.code} ${entry.group}`).toLowerCase();
  return hay.includes(needle);
}

export function ReportListPanel({ selectedId, onSelect, search, favorites, onToggleFavorite }: ReportListPanelProps) {
  const needle = deburr(search.trim()).toLowerCase();

  // Gom nhóm sau khi lọc: "Yêu thích" đầu, rồi theo thứ tự cố định.
  const groups = useMemo(() => {
    const filtered = REPORT_CATALOG.filter((e) => matches(e, needle));
    const out: Array<{ group: string; items: ReportEntry[] }> = [];

    const favItems = filtered.filter((e) => favorites.includes(e.id));
    if (favItems.length > 0) out.push({ group: FAVORITES_GROUP, items: favItems });

    for (const g of REPORT_GROUP_ORDER) {
      const items = filtered.filter((e) => e.group === g);
      if (items.length > 0) out.push({ group: g, items });
    }
    return out;
  }, [needle, favorites]);

  if (groups.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
        Không có báo cáo khớp "{search}".
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map(({ group, items }) => (
        <div key={group}>
          <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</div>
          <div className="space-y-1">
            {items.map((entry) => {
              const active = entry.id === selectedId;
              const isFav = favorites.includes(entry.id);
              return (
                <div
                  key={`${group}-${entry.id}`}
                  className={cn(
                    "group flex items-center gap-1 rounded-lg border pr-1.5 transition-colors",
                    active ? "border-primary/30 bg-primary/10" : "border-transparent hover:bg-accent",
                    entry.disabled && "opacity-60",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => !entry.disabled && onSelect(entry.id)}
                    disabled={entry.disabled}
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm",
                      entry.disabled ? "cursor-not-allowed" : "cursor-pointer",
                      active && "text-primary",
                    )}
                  >
                    <Badge
                      variant="outline"
                      className={cn("shrink-0 font-mono text-[10px] tabular-nums", active && "border-primary/40 text-primary")}
                    >
                      {entry.shortCode}
                    </Badge>
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    {entry.disabled && (
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        sắp có
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(entry.id)}
                    aria-label={isFav ? "Bỏ yêu thích" : "Thêm yêu thích"}
                    aria-pressed={isFav}
                    className={cn(
                      "shrink-0 rounded-md p-1 transition-colors hover:bg-accent",
                      isFav ? "text-warning" : "text-muted-foreground/50 hover:text-muted-foreground",
                    )}
                  >
                    <Star className={cn("size-4", isFav && "fill-current")} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
