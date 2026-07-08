/** Kiểu dữ liệu chứng từ dùng chung cho màn danh sách + form (khớp backend). */

/** Header chứng từ (GET /vouchers items[] và GET /vouchers/:id .item). */
export type VoucherHeader = {
  id: string;
  company_id: string;
  voucher_type: string;
  voucher_no: string | null;
  posting_date: string;
  fiscal_year_id: string | null;
  period_id: string | null;
  status: string; // draft | pending_approval | approved | posted | cancelled
  party_type: string | null;
  party_id: string | null;
  total_debit: number;
  total_credit: number;
  amount_in_words: string | null;
  is_reversal: number;
  reversed_voucher_id: string | null;
  cancel_reason: string | null;
  remarks: string | null;
  created_by: string | null;
  posted_by: string | null;
  posted_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Dòng hạch toán (GET /vouchers/:id .lines[]). */
export type VoucherLine = {
  id: string;
  voucher_id: string;
  account_id: string;
  /** Số hiệu / tên TK server trả kèm (để suy loại đối tượng + hiển thị nhanh). */
  account_number?: string | null;
  account_name?: string | null;
  debit: number;
  credit: number;
  party_type: string | null;
  party_id: string | null;
  cost_center_id: string | null;
  description: string | null;
  line_no: number;
};

/** 1 lượt duyệt/từ chối (GET /vouchers/:id .approvals[]). */
export type VoucherApproval = {
  level: number;
  approver_role: string;
  approver_user_id: string;
  action: string; // approve | reject
  acted_at: string;
  note: string | null;
};

export type VoucherListResponse = {
  items: VoucherHeader[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
};

export type VoucherDetailResponse = {
  item: VoucherHeader;
  lines: VoucherLine[];
  /** Lịch sử duyệt đa cấp (nếu backend trả). */
  approvals?: VoucherApproval[];
  /** Chứng từ nằm trong kỳ đã khóa sổ (khóa mềm — chỉ xem). */
  is_locked?: boolean;
};

/** Payload gửi khi tạo/sửa nháp (backend nhận voucher_date + description + đối tượng). */
export type VoucherWritePayload = {
  voucher_type: string;
  voucher_date: string;
  description: string | null;
  /** Đối tượng công nợ cấp header (khớp POST /vouchers). */
  party_type?: string | null;
  party_id?: string | null;
  lines: Array<{
    account_id: string;
    debit: number;
    credit: number;
    /** Đối tượng cấp dòng (tự gắn theo tiền tố TK 131/331/141/334). */
    party_type?: string | null;
    party_id?: string | null;
    description?: string | null;
  }>;
};

/** Chỉ sửa được khi còn nháp. */
export function isEditable(status: string | null | undefined): boolean {
  return status === "draft";
}

/**
 * Suy loại đối tượng công nợ theo tiền tố số hiệu TK (doc 44 §D.7):
 * 131 → khách hàng, 331 → nhà cung cấp, 141/334 → nhân viên.
 * Tài khoản khác → null (dòng không cần gắn đối tượng).
 */
export function partyTypeForAccount(
  accountNumber: string | null | undefined,
): "customer" | "supplier" | "employee" | null {
  const n = (accountNumber ?? "").trim();
  if (n.startsWith("131")) return "customer";
  if (n.startsWith("331")) return "supplier";
  if (n.startsWith("141") || n.startsWith("334")) return "employee";
  return null;
}
