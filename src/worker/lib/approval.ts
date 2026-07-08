/**
 * APPROVAL HELPERS — chuỗi cấp duyệt (approval_rules) dùng chung engine + route.
 * Nguồn: docs/design/45 §4 (approval workflow). Bất biến: amount so khớp = total_debit
 * (voucher đã cân Nợ=Có nên total_debit === total_credit khi post).
 */
import { all } from "./db";

export type ApprovalRuleRow = {
  id: string;
  company_id: string;
  voucher_type: string;
  level: number;
  min_amount: number;
  max_amount: number | null;
  required_role: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export const APPROVAL_RULE_COLS =
  "id, company_id, voucher_type, level, min_amount, max_amount, required_role, sort_order, created_at, updated_at";

/**
 * Chuỗi cấp duyệt áp cho (voucher_type, amount): rule có min_amount<=amount<=max_amount,
 * sắp theo level rồi sort_order. Rỗng = dưới ngưỡng, không cần duyệt.
 */
export async function resolveApprovalChain(
  db: D1Database,
  companyId: string,
  voucherType: string,
  amount: number,
): Promise<ApprovalRuleRow[]> {
  return all<ApprovalRuleRow>(
    db,
    `SELECT ${APPROVAL_RULE_COLS}
       FROM approval_rules
      WHERE company_id = ? AND voucher_type = ?
        AND min_amount <= ? AND (max_amount IS NULL OR max_amount >= ?)
      ORDER BY level ASC, sort_order ASC`,
    companyId, voucherType, amount, amount,
  );
}

/** Chứng từ (type, amount) có yêu cầu duyệt không (chuỗi cấp không rỗng). */
export async function approvalRequired(
  db: D1Database,
  companyId: string,
  voucherType: string,
  amount: number,
): Promise<boolean> {
  const chain = await resolveApprovalChain(db, companyId, voucherType, amount);
  return chain.length > 0;
}
