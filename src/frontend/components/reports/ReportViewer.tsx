import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle, CalendarRange, CheckCircle2, Clock, Download, Info, Printer, RefreshCw, Save,
} from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatMoney, formatDateVN, todayIso } from "@/shared/format";
import { cn } from "@/lib/utils";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { LinkField } from "@/components/kit/LinkField";
import { AccountFormDialog, renderAccountOption, type AccountLite } from "@/components/forms/AccountFormDialog";
import { PartyFormDialog, renderPartyOption, type PartyLite } from "@/components/forms/PartyFormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FilterChip } from "./FilterChip";
import {
  addSavedFilter, loadSavedFilters,
  type ReportColType, type ReportEntry, type ReportEnvelope, type ReportFilters, type SavedFilter,
} from "./reportCatalog";

/* ---------------------------------------------------------------------------
 * Report Viewer generic (doc 44 §I.3) — nơi Sổ cái/BCTC THỰC SỰ render.
 * Gọi GET /reports/:code → envelope { columns, rows, summary, meta } → dựng bảng
 * ĐỘNG hoàn toàn từ `columns`/`rows`:
 *   - text: canh trái ; currency/int/percent: canh phải + tabular-nums, âm bọc ngoặc đỏ ;
 *   - cột index 0 thụt lề = _indent*16px (drill cây) ; dòng _bold in đậm ;
 *   - footer: summary (nhãn:giá trị) khi có ; B03 not_available → "sắp có".
 * ------------------------------------------------------------------------- */

export type ReportViewerProps = {
  entry: ReportEntry;
  /** Bộ lọc mồi khi mở lại từ tab "Đã lưu" (viewer remount theo key). */
  initialFilters?: ReportFilters;
  /** Gọi sau khi lưu bộ lọc — để trang cha reload danh sách "Đã lưu". */
  onFilterSaved?: () => void;
};

/** Khoảng tháng hiện tại [từ, đến] (mặc định cho báo cáo theo kỳ). */
function currentMonthRange(): { from: string; to: string } {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const last = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/* ===== Tiền có dấu: âm → đỏ bọc ngoặc; 0 → mờ (doc 44 §0). ===== */
function SignedMoney({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className="text-muted-foreground">—</span>;
  }
  const neg = value < 0;
  return (
    <span className={cn("tabular-nums", neg && "text-danger", value === 0 && "text-muted-foreground")}>
      {neg ? `(${formatMoney(Math.abs(value))})` : formatMoney(value)}
    </span>
  );
}

function formatPercent(n: number): string {
  const v = Math.round(n * 100) / 100;
  return `${v.toLocaleString("vi-VN")}%`;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;

/** 1 ô bảng — render theo `type` cột (thuần data-driven). */
function ReportCell({ value, type }: { value: unknown; type: ReportColType }) {
  if (type === "currency" || type === "int") {
    const n = typeof value === "number" ? value : value == null || value === "" ? null : Number(value);
    return <SignedMoney value={n} />;
  }
  if (type === "percent") {
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return <span className="text-muted-foreground">—</span>;
    return <span className={cn("tabular-nums", n < 0 && "text-danger")}>{formatPercent(n)}</span>;
  }
  // text — format chuỗi trông giống ISO date sang dd/MM/yyyy (đồng bộ token ngày).
  if (value == null || value === "") return <span className="text-muted-foreground">—</span>;
  const s = String(value);
  if (ISO_DATE_RE.test(s)) return <span className="tabular-nums">{formatDateVN(s)}</span>;
  return <span>{s}</span>;
}

/* ===== Footer: summary (nhãn tiếng Việt) — tile số + badge cân đối. ===== */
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

function SummaryFooter({ summary }: { summary?: Record<string, unknown> }) {
  if (!summary) return null;
  const numeric = Object.entries(summary).filter(([, v]) => typeof v === "number") as Array<[string, number]>;
  const balanced = "balanced" in summary ? Boolean(summary.balanced) : null;
  if (numeric.length === 0 && balanced === null) return null;

  return (
    <div className="space-y-2">
      {balanced !== null && (
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
            balanced ? "border-success/30 bg-success/8 text-success" : "border-danger/30 bg-danger/8 text-danger",
          )}
        >
          {balanced ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
          {balanced ? "Cân đối: khớp Nợ = Có." : "Chưa cân: rà soát chứng từ / số dư đầu kỳ."}
        </div>
      )}
      {numeric.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {numeric.map(([k, v]) => (
            <div key={k} className="rounded-lg border border-border bg-muted/30 px-3 py-2">
              <div className="text-xs text-muted-foreground">{summaryLabel(k)}</div>
              <div className="mt-0.5 text-base font-semibold">
                <SignedMoney value={v} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Khối "sắp có" cho B03 / báo cáo not_available. */
function NotAvailableBlock({ title }: { title: string }) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center rounded-lg border border-dashed border-border px-6 py-12 text-center">
      <div className="mb-3 grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-7" aria-hidden>
        <Clock />
      </div>
      <p className="text-base font-semibold">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        Báo cáo này sắp có trong phiên bản tới. Vui lòng dùng các báo cáo khả dụng khác.
      </p>
    </div>
  );
}

/** ISO datetime → "HH:MM dd/MM/yyyy". */
function formatGeneratedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return formatDateVN(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm} ${formatDateVN(iso)}`;
}

export function ReportViewer({ entry, initialFilters, onFilterSaved }: ReportViewerProps) {
  const currentId = useCompanyStore((s) => s.currentId);

  const monthDefault = currentMonthRange();
  // State bộ lọc — khởi tạo từ initialFilters (viewer remount theo key khi mở lại).
  const [from, setFrom] = useState(initialFilters?.from ?? (entry.asOfOnly ? "" : monthDefault.from));
  const [to, setTo] = useState(initialFilters?.to ?? (entry.asOfOnly ? "" : monthDefault.to));
  const [asOf, setAsOf] = useState(initialFilters?.asOf ?? (entry.asOfOnly ? todayIso() : ""));
  const [account, setAccount] = useState<AccountLite | null>(initialFilters?.account ?? null);
  const [party, setParty] = useState<PartyLite | null>(initialFilters?.party ?? null);

  const needsAccount = !!entry.needsAccount;
  const accountId = account?.id ?? null;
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
      if (entry.needsParty && party) params.party = party.id;
      return api.get<ReportEnvelope>(`/reports/${entry.code}`, params);
    },
  });

  const data = query.data;
  const notAvailable = entry.disabled || !!data?.not_available;
  const hasData = !!data && !data.not_available && data.rows.length > 0;
  const errIsPerm = query.error instanceof ApiError && query.error.code === "PERMISSION_DENIED";
  const needAccountPrompt = needsAccount && !accountId;

  const state: ViewState = entry.disabled
    ? "success"
    : !currentId
      ? "loading"
      : needAccountPrompt
        ? "empty-new"
        : query.isLoading
          ? "loading"
          : query.isError
            ? errIsPerm ? "permission-denied" : "error"
            : data?.not_available
              ? "success"
              : !data || data.rows.length === 0
                ? "empty-new"
                : "success";

  /* ===== Hành động thanh header ===== */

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
              const cell = col.type === "currency" || col.type === "int" ? (typeof v === "number" ? v : "") : esc(v);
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

  const title = data?.title ?? entry.name;

  return (
    <div className="space-y-3">
      {/* Style @media print: chỉ in #print-area (doc 44 §I.3). */}
      <style>{`@media print {
        body * { visibility: hidden !important; }
        #print-area, #print-area * { visibility: visible !important; }
        #print-area { position: absolute; inset: 0; margin: 0; border: 0; }
      }`}</style>

      {/* Header: badge mã + tên + [Lưu bộ lọc · Xuất Excel · In · ↻] */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Badge variant="outline" className="shrink-0 font-mono text-xs tabular-nums">{entry.shortCode}</Badge>
          <h2 className="truncate text-base font-semibold sm:text-lg">{title}</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={saveCurrentFilter} disabled={entry.disabled}>
            <Save className="size-4" /> Lưu bộ lọc
          </Button>
          <Button variant="outline" size="sm" onClick={exportExcel} disabled={!hasData}>
            <Download className="size-4" /> Xuất Excel
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()} disabled={!hasData}>
            <Printer className="size-4" /> In
          </Button>
          <Button variant="outline" size="icon" onClick={() => void query.refetch()} aria-label="Tải lại" disabled={!ready}>
            <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} />
          </Button>
        </div>
      </div>

      {/* Filter bar chip-pill */}
      <div className="flex flex-wrap items-center gap-2">
        {entry.asOfOnly ? (
          <FilterChip label="Đến ngày" icon={<CalendarRange />} active={!!asOf} value={asOf ? formatDateVN(asOf) : "Hiện tại"}>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">Số dư đến ngày</label>
              <Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="w-44" />
            </div>
          </FilterChip>
        ) : (
          <FilterChip
            label="Kỳ"
            icon={<CalendarRange />}
            active={!!(from || to)}
            value={from || to ? `${from ? formatDateVN(from) : "…"} – ${to ? formatDateVN(to) : "…"}` : "Toàn bộ"}
          >
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Từ ngày</label>
                  <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Đến ngày</label>
                  <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const r = currentMonthRange();
                    setFrom(r.from);
                    setTo(r.to);
                  }}
                >
                  Tháng này
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFrom("");
                    setTo("");
                  }}
                >
                  Xoá kỳ
                </Button>
              </div>
            </div>
          </FilterChip>
        )}

        {needsAccount && (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Tài khoản</span>
            <LinkField<AccountLite>
              resource="accounts"
              value={accountId}
              onChange={(id, rec) => setAccount(id ? rec ?? null : null)}
              params={{ status: "active" }}
              seedRecords={account ? [account] : undefined}
              renderOption={renderAccountOption}
              placeholder="Chọn tài khoản…"
              searchPlaceholder="Tìm số hiệu / tên tài khoản…"
              emptyText="Không thấy tài khoản."
              allowCreate={false}
              createForm={() => <AccountFormDialog onSaved={() => {}} />}
              className="h-8 w-[240px] rounded-full text-xs"
            />
          </div>
        )}

        {entry.needsParty && (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Đối tượng</span>
            <LinkField<PartyLite>
              resource="parties"
              value={party?.id ?? null}
              onChange={(id, rec) => setParty(id ? rec ?? null : null)}
              seedRecords={party ? [party] : undefined}
              renderOption={renderPartyOption}
              placeholder="Tất cả đối tượng"
              searchPlaceholder="Tìm mã / tên đối tượng…"
              emptyText="Không thấy đối tượng."
              allowCreate={false}
              createForm={() => <PartyFormDialog onSaved={() => {}} />}
              className="h-8 w-[220px] rounded-full text-xs"
            />
          </div>
        )}

        {data?.meta?.generated_at && (
          <FilterChip
            label="Số liệu tính đến"
            icon={<Info />}
            value={formatGeneratedAt(data.meta.generated_at)}
            trailing={
              <button
                type="button"
                onClick={() => void query.refetch()}
                className="ml-0.5 rounded-full p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                aria-label="Tải lại"
              >
                <RefreshCw className={cn("size-3.5", query.isFetching && "animate-spin")} />
              </button>
            }
          />
        )}
      </div>

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle={needAccountPrompt ? "Chọn tài khoản để xem" : "Chưa có số liệu"}
        emptyDescription={
          needAccountPrompt
            ? "Báo cáo này cần chọn 1 tài khoản ở thanh lọc phía trên."
            : "Kỳ đã chọn chưa có số liệu để tổng hợp. Ghi sổ chứng từ rồi thử lại."
        }
      >
        {notAvailable ? (
          <NotAvailableBlock title={title} />
        ) : data ? (
          <div className="space-y-3">
            <div id="print-area" className="overflow-x-auto rounded-lg border border-border">
              {/* Tiêu đề chỉ hiện khi in (screen ẩn) — cho bản in đủ ngữ cảnh. */}
              <div className="hidden px-3 pt-3 text-base font-semibold print:block">{title}</div>
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    {data.columns.map((col, ci) => (
                      <TableHead
                        key={col.key}
                        className={cn(col.align === "right" && "text-right", ci === 0 && "min-w-[220px]")}
                      >
                        {col.label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.rows.map((row, ri) => {
                    const indent = typeof row._indent === "number" ? row._indent : 0;
                    return (
                      <TableRow key={ri} className={cn(row._bold && "bg-muted/20 font-semibold")}>
                        {data.columns.map((col, ci) => (
                          <TableCell
                            key={col.key}
                            className={cn(col.align === "right" ? "text-right" : "text-left")}
                            style={ci === 0 && indent ? { paddingLeft: indent * 16 + 8 } : undefined}
                          >
                            <ReportCell value={row[col.key]} type={col.type} />
                          </TableCell>
                        ))}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <SummaryFooter summary={data.summary} />
          </div>
        ) : null}
      </StateBlock>
    </div>
  );
}

/** Tóm tắt 1 dòng bộ lọc đã lưu (dùng ở tab "Đã lưu"). */
export function describeFilters(f: ReportFilters): ReactNode {
  const parts: string[] = [];
  if (f.asOf) parts.push(`Đến ${formatDateVN(f.asOf)}`);
  else if (f.from || f.to) parts.push(`${f.from ? formatDateVN(f.from) : "…"} – ${f.to ? formatDateVN(f.to) : "…"}`);
  if (f.account) parts.push(`TK ${f.account.account_number ?? f.account.account_code}`);
  if (f.party) parts.push(`ĐT ${f.party.code}`);
  return parts.length ? parts.join(" · ") : "Không có bộ lọc";
}
