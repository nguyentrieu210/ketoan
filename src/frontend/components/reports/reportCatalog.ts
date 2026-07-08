import type { AccountLite } from "@/components/forms/AccountFormDialog";
import type { PartyLite } from "@/components/forms/PartyFormDialog";

/* ---------------------------------------------------------------------------
 * Catalog + kiểu dữ liệu cho Trung tâm báo cáo (doc 44 §I.1–I.3).
 * Mọi báo cáo chạy qua 1 Report Viewer generic → GET /reports/:code trả envelope
 * chuẩn { code, title, columns, rows, summary, meta }. Catalog chỉ mô tả entry
 * (mã, tên, nhóm, filter cần thiết); viewer tham số hoá phủ mọi mẫu.
 * ------------------------------------------------------------------------- */

/** 1 mục trong danh mục báo cáo (cột trái). `code` = mã REST /reports/:code. */
export type ReportEntry = {
  /** Khoá catalog DUY NHẤT (deep-link ?sel=, yêu thích, active). Nhiều entry có thể chung `code`. */
  id: string;
  /** Mã báo cáo REST cho GET /reports/:code (GL, TRIAL_BALANCE, B01, B02, B03). */
  code: string;
  /** Mã hiển thị kiểu MISA trên badge (S03, S06, B01…). */
  shortCode: string;
  name: string;
  group: string;
  /** Cần chọn tài khoản (GL, sổ chi tiết). */
  needsAccount?: boolean;
  /** Dùng "Đến ngày" (as_of) thay cho khoảng kỳ (from→to) — vd B01 CĐKT. */
  asOfOnly?: boolean;
  /** Cho lọc theo đối tượng (party). */
  needsParty?: boolean;
  /** Chưa có backend → hiển thị badge "sắp có" + disable. */
  disabled?: boolean;
  /** Ghi chú ngắn dưới tên (tuỳ chọn). */
  hint?: string;
};

/** Thứ tự nhóm cố định (nhóm "Yêu thích" luôn chèn đầu khi có). */
export const REPORT_GROUP_ORDER = ["Sổ kế toán", "Bảng cân đối phát sinh", "Báo cáo tài chính"] as const;

export const FAVORITES_GROUP = "Yêu thích";

/** Catalog core (doc 44 §I.2). */
export const REPORT_CATALOG: ReportEntry[] = [
  // --- Sổ kế toán ---
  { id: "GL", code: "GL", shortCode: "S03", name: "Sổ cái", group: "Sổ kế toán", needsAccount: true, hint: "Phát sinh + số dư luỹ kế 1 tài khoản" },
  { id: "NHAT_KY_CHUNG", code: "GL", shortCode: "S03a", name: "Nhật ký chung", group: "Sổ kế toán", needsAccount: true, hint: "Sổ cái theo trình tự thời gian" },
  { id: "SO_CHI_TIET_TK", code: "GL", shortCode: "S38", name: "Sổ chi tiết tài khoản", group: "Sổ kế toán", needsAccount: true, needsParty: true, hint: "Chi tiết theo tài khoản + đối tượng" },

  // --- Bảng cân đối phát sinh ---
  { id: "TRIAL_BALANCE", code: "TRIAL_BALANCE", shortCode: "S06", name: "Bảng cân đối tài khoản", group: "Bảng cân đối phát sinh", hint: "Dư đầu · phát sinh · dư cuối, kiểm Nợ = Có" },

  // --- Báo cáo tài chính (BCTC) ---
  { id: "B01", code: "B01", shortCode: "B01", name: "Bảng cân đối kế toán", group: "Báo cáo tài chính", asOfOnly: true, hint: "B01-DN — số dư đến ngày" },
  { id: "B02", code: "B02", shortCode: "B02", name: "Báo cáo kết quả kinh doanh", group: "Báo cáo tài chính", hint: "B02-DN — doanh thu − chi phí" },
  { id: "B03", code: "B03", shortCode: "B03", name: "Báo cáo lưu chuyển tiền tệ", group: "Báo cáo tài chính", hint: "B03-DN — trực tiếp, phân loại theo TK đối ứng" },
  { id: "B09", code: "B09", shortCode: "B09", name: "Thuyết minh báo cáo tài chính", group: "Báo cáo tài chính", hint: "B09-DN — thông tin bổ sung số liệu từ sổ cái" },
];

/** Entry Sổ cái (dùng cho SoCaiPage — cùng viewer generic, preset code=GL). */
export const GL_ENTRY: ReportEntry = REPORT_CATALOG.find((r) => r.id === "GL")!;

export function findEntry(id: string | null | undefined): ReportEntry | undefined {
  return id ? REPORT_CATALOG.find((r) => r.id === id) : undefined;
}

/* ===== Envelope generic /reports/:code (khớp worker/routes/reports.ts) ===== */

export type ReportColType = "text" | "currency" | "int" | "percent";
export type ReportColumn = {
  key: string;
  label: string;
  type: ReportColType;
  align: "left" | "right";
  indent?: number;
};
export type ReportRow = Record<string, unknown> & { _indent?: number; _bold?: boolean };
export type ReportEnvelope = {
  code: string;
  title: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  summary?: Record<string, unknown>;
  meta?: {
    company_id?: string;
    as_of?: string | null;
    from?: string | null;
    to?: string | null;
    generated_at?: string;
    [k: string]: unknown;
  };
  /** B03 (LCTT) chưa có template → không khả dụng. */
  not_available?: boolean;
};

/* ===== Bộ lọc của 1 lần xem (viewer state serialize được) ===== */

export type ReportFilters = {
  from?: string;
  to?: string;
  asOf?: string;
  account?: AccountLite | null;
  party?: PartyLite | null;
};

/** Bộ lọc đã lưu (tab "Đã lưu", localStorage). */
export type SavedFilter = {
  id: string;
  entryId: string;
  code: string;
  name: string;
  filters: ReportFilters;
  savedAt: string;
};

/* ===========================================================================
 * localStorage: Yêu thích (⭐) + Bộ lọc đã lưu. Bọc try/catch cho an toàn.
 * ========================================================================= */

const FAV_KEY = "kt_report_favorites";
const SAVED_KEY = "kt_report_saved";

export function loadFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveFavorites(ids: string[]): void {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

/** Bật/tắt yêu thích 1 entry → trả danh sách mới. */
export function toggleFavorite(ids: string[], id: string): string[] {
  const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
  saveFavorites(next);
  return next;
}

export function loadSavedFilters(): SavedFilter[] {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(arr) ? (arr as SavedFilter[]) : [];
  } catch {
    return [];
  }
}

export function persistSavedFilters(list: SavedFilter[]): void {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

export function addSavedFilter(list: SavedFilter[], rec: SavedFilter): SavedFilter[] {
  const next = [rec, ...list];
  persistSavedFilters(next);
  return next;
}

export function removeSavedFilter(list: SavedFilter[], id: string): SavedFilter[] {
  const next = list.filter((x) => x.id !== id);
  persistSavedFilters(next);
  return next;
}
