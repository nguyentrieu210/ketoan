import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BarChart3, Search, FileText, ArrowRight, Trash2, Star } from "lucide-react";
import { formatDateVN } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ReportListPanel } from "@/components/reports/ReportListPanel";
import { ReportViewer, describeFilters } from "@/components/reports/ReportViewer";
import {
  REPORT_CATALOG, GL_ENTRY, findEntry,
  loadFavorites, toggleFavorite, loadSavedFilters, removeSavedFilter,
  type ReportFilters, type SavedFilter,
} from "@/components/reports/reportCatalog";

/* ---------------------------------------------------------------------------
 * Trung tâm báo cáo (doc 44 §I.1) — master-detail. Thanh trên: tab
 * (Tất cả · Đã lưu · Lịch gửi[ref] · Trợ lý AI[ref]) + ô tìm. Tab "Tất cả" =
 * 2 cột: ReportListPanel (trái, catalog) + ReportViewer generic (phải, remount
 * theo entry). Deep-link ?sel=<id>. Sổ cái/BCTC đều render qua CÙNG 1 viewer.
 * ------------------------------------------------------------------------- */

/** Bộ lọc đang mở lại (từ tab "Đã lưu") — remount viewer theo `nonce`. */
type OpenedSaved = { entryId: string; filters: ReportFilters; nonce: number };

export default function BaoCaoPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<"all" | "saved">("all");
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

  const initialFilters = openedSaved && openedSaved.entryId === selectedId ? openedSaved.filters : undefined;
  const viewerKey = `${selectedId}:${initialFilters ? openedSaved!.nonce : "0"}`;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Trung tâm báo cáo"
        subtitle="Sổ sách & Báo cáo tài chính — chọn báo cáo bên trái (doc 44 §I)"
        icon={<BarChart3 />}
      />

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "all" | "saved")}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <TabsList>
            <TabsTrigger value="all">Tất cả</TabsTrigger>
            <TabsTrigger value="saved">
              Đã lưu
              {saved.length > 0 && (
                <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">
                  {saved.length}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="schedule" disabled title="Cần cấu hình email — sắp có">
              Lịch gửi
            </TabsTrigger>
            <TabsTrigger value="ai" disabled title="Sắp có">
              Trợ lý AI
            </TabsTrigger>
          </TabsList>

          {/* Ô tìm kiếm (chỉ lọc catalog ở tab "Tất cả"). */}
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm báo cáo…"
              className="pl-8"
            />
          </div>
        </div>

        {/* ===== Tab Tất cả: 2 cột master-detail ===== */}
        <TabsContent value="all" className="mt-3">
          <div className="grid gap-4 lg:grid-cols-[348px_1fr]">
            <aside className="lg:sticky lg:top-2 lg:self-start">
              <ReportListPanel
                selectedId={selectedId}
                onSelect={selectReport}
                search={search}
                favorites={favorites}
                onToggleFavorite={handleToggleFavorite}
              />
            </aside>
            <section className="min-w-0">
              <ReportViewer
                key={viewerKey}
                entry={selectedEntry}
                initialFilters={initialFilters}
                onFilterSaved={() => setSaved(loadSavedFilters())}
              />
            </section>
          </div>
        </TabsContent>

        {/* ===== Tab Đã lưu: card bộ lọc đã lưu (localStorage) ===== */}
        <TabsContent value="saved" className="mt-3">
          {saved.length === 0 ? (
            <div className="flex min-h-[200px] flex-col items-center justify-center rounded-lg border border-dashed border-border px-6 py-12 text-center">
              <div className="mb-3 grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-7" aria-hidden>
                <Star />
              </div>
              <p className="text-base font-semibold">Chưa có bộ lọc nào được lưu</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Ở một báo cáo bất kỳ, chỉnh bộ lọc rồi bấm "Lưu bộ lọc" để mở lại nhanh tại đây.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {saved.map((rec) => {
                const entry = findEntry(rec.entryId);
                return (
                  <Card key={rec.id} className="flex flex-col p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge variant="outline" className="shrink-0 font-mono text-[10px] tabular-nums">
                          {entry?.shortCode ?? rec.code}
                        </Badge>
                        <span className="truncate text-sm font-medium">{rec.name}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteSaved(rec.id)}
                        aria-label="Xoá bộ lọc"
                        className="shrink-0 rounded-md p-1 text-muted-foreground/60 transition-colors hover:bg-danger/10 hover:text-danger"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <FileText className="size-3.5 shrink-0" />
                      <span className="truncate">{describeFilters(rec.filters)}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-muted-foreground/70">
                      Lưu {formatDateVN(rec.savedAt)}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn("mt-3 w-full justify-between", !entry && "pointer-events-none opacity-50")}
                      onClick={() => reopenSaved(rec)}
                      disabled={!entry}
                    >
                      Mở lại <ArrowRight className="size-4" />
                    </Button>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
