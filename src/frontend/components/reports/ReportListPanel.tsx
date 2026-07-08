import { useMemo, useState } from "react";
import { deburr } from "@/shared/format";
import {
  REPORT_CATALOG, REPORT_GROUP_ORDER, FAVORITES_GROUP, type ReportEntry,
} from "./reportCatalog";

/* ---------------------------------------------------------------------------
 * ReportListPanel — cột trái Trung tâm báo cáo (port 1:1 reports/ReportListPanel.vue).
 * 348px, border-right, cuộn riêng. Nhóm heading IN HOA faint; nhóm "Yêu thích" ⭐
 * luôn đứng đầu. Mỗi mục = badge mã (S03/S06/B01…) + tên + pill "sắp có" (disabled)
 * + ⭐ toggle. Inline-style + --tk-*. Giữ NGUYÊN chữ ký prop (đồng bộ với BaoCaoPage).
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

const STAR_PATH = "M10 2.5l2.3 4.9 5.2.7-3.8 3.7.9 5.2-4.6-2.5-4.6 2.5.9-5.2L2.5 8.1l5.2-.7z";

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width={13} height={13} fill={filled ? "var(--tk-warning)" : "none"} stroke="currentColor" strokeWidth={1.4}>
      <path d={STAR_PATH} />
    </svg>
  );
}

export function ReportListPanel({ selectedId, onSelect, search, favorites, onToggleFavorite }: ReportListPanelProps) {
  const needle = deburr(search.trim()).toLowerCase();
  const [hover, setHover] = useState<string | null>(null);

  // Gom nhóm sau khi lọc: "Yêu thích" đầu (⭐), rồi theo thứ tự nhóm cố định.
  const groups = useMemo(() => {
    const filtered = REPORT_CATALOG.filter((e) => matches(e, needle));
    const out: Array<{ group: string; star: boolean; items: ReportEntry[] }> = [];
    const favItems = filtered.filter((e) => favorites.includes(e.id));
    if (favItems.length > 0) out.push({ group: FAVORITES_GROUP, star: true, items: favItems });
    for (const g of REPORT_GROUP_ORDER) {
      const items = filtered.filter((e) => e.group === g);
      if (items.length > 0) out.push({ group: g, star: false, items });
    }
    return out;
  }, [needle, favorites]);

  const noResult = !!needle && groups.length === 0;

  return (
    <div
      style={{
        width: 348,
        flex: "none",
        borderRight: "1px solid var(--tk-border)",
        overflowY: "auto",
        background: "var(--tk-surface)",
        padding: "12px 10px 24px",
        maxHeight: "calc(100vh - 200px)",
      }}
    >
      {groups.map((g) => (
        <div key={g.group}>
          <div
            style={{
              fontSize: "10.5px", fontWeight: 600, color: "var(--tk-faint)",
              textTransform: "uppercase", letterSpacing: ".06em",
              padding: "11px 10px 5px", display: "flex", alignItems: "center", gap: 6,
            }}
          >
            {g.star && <StarIcon filled />}
            {g.group}
          </div>
          {g.items.map((it) => {
            const active = it.id === selectedId;
            const isFav = favorites.includes(it.id);
            const isHover = hover === it.id && !it.disabled && !active;
            return (
              <button
                key={`${g.group}:${it.id}`}
                type="button"
                onClick={() => !it.disabled && onSelect(it.id)}
                onMouseEnter={() => setHover(it.id)}
                onMouseLeave={() => setHover((h) => (h === it.id ? null : h))}
                style={{
                  display: "flex", alignItems: "center", gap: 9, width: "100%", padding: "7px 10px",
                  border: "none", borderRadius: 8,
                  background: active ? "var(--tk-primary-soft)" : isHover ? "var(--tk-surface2)" : "transparent",
                  cursor: it.disabled ? "default" : "pointer", textAlign: "left",
                  opacity: it.disabled ? 0.55 : 1, fontFamily: "inherit",
                }}
              >
                <span
                  style={{
                    fontSize: "10.5px", fontWeight: 600,
                    color: active ? "var(--tk-primary)" : "var(--tk-muted)",
                    background: active ? "transparent" : "var(--tk-surface2)",
                    border: "1px solid " + (active ? "var(--tk-primary)" : "var(--tk-border)"),
                    borderRadius: 5, padding: "2px 6px", flex: "none", minWidth: 60,
                    textAlign: "center", fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {it.shortCode}
                </span>
                <span
                  style={{
                    flex: 1, fontSize: "12.5px", color: "var(--tk-text)",
                    fontWeight: active ? 600 : 400, overflow: "hidden",
                    textOverflow: "ellipsis", whiteSpace: "nowrap",
                  }}
                >
                  {it.name}
                </span>
                {it.disabled && (
                  <span style={{ fontSize: 10, color: "var(--tk-faint)", border: "1px solid var(--tk-border)", borderRadius: 99, padding: "1px 7px", flex: "none", whiteSpace: "nowrap" }}>
                    sắp có
                  </span>
                )}
                <span
                  title="Yêu thích"
                  onClick={(e) => { e.stopPropagation(); onToggleFavorite(it.id); }}
                  style={{ color: isFav ? "var(--tk-warning)" : "var(--tk-faint)", display: "grid", placeItems: "center", width: 20, height: 20, borderRadius: 5, cursor: "pointer", flex: "none" }}
                >
                  <StarIcon filled={isFav} />
                </span>
              </button>
            );
          })}
        </div>
      ))}
      {noResult && (
        <div style={{ padding: "30px 16px", textAlign: "center", color: "var(--tk-faint)", fontSize: "12.5px" }}>
          Không có báo cáo khớp "{search}"
        </div>
      )}
    </div>
  );
}
