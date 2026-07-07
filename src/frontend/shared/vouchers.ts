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
  debit: number;
  credit: number;
  party_type: string | null;
  party_id: string | null;
  cost_center_id: string | null;
  description: string | null;
  line_no: number;
};

export type VoucherListResponse = {
  items: VoucherHeader[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
};

export type VoucherDetailResponse = { item: VoucherHeader; lines: VoucherLine[] };

/** Payload gửi khi tạo/sửa nháp (backend nhận voucher_date + description). */
export type VoucherWritePayload = {
  voucher_type: string;
  voucher_date: string;
  description: string | null;
  lines: Array<{
    account_id: string;
    debit: number;
    credit: number;
    description?: string | null;
  }>;
};

/** Chỉ sửa được khi còn nháp. */
export function isEditable(status: string | null | undefined): boolean {
  return status === "draft";
}
