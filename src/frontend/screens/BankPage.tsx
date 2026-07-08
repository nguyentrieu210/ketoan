import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore, currentCompany } from "@/stores/company";
import { deburr, formatDateVN, todayIso } from "@/shared/format";
import { BankAccountCards, type BankAcct } from "@/components/bank/BankAccountCards";
import { BankTable, type BankTableRow } from "@/components/bank/BankTable";
import { BankReconcile, type ReconAcct } from "@/components/bank/BankReconcile";

/* ============================================================================
 * Ngân hàng (Tiền gửi) — port 1:1 từ vn_accounting/frontend BankPage.vue +
 * bank/{BankAccountCards,BankTable,BankReconcile}. Design-system Toka (inline-style
 * + biến --tk-*, base 13.5px).
 *
 * Wiring KeToan (KHÔNG gọi Frappe):
 *   - Thẻ số dư TK 112  ← REST /trial-balance (closing_debit các TK bắt đầu "112").
 *   - Chứng từ tiền gửi ← REST /gl (phát sinh chạm TK 112; Thu=Nợ 112, Chi=Có 112).
 *   - Tên đối tượng     ← REST /parties (map id→tên, không chặn nếu thiếu quyền).
 *   - Đối chiếu (tab dc) = design-ref khoá trung thực (KeToan chưa có endpoint đối chiếu).
 *   - Khế ước đi/cho vay = "đang xây" (KeToan chưa có phân hệ vay).
 * Thanh tab giữ đúng cấu trúc MISA BA của bản Vue; chỉ "Thu, chi tiền" + "Đối chiếu"
 * có nội dung, các tab còn lại là placeholder trung thực.
 * ========================================================================== */

type TbRow = { account_id: string; account_number: string | null; account_name: string; closing_debit: number; closing_credit: number };
type TbResp = { rows: TbRow[] };
type GlItem = {
  id: string; voucher_id: string; voucher_no: string; posting_date: string;
  account_id: string; account_number: string | null; account_name: string;
  party_id: string | null; description: string | null;
  debit: number; credit: number; is_reversal: number;
};
type GlResp = { items: GlItem[] };
type PartiesResp = { items: Array<{ id: string; name: string }> };

// map trạng thái — copy từ design cashStMap() (dùng biến --tk-*).
const ST_MAP: Record<string, { l: string; cl: string; bg: string }> = {
  nhap: { l: "Nháp", cl: "var(--tk-muted)", bg: "var(--tk-gray-soft)" },
  cho: { l: "Chờ duyệt", cl: "var(--tk-warning)", bg: "var(--tk-warning-soft)" },
  ghi: { l: "Đã ghi sổ", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  huy: { l: "Đã hủy", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
  khoa: { l: "Đã khóa sổ", cl: "var(--tk-locked)", bg: "var(--tk-locked-soft)" },
};

const TABS = [
  { key: "qt", label: "Quy trình" },
  { key: "tc", label: "Thu, chi tiền" },
  { key: "dc", label: "Đối chiếu ngân hàng" },
  { key: "dubao", label: "Dự báo dòng tiền" },
  { key: "nhdt", label: "Ngân hàng điện tử" },
  { key: "kudv", label: "Khế ước đi vay" },
  { key: "baocao", label: "Báo cáo" },
  { key: "kucv", label: "Khế ước cho vay" },
] as const;

// Báo cáo phân hệ Tiền gửi (nhóm "Tiền mặt, tiền gửi") — mở Trung tâm báo cáo.
const BANK_REPORTS = [
  { code: "S08-DN", name: "Sổ tiền gửi ngân hàng" },
  { code: "S-CTNB", name: "Sổ chi tiết chuyển tiền nội bộ" },
  { code: "S03a1-DN", name: "Sổ nhật ký thu tiền" },
  { code: "S03a2-DN", name: "Sổ nhật ký chi tiền" },
];

// Số nguyên đồng → chuỗi phân cách nghìn, âm bọc ngoặc (khớp fmt() bản Vue).
function fmt(n: number): string {
  const num = Number(n) || 0;
  const s = Math.round(Math.abs(num)).toLocaleString("vi-VN");
  return num < 0 ? `(${s})` : s;
}
function norm(s: string): string {
  return deburr(s || "").toLowerCase();
}
function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export default function BankPage() {
  const navigate = useNavigate();
  const currentId = useCompanyStore((s) => s.currentId);
  const company = useCompanyStore(currentCompany);
  const asOfDate = todayIso();

  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]["key"]>("tc");
  const [bankTk, setBankTk] = useState<string>("all"); // 'all' | account_id
  const [menuTk, setMenuTk] = useState(false);
  const [bankQ, setBankQ] = useState("");

  // ---- Số dư TK ngân hàng 112* (REST /trial-balance) ----
  const tbQuery = useQuery({
    queryKey: ["bank-balances", currentId, asOfDate],
    enabled: !!currentId,
    queryFn: () => api.get<TbResp>("/trial-balance", { as_of: asOfDate, include_zero: "true" }),
  });
  // ---- Chứng từ chạm TK 112 (REST /gl) ----
  const glQuery = useQuery({
    queryKey: ["bank-gl", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<GlResp>("/gl", { limit: 300 }),
  });
  // ---- Danh mục đối tượng (map id→tên) — không chặn nếu lỗi/thiếu quyền ----
  const partiesQuery = useQuery({
    queryKey: ["bank-parties", currentId],
    enabled: !!currentId,
    retry: false,
    queryFn: () => api.get<PartiesResp>("/parties", { limit: 300 }),
  });

  const partyMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of partiesQuery.data?.items ?? []) m.set(p.id, p.name);
    return m;
  }, [partiesQuery.data]);

  const asOf = tbQuery.dataUpdatedAt
    ? `${pad2(new Date(tbQuery.dataUpdatedAt).getHours())}:${pad2(new Date(tbQuery.dataUpdatedAt).getMinutes())}`
    : "";

  // Số dư từng TK ngân hàng 112* (dư Nợ = closing_debit).
  const bankAccounts = useMemo(
    () => (tbQuery.data?.rows ?? []).filter((r) => (r.account_number ?? "").startsWith("112")),
    [tbQuery.data],
  );
  const bankAccts = useMemo<BankAcct[]>(
    () => bankAccounts.map((b) => ({ key: b.account_id, bank: b.account_name || b.account_id, num: b.account_number ?? "", val: fmt(b.closing_debit || 0) })),
    [bankAccounts],
  );
  const reconAccts = useMemo<ReconAcct[]>(
    () => bankAccounts.map((b) => ({ account_id: b.account_id, account_number: b.account_number, account_name: b.account_name })),
    [bankAccounts],
  );

  // Chứng từ chạm TK 112 → chuẩn hoá (Thu = Nợ 112 / Chi = Có 112), mới nhất trước.
  const docs = useMemo(() => {
    return (glQuery.data?.items ?? [])
      .filter((g) => (g.account_number ?? "").startsWith("112"))
      .map((g) => ({
        id: g.id,
        voucherId: g.voucher_id,
        so: g.voucher_no,
        ngay: formatDateVN(g.posting_date),
        iso: g.posting_date || "",
        tkAcc: g.account_id,
        tk: g.account_name || g.account_number || "",
        dt: g.party_id ? partyMap.get(g.party_id) ?? "—" : "—",
        dg: g.description ?? "",
        thu: Number(g.debit) || 0,
        chi: Number(g.credit) || 0,
        st: g.is_reversal ? "huy" : "ghi",
      }))
      .sort((a, b) => (a.iso < b.iso ? 1 : a.iso > b.iso ? -1 : 0));
  }, [glQuery.data, partyMap]);

  // dropdown tài khoản: build từ chính danh sách số dư (không hardcode ngân hàng).
  const bankTkLabel = useMemo(() => {
    if (bankTk === "all") return "Tất cả";
    const b = bankAccounts.find((x) => x.account_id === bankTk);
    return b ? b.account_name || b.account_id : "Tất cả";
  }, [bankTk, bankAccounts]);

  const filtered = useMemo(() => {
    const q = norm(bankQ.trim());
    return docs.filter(
      (d) =>
        (bankTk === "all" || d.tkAcc === bankTk) &&
        (!q || norm(`${d.so} ${d.dt} ${d.dg}`).indexOf(q) >= 0),
    );
  }, [docs, bankTk, bankQ]);

  const displayRows = useMemo<BankTableRow[]>(
    () =>
      filtered.map((d) => {
        const m = ST_MAP[d.st] || ST_MAP.nhap;
        return {
          id: d.id,
          voucherId: d.voucherId,
          so: d.so,
          ngay: d.ngay,
          tk: d.tk,
          dt: d.dt,
          dg: d.dg,
          thu: d.thu ? fmt(d.thu) : "",
          chi: d.chi ? fmt(d.chi) : "",
          st: m.l,
          stCl: m.cl,
          stBg: m.bg,
          locked: d.st === "khoa",
        };
      }),
    [filtered],
  );
  const totThu = useMemo(() => fmt(filtered.reduce((a, d) => a + (d.thu || 0), 0)), [filtered]);
  const totChi = useMemo(() => fmt(filtered.reduce((a, d) => a + (d.chi || 0), 0)), [filtered]);

  // ---- hành vi ----
  function refreshAll() {
    void tbQuery.refetch();
    void glQuery.refetch();
    void partiesQuery.refetch();
  }
  function onRowClick(r: BankTableRow) {
    if (r.locked) { toast.info("Kỳ đã khóa sổ — chỉ xem"); return; }
    navigate(`/chung-tu/${r.voucherId}`);
  }
  function addBC() { navigate("/chung-tu/moi?type=RV"); }
  function addUNC() { navigate("/chung-tu/moi?type=PV"); }
  function addNB() { navigate("/chung-tu/moi?type=JV"); }
  function openAi() { toast.info("Trợ lý AI đang được phát triển."); }
  function goMasters() { navigate("/danh-muc"); }
  function pickTk(k: string) { setBankTk(k); setMenuTk(false); }

  // Xuất CSV THẬT từ đúng dữ liệu đang lọc (mở được bằng Excel).
  function exportExcel() {
    if (!displayRows.length) { toast.info("Không có chứng từ nào trong bộ lọc hiện tại để xuất"); return; }
    const esc = (v: unknown) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const head = ["Số chứng từ", "Ngày HT", "TK ngân hàng", "Đối tượng", "Diễn giải", "Thu", "Chi", "Trạng thái"];
    const lines = displayRows.map((r) => [r.so, r.ngay, r.tk, r.dt, r.dg, r.thu, r.chi, r.st]);
    const csv = "﻿" + [head, ...lines].map((r) => r.map(esc).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "chung-tu-tien-gui.csv";
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success(`Đã xuất ${displayRows.length} chứng từ tiền gửi (CSV mở bằng Excel)`);
  }

  const balError = tbQuery.isError ? (tbQuery.error instanceof Error ? tbQuery.error.message : "Lỗi không xác định") : "";
  const docsError = glQuery.isError ? (glQuery.error instanceof Error ? glQuery.error.message : "Lỗi không xác định") : "";

  return (
    <div style={{ maxWidth: 1440, margin: "0 auto" }}>
      <BankStyles />

      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-.02em" }}>Ngân hàng</h1>
          <div style={{ fontSize: "12.5px", color: "var(--tk-faint)", marginTop: 2 }}>
            {company ? `${company.name} · Tiền gửi ngân hàng (TK 112)` : "Chọn công ty để bắt đầu"}
          </div>
        </div>
        <button type="button" className="tk-refresh" title="Làm mới số liệu" onClick={refreshAll}>
          <span>Số liệu tính đến <b style={{ fontWeight: 600, color: "var(--tk-text)" }}>{asOf || "—"}</b></span>
          <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M16 10a6 6 0 11-1.8-4.3M16 2.5V6h-3.5" /></svg>
        </button>
      </div>

      {/* Thanh tab MISA (đúng cấu trúc bản Vue) */}
      <div style={{ display: "flex", alignItems: "center", gap: 2, borderBottom: "1px solid var(--tk-border)", overflowX: "auto", marginBottom: 4 }}>
        {TABS.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              className="bk-tab"
              onClick={() => setActiveTab(t.key)}
              style={{
                flex: "none", height: 38, padding: "0 14px", border: "none", background: "transparent",
                borderBottom: `2px solid ${active ? "var(--tk-primary)" : "transparent"}`,
                color: active ? "var(--tk-primary)" : "var(--tk-muted)", fontSize: 13,
                fontWeight: active ? 600 : 500, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit",
              }}
            >
              {t.label}
            </button>
          );
        })}
        <div style={{ flex: 1, minWidth: 16 }} />
        <span style={{ flex: "none", fontSize: 12, color: "var(--tk-faint)", paddingRight: 4, whiteSpace: "nowrap" }}>Đơn vị tính: Đồng (VND)</span>
      </div>

      {!currentId ? (
        <div className="tk-err" style={{ padding: "40px 20px", marginTop: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Chưa chọn công ty làm việc</div>
          <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 6 }}>Chọn công ty ở thanh trên để xem số dư và chứng từ tiền gửi.</div>
        </div>
      ) : (
        <div style={{ paddingTop: 14 }}>
          {/* Thu, chi tiền | Đối chiếu ngân hàng — có thẻ số dư ở đầu */}
          {(activeTab === "tc" || activeTab === "dc") && (
            <>
              <BankAccountCards
                accts={bankAccts}
                asOf={asOf}
                loading={tbQuery.isLoading}
                error={balError}
                onRefresh={refreshAll}
                onSetup={goMasters}
              />

              {activeTab === "dc" ? (
                <BankReconcile accts={reconAccts} />
              ) : (
                <>
                  {/* Toolbar */}
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                    <button type="button" className="bk-btn-primary" onClick={addBC} style={btnPrimary}>
                      <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>
                      Thu tiền gửi (Báo có)
                    </button>
                    <button type="button" className="bk-btn-soft" onClick={addUNC} style={btnSoft}>
                      <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>
                      Chi tiền gửi (UNC)
                    </button>
                    <button type="button" className="bk-btn-out" onClick={addNB} style={btnOut}>
                      <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h9l-2.5-2.5M16 13H7l2.5 2.5" /></svg>
                      Chuyển tiền nội bộ
                    </button>
                    <div style={{ borderRadius: 8, padding: 1, background: "var(--tk-ai-grad)" }}>
                      <button type="button" className="bk-btn-ai" onClick={openAi} style={{ display: "flex", alignItems: "center", gap: 6, height: 30, padding: "0 11px", border: "none", borderRadius: 7, background: "var(--tk-surface)", cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit" }}>
                        <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="var(--tk-locked)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 2.5l1.8 5.7 5.7 1.8-5.7 1.8L10 17.5l-1.8-5.7-5.7-1.8 5.7-1.8z" /></svg>
                        <span style={{ fontSize: "12.5px", fontWeight: 600, background: "var(--tk-ai-grad)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>Thêm bằng AI</span>
                      </button>
                    </div>
                    <div style={{ width: 1, height: 20, background: "var(--tk-border)", margin: "0 2px" }} />

                    {/* Dropdown tài khoản */}
                    <div style={{ position: "relative" }}>
                      <button type="button" className="bk-btn-out" onClick={() => setMenuTk((v) => !v)} style={{ ...btnOut, fontWeight: 500, maxWidth: 280 }}>
                        <span style={{ color: "var(--tk-faint)" }}>Tài khoản:</span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bankTkLabel}</span>
                        <svg viewBox="0 0 20 20" width="12" height="12" style={{ flex: "none" }} fill="none" stroke="var(--tk-faint)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 8l4 4 4-4" /></svg>
                      </button>
                      {menuTk && (
                        <>
                          <div style={{ position: "fixed", inset: 0, zIndex: 70 }} onClick={() => setMenuTk(false)} />
                          <div style={{ position: "absolute", top: 36, left: 0, width: 260, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow-lg)", padding: 5, zIndex: 80 }}>
                            {[{ k: "all", label: "Tất cả tài khoản" }, ...bankAccounts.map((b) => ({ k: b.account_id, label: b.account_name || b.account_id }))].map((i) => (
                              <button
                                key={i.k}
                                type="button"
                                className="bk-mi"
                                onClick={() => pickTk(i.k)}
                                style={{ display: "block", width: "100%", padding: "7px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)", textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: "inherit", fontWeight: bankTk === i.k ? 600 : 400 }}
                              >
                                {i.label}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Ô tìm kiếm */}
                    <div style={{ display: "flex", alignItems: "center", gap: 7, height: 32, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", width: 240 }}>
                      <svg viewBox="0 0 20 20" width="13" height="13" style={{ flex: "none", color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
                      <input value={bankQ} onChange={(e) => setBankQ(e.target.value)} placeholder="Tìm số CT, đối tượng…" style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", minWidth: 0 }} />
                    </div>

                    <div style={{ flex: 1 }} />
                    <button type="button" className="bk-btn-out" onClick={exportExcel} style={{ ...btnOut, color: "var(--tk-muted)", fontWeight: 500 }}>
                      <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 12V3M6 8.5L10 12.5l4-4M4 16.5h12" /></svg>
                      Xuất Excel
                    </button>
                  </div>

                  <BankTable
                    rows={displayRows}
                    loading={glQuery.isLoading}
                    error={docsError}
                    count={filtered.length}
                    totThu={totThu}
                    totChi={totChi}
                    onRowClick={onRowClick}
                    onRetry={() => void glQuery.refetch()}
                    onAdd={addUNC}
                  />
                </>
              )}
            </>
          )}

          {/* Báo cáo phân hệ Tiền gửi → Trung tâm báo cáo */}
          {activeTab === "baocao" && (
            <div style={{ maxWidth: 760, margin: "0 auto", padding: "4px 0 40px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: "-.01em" }}>Báo cáo phân hệ Tiền gửi</div>
                  <div style={{ fontSize: 12, color: "var(--tk-faint)", marginTop: 2 }}>Sổ tiền gửi, chuyển tiền nội bộ và nhật ký thu chi — mở tại Trung tâm báo cáo.</div>
                </div>
                <div style={{ flex: 1 }} />
                <button type="button" className="tk-ghost" onClick={() => navigate("/bao-cao")}>Tất cả báo cáo →</button>
              </div>
              <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, overflow: "hidden" }}>
                {BANK_REPORTS.map((r, i) => (
                  <button
                    key={r.code}
                    type="button"
                    className="bk-menu-item"
                    onClick={() => navigate("/bao-cao")}
                    style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "13px 16px", border: "none", borderTop: i > 0 ? "1px solid var(--tk-border)" : "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}
                  >
                    <span style={{ flex: "none", minWidth: 74, fontSize: 11, fontWeight: 700, color: "var(--tk-primary)", background: "var(--tk-primary-soft)", borderRadius: 6, padding: "3px 8px", textAlign: "center" }}>{r.code}</span>
                    <span style={{ flex: 1, fontSize: 13, fontWeight: 500, color: "var(--tk-text)" }}>{r.name}</span>
                    <svg viewBox="0 0 20 20" width="14" height="14" style={{ flex: "none", color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 5l5 5-5 5" /></svg>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Các tab còn lại — placeholder trung thực */}
          {activeTab === "qt" && <BankPlaceholder title="Quy trình phân hệ Tiền gửi" desc="Sơ đồ quy trình nghiệp vụ tiền gửi (thu/chi qua ngân hàng, UNC, báo có, chuyển tiền nội bộ) đang được xây dựng cho KeToan." wip="Đang xây dựng" />}
          {activeTab === "dubao" && <BankPlaceholder title="Dự báo dòng tiền" desc="Dự báo dòng tiền vào/ra theo kế hoạch thu chi. Phân hệ đang được xây dựng — chưa có dữ liệu kế hoạch trên KeToan." wip="Đang xây dựng" />}
          {activeTab === "nhdt" && (
            <BankPlaceholder
              title="Ngân hàng điện tử"
              desc="Kết nối trực tiếp với ngân hàng để tự động lấy sao kê, nhận báo có/báo nợ và chuyển tiền ngay trong phần mềm. Tính năng cần ký kết nối với đối tác cổng ngân hàng (dịch vụ bên ngoài) nên chưa khả dụng — không giả lập dữ liệu."
              wip="Cần kết nối đối tác cổng ngân hàng (dịch vụ ngoài) — chưa tích hợp"
              buttonLabel="Kết nối ngân hàng điện tử"
            />
          )}
          {activeTab === "kudv" && <BankPlaceholder title="Khế ước đi vay" desc="Quản lý khế ước đi vay (TK 341), lịch trả nợ gốc/lãi và bút toán nhận vốn. KeToan chưa có phân hệ vay — đang được xây dựng." wip="Đang xây dựng — chưa có phân hệ vay" />}
          {activeTab === "kucv" && <BankPlaceholder title="Khế ước cho vay" desc="Quản lý khế ước cho vay (TK 1283/138x), lịch thu nợ gốc/lãi. KeToan chưa có phân hệ vay — đang được xây dựng." wip="Đang xây dựng — chưa có phân hệ vay" />}
        </div>
      )}
    </div>
  );
}

/* ---- placeholder trung thực dùng chung cho các tab chưa có backend ---- */
function BankPlaceholder({ title, desc, wip, buttonLabel }: { title: string; desc: string; wip: string; buttonLabel?: string }) {
  return (
    <div style={{ background: "var(--tk-surface)", border: "1px dashed var(--tk-border2)", borderRadius: 12, padding: "40px 24px", display: "flex", flexDirection: "column", alignItems: "center", gap: 10, textAlign: "center", marginTop: 4 }}>
      <div style={{ width: 44, height: 44, borderRadius: 12, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", display: "grid", placeItems: "center" }}>
        <svg viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><path d="M10 2.5l6.5 2.2v4.6c0 4-2.8 6.9-6.5 8.2-3.7-1.3-6.5-4.2-6.5-8.2V4.7z" /></svg>
      </div>
      <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
      <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", maxWidth: 540, lineHeight: 1.6 }}>{desc}</div>
      <span style={{ marginTop: 2, display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 10px", borderRadius: 99, background: "var(--tk-warning-soft)", color: "var(--tk-warning)", fontSize: "11.5px", fontWeight: 600 }}>
        <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />
        {wip}
      </span>
      {buttonLabel && (
        <button type="button" disabled title="Chưa khả dụng" style={{ marginTop: 6, height: 34, padding: "0 16px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-gray-soft)", color: "var(--tk-faint)", fontSize: 13, fontWeight: 600, cursor: "not-allowed", fontFamily: "inherit" }}>{buttonLabel}</button>
      )}
    </div>
  );
}

/* ---- style cục bộ (hover/animation không làm được bằng inline) — namespace .bk-* ---- */
function BankStyles() {
  return (
    <style>{`
      .bk-tab:hover { color: var(--tk-text); }
      .bk-row:hover { background: var(--tk-surface2); }
      .bk-reflink:hover { text-decoration: underline; }
      .bk-mi:hover, .bk-menu-item:hover { background: var(--tk-surface2); }
      .bk-btn-primary:hover { background: var(--tk-primary-h) !important; }
      .bk-btn-soft:hover { background: var(--tk-primary-ring) !important; }
      .bk-btn-out:hover { border-color: var(--tk-border2) !important; color: var(--tk-text); }
      .bk-btn-ai:hover { background: var(--tk-surface2) !important; }
      .bk-spin { animation: bkspin .8s linear infinite; }
      @keyframes bkspin { to { transform: rotate(360deg); } }
      @media (max-width: 640px) { .bk-cards { grid-template-columns: 1fr !important; } }
    `}</style>
  );
}

const btnPrimary: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit" };
const btnSoft: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", border: "1px solid var(--tk-primary)", borderRadius: 7, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit" };
const btnOut: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 11px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit" };
