/** Lỗi API có mã + HTTP status. Message người dùng lấy từ ERROR_MESSAGES (tiếng Việt). */
export class ApiError extends Error {
  code: string;
  status: number;
  details?: unknown;
  constructor(code: string, status = 400, message?: string, details?: unknown) {
    super(message ?? code);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** Map mã lỗi → thông báo tiếng Việt (không lộ chi tiết kỹ thuật ra UI). */
export const ERROR_MESSAGES: Record<string, string> = {
  // --- Auth / session ---
  UNAUTHENTICATED: "Vui lòng đăng nhập.",
  SESSION_EXPIRED: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.",
  INVALID_CREDENTIALS: "Email hoặc mật khẩu không đúng.",
  ACCOUNT_LOCKED: "Tài khoản đã bị khóa. Liên hệ quản trị viên.",
  ACCOUNT_INACTIVE: "Tài khoản chưa được kích hoạt.",
  // --- Quyền / phạm vi company ---
  FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
  PERMISSION_DENIED: "Bạn không có quyền thực hiện thao tác này.",
  X_COMPANY_ID_REQUIRED: "Thiếu header X-Company-Id (công ty đang làm việc).",
  COMPANY_FORBIDDEN: "Bạn không được phân quyền trên công ty này.",
  COMPANY_NOT_FOUND: "Không tìm thấy công ty.",
  // --- Chung ---
  NOT_FOUND: "Không tìm thấy dữ liệu.",
  VALIDATION_ERROR: "Dữ liệu nhập chưa hợp lệ, vui lòng kiểm tra lại.",
  BAD_REQUEST: "Yêu cầu không hợp lệ.",
  UNIQUE_CONFLICT: "Dữ liệu đã tồn tại (trùng lặp).",
  CONFLICT: "Thao tác xung đột với trạng thái hiện tại.",
  // --- Company / Account nghiệp vụ ---
  COMPANY_IN_USE: "Công ty còn phát sinh chứng từ/sổ cái, không thể xóa.",
  COMPANY_CODE_LOCKED: "Công ty đã phát sinh sổ cái — không được đổi mã.",
  ACCOUNT_NOT_FOUND: "Không tìm thấy tài khoản.",
  ACCOUNT_HAS_GL: "Tài khoản đã phát sinh sổ cái — không được đổi mã/số hiệu/loại.",
  ACCOUNT_IN_USE: "Tài khoản đã phát sinh sổ cái hoặc còn tài khoản con, không thể xóa.",
  ACCOUNT_PARENT_NOT_FOUND: "Tài khoản cha không tồn tại (hoặc khác công ty).",
  ACCOUNT_IS_GROUP: "Tài khoản tổng hợp (cấp cha) không được hạch toán trực tiếp.",
  ALREADY_SETUP: "Hệ thống đã được khởi tạo.",
  // --- Chứng từ / bút toán kép ---
  VOUCHER_NOT_FOUND: "Không tìm thấy chứng từ.",
  VOUCHER_NOT_DRAFT: "Chỉ sửa được chứng từ ở trạng thái nháp.",
  VOUCHER_ALREADY_POSTED: "Chứng từ đã ghi sổ (hoặc đã hủy), không thể ghi sổ lại.",
  VOUCHER_NOT_POSTED: "Chỉ hủy được chứng từ đã ghi sổ.",
  VOUCHER_NOT_BALANCED: "Chứng từ không cân: tổng Nợ phải bằng tổng Có và lớn hơn 0.",
  APPROVAL_REQUIRED: "Chứng từ cần được duyệt trước khi ghi sổ.",
  // --- Kỳ / niên độ / khóa sổ ---
  PERIOD_NOT_FOUND: "Không có kỳ kế toán chứa ngày hạch toán.",
  PERIOD_CLOSED: "Kỳ kế toán đã đóng, không thể ghi sổ/hủy chứng từ.",
  PERIOD_ALREADY_CLOSED: "Kỳ kế toán đã ở trạng thái đóng.",
  PERIOD_ALREADY_OPEN: "Kỳ kế toán đang mở, không cần mở lại.",
  FISCAL_YEAR_NOT_FOUND: "Không có niên độ kế toán chứa ngày hạch toán.",
  FISCAL_YEAR_CLOSED: "Niên độ kế toán đã đóng, không thể ghi sổ.",
  BOOKS_CLOSED: "Sổ đã khóa đến ngày này, không thể ghi sổ/hủy chứng từ.",
  CLOSING_DATE_BACKWARD: "Ngày khóa sổ chỉ được dời tiến, không lùi về trước ngày đã khóa.",
  MISSING_REASON: "Vui lòng nhập lý do.",
  // --- Đối tượng (KH/NCC/NV) ---
  PARTY_NOT_FOUND: "Không tìm thấy đối tượng.",
  PARTY_IN_USE: "Đối tượng đã phát sinh chứng từ, không thể xóa.",
  // --- Hóa đơn bán/mua + thuế GTGT ---
  INVOICE_NOT_FOUND: "Không tìm thấy hóa đơn.",
  INVOICE_NOT_DRAFT: "Chỉ sửa/xóa được hóa đơn ở trạng thái nháp.",
  INVOICE_ALREADY_POSTED: "Hóa đơn đã ghi sổ (hoặc đã hủy), không thể ghi sổ lại.",
  INVOICE_NOT_POSTED: "Chỉ hủy được hóa đơn đã ghi sổ.",
  CONTROL_ACCOUNT_NOT_FOUND: "Chưa có tài khoản công nợ (131/331) để hạch toán hóa đơn.",
  TAX_ACCOUNT_NOT_FOUND: "Chưa có tài khoản thuế GTGT (3331/133) để hạch toán.",
  NOTHING_TO_SETTLE: "Không có số thuế GTGT để kết chuyển kỳ này.",
  PAYMENT_EXCEEDS_REMAINING: "Số thu/chi vượt quá số còn phải thanh toán của hóa đơn.",
  // --- CCDC / chi phí trả trước (242) ---
  PREPAID_NOT_FOUND: "Không tìm thấy CCDC / chi phí trả trước.",
  PREPAID_NOT_ACTIVE: "Thẻ đã phân bổ xong hoặc đã hủy.",
  PREPAID_FULLY_ALLOCATED: "Đã phân bổ hết các kỳ.",
  PREPAID_ACCOUNT_NOT_FOUND: "Chưa có tài khoản 242 (chi phí trả trước).",
  // --- Tài sản cố định (211/214) ---
  ASSET_NOT_FOUND: "Không tìm thấy tài sản cố định.",
  ASSET_NOT_ACTIVE: "TSCĐ đã khấu hao xong hoặc đã thanh lý.",
  ASSET_FULLY_DEPRECIATED: "Tài sản đã khấu hao hết.",
  ASSET_ACCOUNT_NOT_FOUND: "Chưa có tài khoản 211 / 214 để hạch toán TSCĐ.",
  // --- Kho (156/632) ---
  ITEM_NOT_FOUND: "Không tìm thấy hàng hóa / vật tư.",
  INSUFFICIENT_STOCK: "Tồn kho không đủ để xuất.",
  INVENTORY_ACCOUNT_NOT_FOUND: "Chưa có tài khoản kho (156/152) hoặc giá vốn (632).",
  // --- Tạm ứng nhân viên (141) ---
  ADVANCE_NOT_FOUND: "Không tìm thấy phiếu tạm ứng.",
  ADVANCE_NOT_OUTSTANDING: "Phiếu tạm ứng đã tất toán hoặc đã hủy.",
  ADVANCE_OVER_SETTLE: "Số quyết toán vượt quá số dư tạm ứng còn lại.",
  ADVANCE_ACCOUNT_NOT_FOUND: "Chưa có tài khoản 141 (tạm ứng).",
  // --- Bảng lương (payroll) ---
  PAYROLL_NOT_FOUND: "Không tìm thấy kỳ lương.",
  PAYROLL_NOT_DRAFT: "Kỳ lương đã ghi sổ, không thể sửa.",
  PAYROLL_ALREADY_POSTED: "Kỳ lương đã ghi sổ (hoặc đã hủy).",
  PAYROLL_EMPTY: "Bảng lương chưa có dòng nào.",
  PAYROLL_ACCOUNT_NOT_FOUND: "Chưa có tài khoản 642/334 để hạch toán lương.",
  // --- Giá thành (154) ---
  ORDER_NOT_FOUND: "Không tìm thấy lệnh sản xuất.",
  ORDER_NOT_OPEN: "Lệnh sản xuất đã hoàn thành hoặc đã hủy.",
  ORDER_NO_COST: "Lệnh chưa tập hợp chi phí nào để tính giá thành.",
  // --- Kết chuyển lãi lỗ (period allocation) ---
  TARGET_ACCOUNT_NOT_FOUND: "Không tìm thấy tài khoản kết chuyển (911/4212) để hạch toán.",
  PERIOD_ALREADY_ALLOCATED: "Kỳ này đã kết chuyển lãi lỗ (đã có chứng từ PA ghi sổ).",
  // --- Duyệt chứng từ ---
  NOT_PENDING: "Chứng từ không ở trạng thái chờ duyệt.",
  APPROVAL_ROLE_MISMATCH: "Bạn không phải người duyệt của cấp hiện hành.",
  APPROVAL_RULE_NOT_FOUND: "Không tìm thấy quy tắc duyệt.",
  CANCEL_LIMIT_EXCEEDED: "Chứng từ vượt hạn mức hủy của bạn — cần Kế toán trưởng hủy.",
  SEQUENCE_CONFLICT: "Không cấp được số chứng từ do trùng lặp, vui lòng thử lại.",
  IMPORT_VALIDATION_FAILED: "Dữ liệu nhập khẩu có lỗi, vui lòng kiểm tra lại.",
  // --- Báo cáo ---
  REPORT_CODE_INVALID: "Mã báo cáo không hợp lệ.",
  INTERNAL: "Đã có lỗi xảy ra, vui lòng thử lại.",
};

export function messageFor(code: string, fallback?: string): string {
  return ERROR_MESSAGES[code] ?? fallback ?? ERROR_MESSAGES.INTERNAL;
}
