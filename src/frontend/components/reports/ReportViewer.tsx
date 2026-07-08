import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, todayIso } from "@/shared/format";
import type { AccountLite } from "@/components/forms/AccountFormDialog";
import type { PartyLite } from "@/components/forms/PartyFormDialog";
import { FilterChip } from "./FilterChip";
import {
  addSavedFilter, loadSavedFilters,
  type ReportColType, type ReportEntry, type ReportEnvelope, type ReportFilters, type SavedFilter,
} from "./reportCatalog";

/* ---------------------------------------------------------------------------
 * ReportViewer — panel phải Trung tâm báo cáo (port 1:1 reports/ReportViewer.vue).
 * Sổ cái / BCTC đều render qua ĐÂY: GET /reports/:code → envelope { code, title,
 * columns, rows, summary, meta } dựng bảng ĐỘNG:
 *   - currency/int/percent: canh phải, tabular-nums, âm bọc ngoặc đỏ ;
 *   - cột 0 thụt lề _indent*16px (cây) ; dòng _bold in đậm ;
 *   - footer summary (nhãn:giá trị) ; B03 not_available → khối "sắp có".
 * Filter bar pill: Kỳ / Đến ngày (as_of) · Tài khoản (needsAccount) · Đối tượng
 * (needsParty). Lưu bộ lọc (localStorage) · Xuất Excel (client) · In (#print-area).
 * Inline-style + --tk-*, base 13.5px. Wiring REST KeToan (api.get), KHÔNG Frappe.
 * ------------------------------------------------------------------------- */

export type ReportViewerProps = {
  entry: ReportEntry;
  /** Bộ lọc mồi khi mở lại từ tab "Đã lưu" (viewer remount theo key). */
  initialFilters?: ReportFilters;
  /** Gọi sau khi lưu bộ lọc — để trang cha reload danh sách "Đã lưu". */
  onFilterSaved?: () => void;
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;

/** Khoảng tháng hiện tại [từ, đến] (mặc định cho báo cáo theo kỳ). */
function currentMonthRange(): { from: string; to: string } {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const last = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

function isNumType(t: ReportColType): boolean {
  return t === "currency" || t === "int";
}
/** Số → "1.234.567", âm → "(1.234.567)", rỗng → "". */
function fmtNum(v: unknown): string {
  if (v === "" || v === null || v === undefined) return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  const abs = Math.round(Math.abs(n)).toLocaleString("vi-VN");
  return n < 0 ? `(${abs})` : abs;
}
function cellText(value: unknown, type: ReportColType): string {
  if (type === "percent") {
    if (value === "" || value === null || value === undefined) return "";
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    return `${(Math.round(n * 100) / 100).toLocaleString("vi-VN")}%`;
  }
  if (isNumType(type)) return fmtNum(value);
  if (value === null || value === undefined || value === "") return "";
  const s = String(value);
  return ISO_DATE_RE.test(s) ? formatDateVN(s) : s;
}
function cellNeg(value: unknown, type: ReportColType): boolean {
  if (type === "percent" || isNumType(type)) {
    const n = Number(value);
    return Number.isFinite(n) && n < 0;
  }
  return false;
}

/* ===== Footer: nhãn tiếng Việt cho summary. ===== */
const SUMMARY_LABELS: Record<string, string> = {
  total_opening_debit: "Tổng dư đầu Nợ",
  total_opening_credit: "Tổng dư đầu Có",
  total_period_debit: "Tổng phát sinh Nợ",
  total_period_credit: "Tổng phát sinh Có",
  total_closing_debit: "Tổng dư cuối Nợ",
  total_closing_credit: "Tổng dư cuối Có",
  opening_balance: "Số dư đầu kỳ",
  total_debit: "Cộng phát sinh Nợ",
  total_credit: "Cộng phát sinh Có",
  closing_balance: "Số dư cuối kỳ",
  total_assets: "Tổng tài sản",
  total_resources: "Tổng nguồn vốn",
  total_liabilities: "Nợ phải trả",
  total_equity: "Vốn chủ sở hữu",
  total_liabilities_equity: "Tổng nguồn vốn",
  doanh_thu_thuan: "Doanh thu thuần",
  loi_nhuan_truoc_thue: "Lợi nhuận trước thuế",
  loi_nhuan_sau_thue: "Lợi nhuận sau thuế",
  profit: "Lợi nhuận",
  revenue: "Doanh thu",
  expense: "Chi phí",
};
function summaryLabel(key: string): string {
  return SUMMARY_LABELS[key] ?? key.replace(/_/g, " ");
}

/** ISO datetime → "HH:MM dd/MM/yyyy". */
function formatGeneratedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatDateVN(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm} ${formatDateVN(iso)}`;
}

const inlineInput: React.CSSProperties = {
  border: "none", outline: "none", background: "transparent",
  color: "var(--tk-text)", fontSize: 12, fontFamily: "inherit",
};
const ghostBtn: React.CSSProperties = {
  height: 30, padding: "0 11px", border: "1px solid var(--tk-border)", borderRadius: 7,
  background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: 12, fontWeight: 500,
  cursor: "pointer", fontFamily: "inherit",
};

export function ReportViewer({ entry, initialFilters, onFilterSaved }: ReportViewerProps) {
  const currentId = useCompanyStore((s) => s.currentId);
  const monthDefault = currentMonthRange();

  const [from, setFrom] = useState(initialFilters?.from ?? (entry.asOfOnly ? "" : monthDefault.from));
  const [to, setTo] = useState(initialFilters?.to ?? (entry.asOfOnly ? "" : monthDefault.to));
  const [asOf, setAsOf] = useState(initialFilters?.asOf ?? (entry.asOfOnly ? todayIso() : ""));
  const [account, setAccount] = useState<AccountLite | null>(initialFilters?.account ?? null);
  const [party, setParty] = useState<PartyLite | null>(initialFilters?.party ?? null);

  const needsAccount = !!entry.needsAccount;
  const needsParty = !!entry.needsParty;
  const accountId = account?.id ?? null;

  /* ===== Danh mục cho select (native, phong cách Toka) ===== */
  const accountsQuery = useQuery({
    queryKey: ["report-accounts", currentId],
    enabled: !!currentId && needsAccount,
    retry: false,
    queryFn: () => api.get<{ items: AccountLite[] }>("/accounts", { is_group: "0" }),
  });
  const accountOptions = accountsQuery.data?.items ?? [];

  const partiesQuery = useQuery({
    queryKey: ["report-parties", currentId],
    enabled: !!currentId && needsParty,
    retry: false,
    queryFn: () => api.get<{ items: PartyLite[] }>("/parties", { limit: 500 }),
  });
  const partyOptions = partiesQuery.data?.items ?? [];

  // Tự chọn tài khoản đầu (ưu tiên 131 như bản Toka) khi chưa có lựa chọn.
  useEffect(() => {
    if (!needsAccount || account || accountOptions.length === 0) return;
    const pick =
      accountOptions.find((a) => (a.account_number ?? a.account_code ?? "").startsWith("131")) ?? accountOptions[0];
    setAccount(pick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsAccount, accountOptions.length]);

  // Giữ tài khoản/đối tượng đã chọn trong danh sách select dù chưa nạp kịp.
  const accountSelect =
    account && !accountOptions.some((a) => a.id === account.id) ? [account, ...accountOptions] : accountOptions;
  const partySelect =
    party && !partyOptions.some((p) => p.id === party.id) ? [party, ...partyOptions] : partyOptions;

  const ready = !!currentId && !entry.disabled && (!needsAccount || !!accountId);

  const query = useQuery({
    queryKey: ["report", entry.code, currentId, from, to, asOf, accountId, party?.id ?? null],
    enabled: ready,
    queryFn: () => {
      const params: Record<string, unknown> = {};
      if (entry.asOfOnly) {
        if (asOf) params.as_of = asOf;
      } else {
        if (from) params.from = from;
        if (to) params.to = to;
      }
      if (needsAccount && accountId) params.account = accountId;
      if (needsParty && party) params.party = party.id;
      return api.get<ReportEnvelope>(`/reports/${entry.code}`, params);
    },
  });

  const data = query.data;
  const notAvailable = entry.disabled || !!data?.not_available;
  const hasData = !!data && !data.not_available && data.rows.length > 0;
  const errIsPerm = query.error instanceof ApiError && query.error.code === "PERMISSION_DENIED";
  const needAccountPrompt = needsAccount && !accountId;
  const title = data?.title ?? entry.name;

  type Show = "loading" | "error" | "perm" | "empty-account" | "empty" | "notavail" | "data";
  const show: Show = entry.disabled
    ? "notavail"
    : !currentId
      ? "loading"
      : needAccountPrompt
        ? (accountsQuery.isLoading ? "loading" : "empty-account")
        : query.isLoading
          ? "loading"
          : query.isError
            ? errIsPerm ? "perm" : "error"
            : data?.not_available
              ? "notavail"
              : !data || data.rows.length === 0
                ? "empty"
                : "data";

  /* ===== Hành động ===== */
  function saveCurrentFilter() {
    const filters: ReportFilters = entry.asOfOnly
      ? { asOf: asOf || undefined, account, party }
      : { from: from || undefined, to: to || undefined, account, party };
    const rec: SavedFilter = {
      id: `sf_${Date.now()}`,
      entryId: entry.id,
      code: entry.code,
      name: entry.name,
      filters,
      savedAt: new Date().toISOString(),
    };
    addSavedFilter(loadSavedFilters(), rec);
    toast.success('Đã lưu bộ lọc vào tab "Đã lưu".');
    onFilterSaved?.();
  }

  function exportExcel() {
    if (!data) return;
    const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const head = `<tr>${data.columns.map((col) => `<th>${esc(col.label)}</th>`).join("")}</tr>`;
    const body = data.rows
      .map(
        (r) =>
          `<tr>${data.columns
            .map((col) => {
              const v = r[col.key];
              const cell = isNumType(col.type) ? (typeof v === "number" ? v : "") : esc(v);
              return `<td>${cell}</td>`;
            })
            .join("")}</tr>`,
      )
      .join("");
    // BOM ﻿ để Excel nhận UTF-8 (tiếng Việt không lỗi font).
    const html = `﻿<table border="1"><thead>${head}</thead><tbody>${body}</tbody></table>`;
    const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${entry.shortCode}_${todayIso()}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Đã xuất Excel.");
  }

  /* ===== Summary footer ===== */
  const summaryNumeric = data?.summary
    ? (Object.entries(data.summary).filter(([, v]) => typeof v === "number") as Array<[string, number]>)
    : [];
  const balanced = data?.summary && "balanced" in data.summary ? Boolean(data.summary.balanced) : null;

  return (
    <div style={{ fontSize: "13.5px", color: "var(--tk-text)" }}>
      <style>{`@media print {
        body * { visibility: hidden !important; }
        #print-area, #print-area * { visibility: visible !important; }
        #print-area { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; border: none !important; box-shadow: none !important; }
        #print-area > div { max-height: none !important; overflow: visible !important; }
      }
      .bc-spin { display: inline-block; animation: bcspin .7s linear infinite; }
      @keyframes bcspin { to { transform: rotate(360deg); } }`}</style>

      {/* Header: badge mã + tên + [Lưu bộ lọc · Xuất Excel · PDF · In] */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--tk-primary)", background: "var(--tk-primary-soft)", borderRadius: 5, padding: "3px 8px", fontVariantNumeric: "tabular-nums" }}>{entry.shortCode}</span>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, letterSpacing: "-.01em" }}>{title}</h2>
        <div style={{ flex: 1 }} />
        <button onClick={saveCurrentFilter} disabled={entry.disabled} style={{ ...ghostBtn, opacity: entry.disabled ? 0.5 : 1 }}>Lưu bộ lọc</button>
        <button onClick={exportExcel} disabled={!hasData} style={{ ...ghostBtn, opacity: hasData ? 1 : 0.5, cursor: hasData ? "pointer" : "not-allowed" }}>Xuất Excel</button>
        <button disabled title="Chưa kết nối mẫu in PDF server — dùng nút In (Ctrl+P → Lưu PDF)" style={{ ...ghostBtn, color: "var(--tk-faint)", cursor: "not-allowed", opacity: 0.6 }}>PDF</button>
        <button
          onClick={() => window.print()}
          disabled={!hasData}
          style={{ display: "flex", alignItems: "center", gap: 6, height: 30, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: hasData ? "pointer" : "not-allowed", opacity: hasData ? 1 : 0.5, fontFamily: "inherit" }}
        >
          <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M6 7V3h8v4M6 14H3.5V7h13V14H14M6 11.5h8V17H6z" /></svg>
          In
        </button>
      </div>

      {/* Filter bar */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        {entry.asOfOnly ? (
          <FilterChip label="Đến ngày:">
            <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} style={inlineInput} />
          </FilterChip>
        ) : (
          <FilterChip label="Kỳ:">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={inlineInput} />
            <span style={{ color: "var(--tk-faint)" }}>→</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={inlineInput} />
          </FilterChip>
        )}

        {needsAccount && (
          <FilterChip label="Tài khoản:">
            <select
              value={accountId ?? ""}
              onChange={(e) => setAccount(accountSelect.find((a) => a.id === e.target.value) ?? null)}
              style={{ ...inlineInput, maxWidth: 260, cursor: "pointer" }}
            >
              {accountSelect.length === 0 && <option value="">— (chưa có tài khoản) —</option>}
              {accountSelect.map((a) => (
                <option key={a.id} value={a.id}>
                  {(a.account_number ?? a.account_code)} — {a.account_name}
                </option>
              ))}
            </select>
          </FilterChip>
        )}

        {needsParty && (
          <FilterChip label="Đối tượng:">
            <select
              value={party?.id ?? ""}
              onChange={(e) => setParty(partySelect.find((p) => p.id === e.target.value) ?? null)}
              style={{ ...inlineInput, maxWidth: 260, cursor: "pointer" }}
            >
              <option value="">Tất cả</option>
              {partySelect.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </FilterChip>
        )}

        {data?.meta?.generated_at && (
          <span style={{ fontSize: "11.5px", color: "var(--tk-faint)", display: "inline-flex", alignItems: "center", gap: 5 }}>
            Số liệu tính đến {formatGeneratedAt(data.meta.generated_at)}
            <button onClick={() => void query.refetch()} title="Tải lại" style={{ border: "none", background: "transparent", color: "var(--tk-faint)", cursor: "pointer", padding: 0, display: "grid", placeItems: "center" }}>
              <svg className={query.isFetching ? "bc-spin" : undefined} viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M16 6a7 7 0 10.9 6M16 3v3.2h-3.2" /></svg>
            </button>
          </span>
        )}
      </div>

      {/* Bảng kết quả generic — #print-area: vùng duy nhất được in */}
      <div id="print-area" style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
        {/* Tiêu đề chỉ hiện khi in */}
        <div className="tk-print-only" style={{ display: "none", padding: "12px 16px 0", fontSize: 15, fontWeight: 600 }}>{title}</div>

        {show === "notavail" && (
          <div style={{ padding: "44px 20px", textAlign: "center" }}>
            <div style={{ width: 46, height: 46, borderRadius: 12, background: "var(--tk-locked-soft)", color: "var(--tk-locked)", display: "grid", placeItems: "center", margin: "0 auto 12px" }}>
              <svg viewBox="0 0 20 20" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><path d="M10 5v5l3 2M10 2.5a7.5 7.5 0 100 15 7.5 7.5 0 000-15z" /></svg>
            </div>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>{title}</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 4 }}>Báo cáo này sắp có trong phiên bản tới. Vui lòng dùng các báo cáo khả dụng khác.</div>
          </div>
        )}

        {show === "loading" && (
          <div style={{ padding: "40px 16px", textAlign: "center", color: "var(--tk-faint)", fontSize: "12.5px" }}>
            <span className="bc-spin" style={{ width: 14, height: 14, border: "2px solid var(--tk-border2)", borderTopColor: "var(--tk-primary)", borderRadius: 99, verticalAlign: -3, marginRight: 8 }} />
            Đang chạy báo cáo {entry.shortCode}…
          </div>
        )}

        {(show === "error" || show === "perm") && (
          <div style={{ padding: "36px 16px", textAlign: "center" }}>
            <div style={{ color: "var(--tk-danger)", fontSize: "12.5px" }}>
              {show === "perm"
                ? "Bạn không có quyền xem báo cáo này."
                : query.error instanceof Error ? query.error.message : "Không chạy được báo cáo"}
            </div>
            {show === "error" && (
              <button onClick={() => void query.refetch()} style={{ marginTop: 12, height: 30, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Thử lại</button>
            )}
          </div>
        )}

        {show === "empty-account" && (
          <div style={{ padding: "40px 16px", textAlign: "center", color: "var(--tk-faint)", fontSize: "12.5px" }}>
            <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--tk-text)" }}>Chọn tài khoản để xem</div>
            <div style={{ marginTop: 3 }}>Báo cáo này cần chọn 1 tài khoản ở thanh lọc phía trên.</div>
          </div>
        )}

        {show === "empty" && (
          <div style={{ padding: "40px 16px", textAlign: "center", color: "var(--tk-faint)", fontSize: "12.5px" }}>
            <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--tk-text)" }}>Chưa có số liệu</div>
            <div style={{ marginTop: 3 }}>Kỳ đã chọn chưa có số liệu để tổng hợp. Ghi sổ chứng từ rồi thử lại.</div>
          </div>
        )}

        {show === "data" && data && (
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 300px)" }}>
            <table style={{ width: "100%", minWidth: 760, borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
              <thead>
                <tr>
                  {data.columns.map((col) => (
                    <th
                      key={col.key}
                      style={{
                        position: "sticky", top: 0, zIndex: 3, padding: "7px 12px",
                        background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)",
                        textAlign: col.align === "right" ? "right" : "left",
                        fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap",
                      }}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, ri) => {
                  const indent = typeof row._indent === "number" ? row._indent : 0;
                  const bold = !!row._bold;
                  return (
                    <tr key={ri} style={{ background: bold ? "var(--tk-surface2)" : "var(--tk-surface)" }}>
                      {data.columns.map((col, ci) => {
                        const neg = cellNeg(row[col.key], col.type);
                        const num = isNumType(col.type) || col.type === "percent";
                        return (
                          <td
                            key={col.key}
                            style={{
                              padding: "8px 12px",
                              paddingLeft: ci === 0 ? 12 + indent * 16 : 12,
                              borderBottom: "1px solid var(--tk-border)",
                              textAlign: col.align === "right" ? "right" : "left",
                              fontVariantNumeric: "tabular-nums",
                              fontWeight: bold ? 600 : num ? 500 : 400,
                              color: neg ? "var(--tk-danger)" : "var(--tk-text)",
                              whiteSpace: "nowrap", maxWidth: 340, overflow: "hidden", textOverflow: "ellipsis",
                            }}
                          >
                            {cellText(row[col.key], col.type)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer summary (chỉ khi có dữ liệu) */}
        {show === "data" && (balanced !== null || summaryNumeric.length > 0) && (
          <div style={{ borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", padding: "9px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
            {balanced !== null && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: "12.5px", fontWeight: 600, color: balanced ? "var(--tk-success)" : "var(--tk-danger)" }}>
                <span style={{ width: 7, height: 7, borderRadius: 99, background: "currentColor" }} />
                {balanced ? "Cân đối: khớp Nợ = Có." : "Chưa cân: rà soát chứng từ / số dư đầu kỳ."}
              </span>
            )}
            {summaryNumeric.length > 0 && (
              <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>
                {summaryNumeric.map(([k, v]) => (
                  <span key={k} style={{ color: "var(--tk-muted)" }}>
                    {summaryLabel(k)}: <b style={{ fontWeight: 600, color: v < 0 ? "var(--tk-danger)" : "var(--tk-text)" }}>{fmtNum(v)}</b>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Tóm tắt 1 dòng bộ lọc đã lưu (dùng ở tab "Đã lưu"). */
export function describeFilters(f: ReportFilters): string {
  const parts: string[] = [];
  if (f.asOf) parts.push(`Đến ${formatDateVN(f.asOf)}`);
  else if (f.from || f.to) parts.push(`${f.from ? formatDateVN(f.from) : "…"} – ${f.to ? formatDateVN(f.to) : "…"}`);
  if (f.account) parts.push(`TK ${f.account.account_number ?? f.account.account_code}`);
  if (f.party) parts.push(`ĐT ${f.party.code}`);
  return parts.length ? parts.join(" · ") : "Không có bộ lọc";
}
