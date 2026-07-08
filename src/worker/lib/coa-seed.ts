/**
 * COA SEED — hệ thống tài khoản TT99 lõi (is_group=0, hạch toán trực tiếp).
 * Dùng khi tạo company mới (?seed_coa=true) + seed demo (setup). KHÔNG phải bản
 * đầy đủ 184 TK Phụ lục II — là bộ lõi đủ để chạy ledger + BCTC B01/B02; kế toán
 * trưởng bổ sung/xác nhận số hiệu đầy đủ khi triển khai thật (doc 45 §Ghi chú cột treo).
 */
import { genId } from "./id";

export type CoaSeedItem = {
  code: string;
  number: string;
  name: string;
  type: "asset" | "liability" | "equity" | "income" | "expense" | null;
  root: "Asset" | "Liability" | "Equity" | "Income" | "Expense" | null;
};

export const COA_SEED: CoaSeedItem[] = [
  // Loại 1 — Tài sản ngắn hạn
  { code: "111", number: "111", name: "Tiền mặt", type: "asset", root: "Asset" },
  { code: "112", number: "112", name: "Tiền gửi ngân hàng", type: "asset", root: "Asset" },
  { code: "131", number: "131", name: "Phải thu của khách hàng", type: "asset", root: "Asset" },
  { code: "133", number: "133", name: "Thuế GTGT được khấu trừ", type: "asset", root: "Asset" },
  { code: "141", number: "141", name: "Tạm ứng", type: "asset", root: "Asset" },
  { code: "152", number: "152", name: "Nguyên liệu, vật liệu", type: "asset", root: "Asset" },
  { code: "153", number: "153", name: "Công cụ, dụng cụ", type: "asset", root: "Asset" },
  { code: "156", number: "156", name: "Hàng hóa", type: "asset", root: "Asset" },
  { code: "242", number: "242", name: "Chi phí trả trước", type: "asset", root: "Asset" },
  // Loại 2 — Tài sản dài hạn
  { code: "211", number: "211", name: "Tài sản cố định hữu hình", type: "asset", root: "Asset" },
  { code: "214", number: "214", name: "Hao mòn tài sản cố định", type: "asset", root: "Asset" },
  // Loại 3 — Nợ phải trả
  { code: "331", number: "331", name: "Phải trả cho người bán", type: "liability", root: "Liability" },
  { code: "3331", number: "3331", name: "Thuế GTGT phải nộp", type: "liability", root: "Liability" },
  { code: "3334", number: "3334", name: "Thuế thu nhập doanh nghiệp", type: "liability", root: "Liability" },
  { code: "334", number: "334", name: "Phải trả người lao động", type: "liability", root: "Liability" },
  { code: "338", number: "338", name: "Phải trả, phải nộp khác", type: "liability", root: "Liability" },
  { code: "341", number: "341", name: "Vay và nợ thuê tài chính", type: "liability", root: "Liability" },
  // Loại 4 — Vốn chủ sở hữu
  { code: "411", number: "411", name: "Vốn đầu tư của chủ sở hữu", type: "equity", root: "Equity" },
  { code: "421", number: "421", name: "Lợi nhuận sau thuế chưa phân phối", type: "equity", root: "Equity" },
  { code: "4212", number: "4212", name: "LNST chưa phân phối năm nay", type: "equity", root: "Equity" },
  // Loại 5 — Doanh thu
  { code: "511", number: "511", name: "Doanh thu bán hàng và cung cấp dịch vụ", type: "income", root: "Income" },
  { code: "515", number: "515", name: "Doanh thu hoạt động tài chính", type: "income", root: "Income" },
  // Loại 6 — Chi phí sản xuất kinh doanh
  { code: "632", number: "632", name: "Giá vốn hàng bán", type: "expense", root: "Expense" },
  { code: "635", number: "635", name: "Chi phí tài chính", type: "expense", root: "Expense" },
  { code: "642", number: "642", name: "Chi phí quản lý kinh doanh", type: "expense", root: "Expense" },
  // Loại 7/8 — Thu nhập / chi phí khác
  { code: "711", number: "711", name: "Thu nhập khác", type: "income", root: "Income" },
  { code: "811", number: "811", name: "Chi phí khác", type: "expense", root: "Expense" },
  { code: "821", number: "821", name: "Chi phí thuế thu nhập doanh nghiệp", type: "expense", root: "Expense" },
  // Loại 9 — Xác định kết quả kinh doanh
  { code: "911", number: "911", name: "Xác định kết quả kinh doanh", type: null, root: null },
];

/** Dựng statements INSERT COA cho 1 company (dùng chung 1 D1 batch). */
export function buildCoaSeedStmts(db: D1Database, companyId: string, now: string): D1PreparedStatement[] {
  return COA_SEED.map((a) =>
    db
      .prepare(
        `INSERT INTO accounts
           (id, company_id, account_code, account_number, account_name, account_type, root_type,
            parent_account_id, is_group, currency, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?, NULL, 0, 'VND', 'active', ?, ?)`,
      )
      .bind(genId("acc"), companyId, a.code, a.number, a.name, a.type, a.root, now, now),
  );
}
