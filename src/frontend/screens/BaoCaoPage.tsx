import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ReportListPanel } from "@/components/reports/ReportListPanel";
import { ReportViewer, describeFilters } from "@/components/reports/ReportViewer";
import {
  REPORT_CATALOG, GL_ENTRY, findEntry,
  loadFavorites, toggleFavorite, loadSavedFilters, removeSavedFilter,
  type ReportFilters, type SavedFilter,
} from "@/components/reports/reportCatalog";
import { formatDateVN } from "@/shared/format";

/* ---------------------------------------------------------------------------
 * Trung tâm báo cáo — port 1:1 ReportCenterPage.vue (design Toka, inline-style +
 * --tk-*, base 13.5px). Thanh tab (Tất cả · Đã lưu · Lịch gửi định kỳ[ref] ·
 * Trợ lý AI[ref]) + ô tìm. Tab "Tất cả" = master-detail: ReportListPanel (trái) +
 * ReportViewer generic (phải, remount theo entry / bộ lọc mở lại). Deep-link ?sel=.
 * Wiring REST KeToan giữ nguyên (favorites/saved localStorage). KHÔNG Frappe.
 * ------------------------------------------------------------------------- */

const TABS = [
  { k: "all", label: "Tất cả" },
  { k: "saved", label: "Đã lưu" },
  { k: "sched", label: "Lịch gửi định kỳ" },
  { k: "ai", label: "Trợ lý AI" },
] as const;
type TabKey = (typeof TABS)[number]["k"];

/** Bộ lọc đang mở lại (từ tab "Đã lưu") — remount viewer theo `nonce`. */
type OpenedSaved = { entryId: string; filters: ReportFilters; nonce: number };

export default function BaoCaoPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites());
  const [saved, setSaved] = useState<SavedFilter[]>(() => loadSavedFilters());
  const [openedSaved, setOpenedSaved] = useState<OpenedSaved | null>(null);

  // Báo cáo mặc định = mục yêu thích đầu (nếu còn hợp lệ), else Sổ cái.
  const defaultEntry = useMemo(
    () => findEntry(favorites.find((id) => REPORT_CATALOG.some((e) => e.id === id))) ?? GL_ENTRY,
    [favorites],
  );
  const selectedEntry = findEntry(searchParams.get("sel")) ?? defaultEntry;
  const selectedId = selectedEntry.id;

  function selectReport(id: string) {
    setOpenedSaved(null);
    const next = new URLSearchParams(searchParams);
    next.set("sel", id);
    setSearchParams(next, { replace: true });
  }

  function handleToggleFavorite(id: string) {
    setFavorites((prev) => toggleFavorite(prev, id));
  }

  function reopenSaved(rec: SavedFilter) {
    const entry = findEntry(rec.entryId);
    if (!entry) return;
    const next = new URLSearchParams(searchParams);
    next.set("sel", entry.id);
    setSearchParams(next, { replace: true });
    setOpenedSaved({ entryId: entry.id, filters: rec.filters, nonce: Date.now() });
    setActiveTab("all");
  }

  function deleteSaved(id: string) {
    setSaved((prev) => removeSavedFilter(prev, id));
  }

  function onSearchChange(v: string) {
    setSearch(v);
    if (v) setActiveTab("all"); // gõ tìm kiếm → nhảy về tab Tất cả (như design)
  }

  const initialFilters = openedSaved && openedSaved.entryId === selectedId ? openedSaved.filters : undefined;
  const viewerKey = `${selectedId}:${initialFilters ? openedSaved!.nonce : "0"}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, fontSize: "13.5px", color: "var(--tk-text)" }}>
      {/* Thanh tab + tìm kiếm */}
      <div style={{ display: "flex", alignItems: "center", gap: 2, padding: "0 4px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface)", flexWrap: "wrap" }}>
        {TABS.map((t) => {
          const active = activeTab === t.k;
          const ref = t.k === "sched" || t.k === "ai";
          return (
            <button
              key={t.k}
              type="button"
              onClick={() => setActiveTab(t.k)}
              title={ref ? "Tính năng tham chiếu — sắp có" : undefined}
              style={{
                height: 42, padding: "0 13px", border: "none", background: "transparent",
                borderBottom: "2px solid " + (active ? "var(--tk-primary)" : "transparent"),
                color: active ? "var(--tk-primary)" : "var(--tk-muted)",
                fontSize: 13, fontWeight: active ? 600 : 500, cursor: "pointer", fontFamily: "inherit",
                display: "inline-flex", alignItems: "center", gap: 6,
              }}
            >
              {t.label}
              {t.k === "saved" && saved.length > 0 && (
                <span style={{ fontSize: 10, fontWeight: 600, color: "var(--tk-primary)", background: "var(--tk-primary-soft)", borderRadius: 99, padding: "1px 6px" }}>{saved.length}</span>
              )}
            </button>
          );
        })}
        <div style={{ flex: 1 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 7, height: 30, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-bg)", width: 260, margin: "0 4px 6px" }}>
          <svg viewBox="0 0 20 20" width={13} height={13} style={{ flex: "none", color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
          <input value={search} onChange={(e) => onSearchChange(e.target.value)} placeholder="Tìm theo tên hoặc mã (S03, B01)…" style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", minWidth: 0 }} />
        </div>
      </div>

      {/* ===== Tab Tất cả: master-detail ===== */}
      {activeTab === "all" && (
        <div style={{ display: "flex", minHeight: 0 }}>
          <ReportListPanel
            selectedId={selectedId}
            onSelect={selectReport}
            search={search}
            favorites={favorites}
            onToggleFavorite={handleToggleFavorite}
          />
          <div style={{ flex: 1, minWidth: 0, padding: "18px 24px 48px", overflowY: "auto", maxHeight: "calc(100vh - 200px)" }}>
            <ReportViewer
              key={viewerKey}
              entry={selectedEntry}
              initialFilters={initialFilters}
              onFilterSaved={() => setSaved(loadSavedFilters())}
            />
          </div>
        </div>
      )}

      {/* ===== Tab Đã lưu ===== */}
      {activeTab === "saved" && (
        <div style={{ padding: "20px 24px 40px", overflowY: "auto", maxHeight: "calc(100vh - 200px)" }}>
          <div style={{ maxWidth: 760 }}>
            {saved.length === 0 ? (
              <div style={{ border: "1.5px dashed var(--tk-border2)", borderRadius: 12, padding: "44px 20px", textAlign: "center" }}>
                <div style={{ width: 46, height: 46, borderRadius: 12, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", display: "grid", placeItems: "center", margin: "0 auto 12px" }}>
                  <svg viewBox="0 0 20 20" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><path d="M5 3.5h10v13l-5-3-5 3z" /></svg>
                </div>
                <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Chưa có bộ lọc nào được lưu</div>
                <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 4 }}>Mở một báo cáo ở tab Tất cả, chọn kỳ / tài khoản rồi bấm "Lưu bộ lọc".</div>
                <button onClick={() => setActiveTab("all")} style={{ marginTop: 14, height: 32, padding: "0 15px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Mở tab Tất cả</button>
              </div>
            ) : (
              <>
                {saved.map((rec) => {
                  const entry = findEntry(rec.entryId);
                  return (
                    <div
                      key={rec.id}
                      onClick={() => reopenSaved(rec)}
                      style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "13px 15px", border: "1px solid var(--tk-border)", borderRadius: 10, background: "var(--tk-surface)", cursor: entry ? "pointer" : "default", textAlign: "left", marginBottom: 9, boxShadow: "var(--tk-shadow)", opacity: entry ? 1 : 0.6 }}
                    >
                      <span style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--tk-primary)", background: "var(--tk-primary-soft)", borderRadius: 5, padding: "3px 8px", flex: "none", fontVariantNumeric: "tabular-nums" }}>{entry?.shortCode ?? rec.code}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: 13, fontWeight: 600 }}>{rec.name}</span>
                        <span style={{ display: "block", fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {describeFilters(rec.filters)} · Lưu {formatDateVN(rec.savedAt)}
                        </span>
                      </span>
                      <button
                        title="Xóa bộ lọc đã lưu"
                        onClick={(e) => { e.stopPropagation(); deleteSaved(rec.id); }}
                        style={{ display: "grid", placeItems: "center", width: 26, height: 26, border: "none", borderRadius: 6, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", flex: "none" }}
                      >
                        <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round"><path d="M5 5l10 10M15 5L5 15" /></svg>
                      </button>
                      <svg viewBox="0 0 20 20" width={14} height={14} style={{ color: "var(--tk-faint)", flex: "none" }} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M8 6l4 4-4 4" /></svg>
                    </div>
                  );
                })}
                <div style={{ fontSize: 12, color: "var(--tk-faint)", marginTop: 6 }}>Lưu bộ lọc từ report viewer để mở lại 1 click. Danh sách lưu cục bộ trên trình duyệt này.</div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ===== Tab Lịch gửi định kỳ / Trợ lý AI (tham chiếu — sắp có) ===== */}
      {(activeTab === "sched" || activeTab === "ai") && (
        <div style={{ padding: "20px 24px 40px" }}>
          <div style={{ maxWidth: 760, border: "1.5px dashed var(--tk-border2)", borderRadius: 12, padding: "44px 20px", textAlign: "center" }}>
            <div style={{ width: 46, height: 46, borderRadius: 12, background: activeTab === "ai" ? "var(--tk-locked-soft)" : "var(--tk-primary-soft)", color: activeTab === "ai" ? "var(--tk-locked)" : "var(--tk-primary)", display: "grid", placeItems: "center", margin: "0 auto 12px" }}>
              {activeTab === "ai" ? (
                <svg viewBox="0 0 20 20" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 2.5l1.8 5.7 5.7 1.8-5.7 1.8L10 17.5l-1.8-5.7-5.7-1.8 5.7-1.8z" /></svg>
              ) : (
                <svg viewBox="0 0 20 20" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><path d="M4 5.5h12v11H4zM4 8.5h12M7 3v3M13 3v3" /></svg>
              )}
            </div>
            <div style={{ fontSize: "13.5px", fontWeight: 600 }}>{activeTab === "ai" ? "Trợ lý AI báo cáo" : "Lịch gửi báo cáo định kỳ"}</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 4 }}>
              {activeTab === "ai"
                ? "Hỏi đáp & phân tích số liệu bằng ngôn ngữ tự nhiên — sắp có trong phiên bản tới."
                : "Đặt lịch tự động xuất & gửi email báo cáo (cần cấu hình email) — sắp có trong phiên bản tới."}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
