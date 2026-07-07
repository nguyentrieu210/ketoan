/** Nhãn tiếng Việt cho loại tài khoản / root type (doc 44 §C.3). */
export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  asset: "Tài sản",
  liability: "Nợ phải trả",
  equity: "Vốn chủ sở hữu",
  income: "Doanh thu",
  expense: "Chi phí",
};

export const ROOT_TYPE_LABELS: Record<string, string> = {
  Asset: "Tài sản",
  Liability: "Nợ phải trả",
  Equity: "Vốn chủ sở hữu",
  Income: "Doanh thu",
  Expense: "Chi phí",
};

export function accountTypeLabel(accountType: string | null, rootType: string | null): string {
  if (accountType && ACCOUNT_TYPE_LABELS[accountType]) return ACCOUNT_TYPE_LABELS[accountType];
  if (rootType && ROOT_TYPE_LABELS[rootType]) return ROOT_TYPE_LABELS[rootType];
  return "—";
}

/** Tông màu badge theo root type (dùng lớp text/nền). */
export function rootTypeTone(rootType: string | null): string {
  switch (rootType) {
    case "Asset": return "border-transparent bg-primary/10 text-primary";
    case "Liability": return "border-transparent bg-warning/15 text-warning";
    case "Equity": return "border-transparent bg-locked/15 text-locked";
    case "Income": return "border-transparent bg-success/12 text-success";
    case "Expense": return "border-transparent bg-danger/12 text-danger";
    default: return "border-transparent bg-muted text-muted-foreground";
  }
}

/* ===========================================================================
 * TIỀN — INTEGER đồng (doc 44 §0: tabular-nums, phân cách nghìn, không float).
 * ========================================================================= */

/** Số nguyên đồng → chuỗi phân cách nghìn kiểu VN ("1.234.567"). 0 → "0". */
export function formatMoney(n: number | null | undefined): string {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) : 0;
  return v.toLocaleString("vi-VN");
}

/** Như formatMoney nhưng 0/null → "" (dùng cho ô nhập, để placeholder hiện ra). */
export function formatMoneyInput(n: number | null | undefined): string {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) : 0;
  return v === 0 ? "" : v.toLocaleString("vi-VN");
}

/** Chuỗi người dùng gõ (có dấu chấm/phẩy/khoảng trắng) → số nguyên đồng ≥ 0. */
export function parseMoney(s: string): number {
  const digits = String(s ?? "").replace(/[^\d]/g, "");
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

/* ===========================================================================
 * NGÀY — lưu ISO (yyyy-mm-dd), hiển thị dd/MM/yyyy (doc 44 §0).
 * ========================================================================= */

/** ISO date/datetime → dd/MM/yyyy. Rỗng/null → "—". */
export function formatDateVN(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = iso.slice(0, 10);
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
}

/** Hôm nay dạng yyyy-mm-dd theo giờ máy (mặc định cho ngày chứng từ mới). */
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ===========================================================================
 * CHỨNG TỪ — loại / trạng thái (doc 44 §0 + §D). Backend enum:
 *   voucher_type: JV|RV|PV|SI|PI|PA|REV · status: draft|pending_approval|
 *   approved|posted|cancelled.
 * ========================================================================= */

export const VOUCHER_TYPE_LABELS: Record<string, string> = {
  RV: "Phiếu thu",
  PV: "Phiếu chi",
  JV: "Chứng từ chung",
  SI: "Hóa đơn bán",
  PI: "Hóa đơn mua",
  PA: "Kết chuyển",
  REV: "Bút toán đảo",
};

/** 3 loại lập tay ở core (doc 44 §D.5): Phiếu thu / Phiếu chi / Chứng từ chung. */
export const VOUCHER_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "RV", label: "Phiếu thu" },
  { value: "PV", label: "Phiếu chi" },
  { value: "JV", label: "Chứng từ chung" },
];

export function voucherTypeLabel(type: string | null | undefined): string {
  return (type && VOUCHER_TYPE_LABELS[type]) || type || "—";
}

export const VOUCHER_STATUS_LABELS: Record<string, string> = {
  draft: "Nháp",
  pending_approval: "Chờ duyệt",
  approved: "Đã duyệt",
  posted: "Đã ghi sổ",
  cancelled: "Đã hủy",
};

export const VOUCHER_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "draft", label: "Nháp" },
  { value: "pending_approval", label: "Chờ duyệt" },
  { value: "approved", label: "Đã duyệt" },
  { value: "posted", label: "Đã ghi sổ" },
  { value: "cancelled", label: "Đã hủy" },
];

export function voucherStatusLabel(status: string | null | undefined): string {
  return (status && VOUCHER_STATUS_LABELS[status]) || status || "—";
}

/** Tông màu (nền + chữ) cho pill trạng thái chứng từ. */
export function voucherStatusTone(status: string | null | undefined): string {
  switch (status) {
    case "draft": return "bg-muted text-muted-foreground";
    case "pending_approval": return "bg-warning/15 text-warning";
    case "approved": return "bg-primary/12 text-primary";
    case "posted": return "bg-success/12 text-success";
    case "cancelled": return "bg-danger/12 text-danger";
    default: return "bg-muted text-muted-foreground";
  }
}

/* ===========================================================================
 * LỖI CHỨNG TỪ — map code (từ ApiError.code) → tiếng Việt (doc 44 §D.5).
 * ========================================================================= */

export const VOUCHER_ERROR_MESSAGES: Record<string, string> = {
  VOUCHER_NOT_BALANCED: "Chứng từ không cân: tổng Nợ phải bằng tổng Có và lớn hơn 0.",
  VOUCHER_NOT_DRAFT: "Chỉ sửa được chứng từ ở trạng thái nháp.",
  VOUCHER_ALREADY_POSTED: "Chứng từ đã ghi sổ (hoặc đã hủy), không thể ghi sổ lại.",
  VOUCHER_NOT_POSTED: "Chỉ hủy được chứng từ đã ghi sổ.",
  APPROVAL_REQUIRED: "Chứng từ cần được duyệt trước khi ghi sổ (duyệt đa cấp ở phase sau).",
  PERIOD_NOT_FOUND: "Không có kỳ kế toán chứa ngày hạch toán này.",
  PERIOD_CLOSED: "Kỳ kế toán đã đóng, không thể ghi sổ / hủy.",
  FISCAL_YEAR_NOT_FOUND: "Không có niên độ kế toán chứa ngày hạch toán này.",
  FISCAL_YEAR_CLOSED: "Niên độ kế toán đã đóng, không thể ghi sổ.",
  BOOKS_CLOSED: "Sổ đã khóa đến ngày này, không thể ghi sổ / hủy.",
  ACCOUNT_IS_GROUP: "Có dòng chọn tài khoản tổng hợp (cấp cha) — không được hạch toán trực tiếp.",
  ACCOUNT_INACTIVE: "Có dòng chọn tài khoản đang ngừng hoạt động.",
  ACCOUNT_NOT_FOUND: "Có dòng chọn tài khoản không hợp lệ.",
  MISSING_REASON: "Vui lòng nhập lý do.",
};

/** Lấy thông điệp tiếng Việt cho lỗi thao tác chứng từ (fallback message của lỗi). */
export function voucherErrorMessage(err: unknown, fallback = "Đã xảy ra lỗi. Vui lòng thử lại."): string {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code ?? "");
    if (VOUCHER_ERROR_MESSAGES[code]) return VOUCHER_ERROR_MESSAGES[code];
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/* ===========================================================================
 * ĐỌC SỐ THÀNH CHỮ — port client của worker/lib/money.ts (footer "Bằng chữ").
 * ========================================================================= */

const _ONES = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
const _SCALES = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ", "tỷ tỷ"];

function _readThree(n: number, full: boolean): string {
  const tram = Math.floor(n / 100);
  const chuc = Math.floor((n % 100) / 10);
  const donvi = n % 10;
  const parts: string[] = [];
  if (tram > 0 || full) parts.push(_ONES[tram], "trăm");
  if (chuc === 0) {
    if (donvi > 0 && (tram > 0 || full)) parts.push("lẻ");
    if (donvi > 0) parts.push(_ONES[donvi]);
  } else if (chuc === 1) {
    parts.push("mười");
    if (donvi === 5) parts.push("lăm");
    else if (donvi > 0) parts.push(_ONES[donvi]);
  } else {
    parts.push(_ONES[chuc], "mươi");
    if (donvi === 1) parts.push("mốt");
    else if (donvi === 5) parts.push("lăm");
    else if (donvi > 0) parts.push(_ONES[donvi]);
  }
  return parts.join(" ");
}

/** Số nguyên đồng → chữ tiếng Việt, hoa chữ đầu, kết "đồng". 0 → "Không đồng". */
export function amountInWordsVN(amount: number): string {
  if (!Number.isFinite(amount)) return "";
  let n = Math.trunc(Math.abs(amount));
  if (n === 0) return "Không đồng";
  const groups: number[] = [];
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }
  const highest = groups.length - 1;
  const parts: string[] = [];
  for (let i = highest; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    parts.push(_readThree(g, i !== highest));
    if (_SCALES[i]) parts.push(_SCALES[i]);
  }
  let s = parts.join(" ").replace(/\s+/g, " ").trim();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return `${amount < 0 ? "Âm " : ""}${s} đồng`;
}

/** Bỏ dấu tiếng Việt (tìm không dấu trong account picker / cmdk). */
export function deburr(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}
