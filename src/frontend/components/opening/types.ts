/**
 * Kiểu dữ liệu Số dư đầu kỳ (doc 44 §H.1) — khớp contract REST /opening.
 * GET /opening/status trả tiến độ + cân đối + các nhóm TK theo tiền tố.
 */

/** Khóa nhóm TK cố định do backend gom theo tiền tố số hiệu (doc 45 §9.1). */
export type OpeningGroupKey = "cash" | "bank" | "receivable_131" | "payable_331" | "other";

/** 1 nhóm TK trong bảng khai trình (GET /opening/status .groups[]). */
export type OpeningGroup = {
  key: OpeningGroupKey;
  label: string;
  status: "done" | "empty";
  party_count: number;
  net_balance: number;
};

/** Trạng thái tổng thể số dư đầu kỳ (GET /opening/status). */
export type OpeningStatus = {
  total_debit: number;
  total_credit: number;
  balanced: boolean;
  groups: OpeningGroup[];
};
