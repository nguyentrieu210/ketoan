import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatMoney } from "@/shared/format";
import { OpeningGroupCard } from "@/components/opening/OpeningGroupCard";
import { OpeningManualModal } from "@/components/opening/OpeningManualModal";
import { OpeningExcelWizard } from "@/components/opening/OpeningExcelWizard";
import type { OpeningStatus } from "@/components/opening/types";

/* ============================================================================
 * Số dư đầu kỳ — port 1:1 từ vn_accounting OpeningBalancePage.vue (design Toka,
 * inline-style + biến --tk-*, base 13.5px). Header + 2 badge (tiến độ khai trình
 * + cân đối realtime) + lưới thẻ nhóm TK + 2 modal (Nhập tay: <JournalGrid> ·
 * Excel: wizard 4 bước). GIỮ wiring REST KeToan:
 *   GET  /opening/status → {total_debit,total_credit,balanced,groups[]}
 *   POST /opening (post) · POST /opening/import (post:false=dry-run)
 * ========================================================================== */

const BAL_ICON = "M10 3v14M5 5.5L2.4 10.7a2.9 2.9 0 005.2 0L5 5.5zM15 5.5l-2.6 5.2a2.9 2.9 0 005.2 0L15 5.5zM4 5.5h12M7 17h6";

export default function OpeningBalancePage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);
  const isMobile = useIsMobile();

  const canView = can(perms, "Voucher", "view");
  const canWrite = can(perms, "Voucher", "create");

  const [manualOpen, setManualOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);

  const statusQuery = useQuery({
    queryKey: ["opening-status", currentId],
    enabled: !!currentId && canView,
    queryFn: () => api.get<OpeningStatus>("/opening/status"),
  });
  const status = statusQuery.data;

  const progress = useMemo(() => {
    const groups = status?.groups ?? [];
    const total = groups.length;
    const done = groups.filter((g) => g.status === "done").length;
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
  }, [status]);

  function afterWrite() {
    void qc.invalidateQueries({ queryKey: ["opening-status"] });
    setManualOpen(false);
    setExcelOpen(false);
  }

  const totalDebit = status?.total_debit ?? 0;
  const totalCredit = status?.total_credit ?? 0;
  const balanced = !!status?.balanced;
  const empty = totalDebit === 0 && totalCredit === 0;
  const balCl = empty ? "var(--tk-faint)" : balanced ? "var(--tk-success)" : "var(--tk-danger)";
  const balBd = empty ? "var(--tk-border)" : balanced ? "var(--tk-success)" : "var(--tk-danger)";
  const hasEntries = status?.groups.some((g) => g.status === "done") ?? false;

  const view: "loading" | "denied" | "error" | "empty" | "ready" = !currentId
    ? "loading"
    : !canView
      ? "denied"
      : statusQuery.isLoading
        ? "loading"
        : statusQuery.isError
          ? "error"
          : !hasEntries
            ? "empty"
            : "ready";

  const gridCols = isMobile ? "1fr" : "1fr 1fr";
  const centerCard: React.CSSProperties = { marginTop: 16, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", padding: "44px 24px", textAlign: "center" };

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto", padding: "20px 24px 40px", fontSize: "13.5px", color: "var(--tk-text)" }}>
        {/* Header: tiêu đề + 2 badge (tiến độ khai trình · cân đối realtime) */}
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-.02em" }}>Số dư đầu kỳ</h1>
            <div style={{ fontSize: "12.5px", color: "var(--tk-faint)", marginTop: 2 }}>Khai trình số dư đầu kỳ — mỗi mục có 3 cách nhập</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "10px 14px", boxShadow: "var(--tk-shadow)" }}>
            <div>
              <div style={{ fontSize: 11, color: "var(--tk-faint)" }}>Tiến độ khai trình</div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{progress.done}/{progress.total} nhóm đã có số dư</div>
            </div>
            <div style={{ width: 150, height: 6, borderRadius: 99, background: "var(--tk-surface2)", overflow: "hidden" }}>
              <div style={{ width: `${progress.pct}%`, height: "100%", borderRadius: 99, background: "var(--tk-success)" }} />
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 9, background: "var(--tk-surface)", border: `1px solid ${balBd}`, borderRadius: 10, padding: "10px 14px", boxShadow: "var(--tk-shadow)" }}>
            <svg viewBox="0 0 20 20" width={16} height={16} fill="none" stroke={balCl} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d={BAL_ICON} /></svg>
            <div>
              <div style={{ fontSize: 11, color: "var(--tk-faint)" }}>Cân đối realtime</div>
              <div style={{ fontSize: "12.5px", fontWeight: 600, color: balCl, fontVariantNumeric: "tabular-nums" }}>
                Nợ {formatMoney(totalDebit)} {empty ? "·" : balanced ? "=" : "≠"} Có {formatMoney(totalCredit)} {empty ? "" : balanced ? "✓" : "✗"}
              </div>
            </div>
          </div>
        </div>

        {/* loading: skeleton lưới thẻ */}
        {view === "loading" && (
          <div style={{ display: "grid", gridTemplateColumns: gridCols, gap: 12, marginTop: 16 }}>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 14px", boxShadow: "var(--tk-shadow)" }}>
                <div className="tk-skel" style={{ width: 34, height: 34, borderRadius: 9, flex: "none" }} />
                <div style={{ flex: 1 }}>
                  <div className="tk-skel" style={{ width: "55%", height: 12, borderRadius: 5, marginBottom: 7 }} />
                  <div className="tk-skel" style={{ width: "35%", height: 10, borderRadius: 5 }} />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* permission-denied */}
        {view === "denied" && (
          <div style={centerCard}>
            <div style={{ fontSize: "13.5px", fontWeight: 600, marginBottom: 4 }}>Không có quyền xem</div>
            <div style={{ fontSize: 12, color: "var(--tk-faint)" }}>Bạn không có quyền xem số dư đầu kỳ của công ty này.</div>
          </div>
        )}

        {/* error */}
        {view === "error" && (
          <div style={centerCard}>
            <div style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--tk-danger)", marginBottom: 4 }}>Không tải được trạng thái số dư đầu kỳ</div>
            <div style={{ fontSize: 12, color: "var(--tk-faint)", marginBottom: 14 }}>{statusQuery.error instanceof Error ? statusQuery.error.message : ""}</div>
            <button onClick={() => void statusQuery.refetch()} style={{ height: 30, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Thử lại</button>
          </div>
        )}

        {/* empty: chưa có bút toán mở sổ nào — CTA nhập */}
        {view === "empty" && (
          <div style={{ ...centerCard, padding: "48px 24px" }}>
            <svg viewBox="0 0 20 20" width={30} height={30} fill="none" stroke="var(--tk-faint)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 10 }}><path d={BAL_ICON} /></svg>
            <div style={{ fontSize: "13.5px", fontWeight: 600, marginBottom: 4 }}>Chưa khai số dư đầu kỳ</div>
            <div style={{ fontSize: 12, color: "var(--tk-faint)", marginBottom: 16, maxWidth: 520, marginInline: "auto" }}>Chưa có bút toán mở sổ (is_opening) nào cho công ty này — chọn một cách nhập bên dưới để bắt đầu khai trình số dư đầu kỳ.</div>
            <div style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
              <button disabled={!canWrite} onClick={() => setManualOpen(true)} style={{ height: 32, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: canWrite ? "pointer" : "not-allowed", opacity: canWrite ? 1 : 0.55, fontFamily: "inherit" }}>Nhập tay (bút toán mở sổ)</button>
              <button disabled={!canWrite} onClick={() => setExcelOpen(true)} style={{ height: 32, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 600, cursor: canWrite ? "pointer" : "not-allowed", opacity: canWrite ? 1 : 0.55, fontFamily: "inherit" }}>Nhập từ Excel</button>
            </div>
            {!canWrite && <div style={{ fontSize: 11.5, color: "var(--tk-faint)", marginTop: 12 }}>Cần quyền tạo chứng từ để nhập số dư đầu kỳ.</div>}
          </div>
        )}

        {/* ready: lưới thẻ nhóm số dư thật */}
        {view === "ready" && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: gridCols, gap: 12, marginTop: 16 }}>
              {status?.groups.map((g) => (
                <OpeningGroupCard key={g.key} group={g} canWrite={canWrite} onManual={() => setManualOpen(true)} onExcel={() => setExcelOpen(true)} />
              ))}
            </div>
            {!canWrite && (
              <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 12, border: "1px solid var(--tk-border)", background: "var(--tk-surface2)", borderRadius: 8, padding: "9px 12px", fontSize: "12.5px", color: "var(--tk-muted)" }}>
                <svg viewBox="0 0 20 20" width={15} height={15} style={{ flex: "none", marginTop: 1, color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 2.5a7.5 7.5 0 100 15 7.5 7.5 0 000-15zM10 9v4M10 6.5v.1" /></svg>
                <span>Bạn chỉ có quyền xem số dư đầu kỳ. Cần quyền tạo chứng từ để nhập / ghi sổ.</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal Nhập tay (JournalGrid) + Excel (wizard 4 bước) — dùng chung cho mọi thẻ nhóm */}
      <OpeningManualModal open={manualOpen} onOpenChange={setManualOpen} onSaved={afterWrite} />
      <OpeningExcelWizard open={excelOpen} onOpenChange={setExcelOpen} onImported={afterWrite} />
    </div>
  );
}
