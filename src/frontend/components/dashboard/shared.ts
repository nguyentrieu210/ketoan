/* ============================================================================
 * Dashboard "Tổng quan" — kiểu dữ liệu API + tiện ích kỳ + màu biểu đồ (doc 44 §B.1).
 * Backend: GET /api/dashboard/{kpis,revenue-expense-series,breakdown,aging,setup-checklist}.
 * Tiền = INTEGER đồng. Màu biểu đồ lấy từ CSS token (hsl(var(--x))) → dark-mode tự khớp.
 * ========================================================================== */

/* ---- Hợp đồng dữ liệu (khớp response worker/routes/dashboard.ts) ---------- */
/** 1 KPI: giá trị as-of + biến động tháng/tháng + spark 12 điểm số dư. */
export type KpiTrend = { value: number; delta_pct: number | null; spark: number[] };

export type KpisResp = {
  cash: KpiTrend;
  receivable: KpiTrend;
  payable: KpiTrend;
  inventory: KpiTrend;
  meta: {
    customers_owing: number;
    suppliers_owing: number;
    item_count: number;
    warehouse_count: number;
    cash_note: string;
    inventory_note: string;
  };
};

export type SeriesPoint = { month: string; revenue: number; expense: number; profit: number };
export type SeriesResp = { items: SeriesPoint[] };

export type BreakdownItem = { account_number: string | null; account_name: string; amount: number };
export type BreakdownResp = { revenue: BreakdownItem[]; expense: BreakdownItem[] };

export type AgingBucket = { label: string; amount: number };
export type AgingResp = { buckets: AgingBucket[] };

export type ChecklistItem = { key: string; label: string; done: boolean };
export type ChecklistResp = { items: ChecklistItem[]; done: number; total: number };

/* ---- Kỳ số liệu (segmented control) -------------------------------------- */
export type PeriodKind = "month" | "quarter" | "year" | "custom";
export type PeriodState = { kind: PeriodKind; from: string; to: string };

export const PERIOD_TABS: { value: PeriodKind; label: string }[] = [
  { value: "month", label: "Tháng này" },
  { value: "quarter", label: "Quý này" },
  { value: "year", label: "Năm nay" },
  { value: "custom", label: "Tùy chọn" },
];

/** Date → 'YYYY-MM-DD' theo lịch địa phương. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Khoảng ngày {from,to} cho kỳ 'month'|'quarter'|'year' quanh ngày mốc. */
export function rangeForKind(kind: Exclude<PeriodKind, "custom">, today = new Date()): { from: string; to: string } {
  const y = today.getFullYear();
  const m = today.getMonth();
  if (kind === "year") return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (kind === "quarter") {
    const q = Math.floor(m / 3);
    return { from: isoDate(new Date(y, q * 3, 1)), to: isoDate(new Date(y, q * 3 + 3, 0)) };
  }
  // month
  return { from: isoDate(new Date(y, m, 1)), to: isoDate(new Date(y, m + 1, 0)) };
}

/** Trạng thái kỳ mặc định = tháng hiện tại. */
export function defaultPeriod(): PeriodState {
  const r = rangeForKind("month");
  return { kind: "month", from: r.from, to: r.to };
}

/** Khóa duy nhất của kỳ (dùng cho queryKey — đổi kỳ reload mọi block). */
export function periodKey(p: PeriodState): string {
  return `${p.kind}:${p.from}:${p.to}`;
}

/* ---- Định dạng nhãn tháng / số triệu (trục biểu đồ) ----------------------- */
/** "2026-01" → "T1". Fallback: 3 ký tự cuối. */
export function monthLabel(m: string): string {
  const s = String(m ?? "");
  const mm = s.includes("-") ? s.split("-")[1] : s;
  const n = parseInt(mm, 10);
  return Number.isFinite(n) && n >= 1 && n <= 12 ? `T${n}` : s.slice(-3);
}

export const MILLION = 1_000_000;

/** Số triệu → chuỗi VN gọn cho trục Y. */
export function fmtTrieu(v: number): string {
  return Math.round(v).toLocaleString("vi-VN");
}

/* ---- Bảng màu biểu đồ tròn (token CSS → dark-mode tự khớp) ---------------- */
export const SLICE_COLORS = [
  "hsl(var(--primary))",
  "hsl(var(--success))",
  "hsl(var(--warning))",
  "hsl(var(--info))",
  "hsl(var(--locked))",
  "hsl(var(--danger))",
  "hsl(var(--primary) / 0.55)",
  "hsl(var(--success) / 0.55)",
];

/** Màu 4 bucket tuổi nợ: mới → xanh, càng cũ càng nóng (đỏ). */
export const AGING_COLORS = [
  "hsl(var(--success))",
  "hsl(var(--primary))",
  "hsl(var(--warning))",
  "hsl(var(--danger))",
];
