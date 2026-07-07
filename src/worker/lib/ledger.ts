/**
 * LEDGER HELPERS — số dư / phát sinh suy diễn từ general_ledger_entries.
 * Bất biến (doc 45 Mục 2 & 6): KHÔNG có cột số dư tĩnh trên accounts; mọi số
 * dư tính lúc query từ GL, LUÔN kèm company_id. Tiền INTEGER (đồng VND).
 *
 * Nhận diện "TK kết chuyển 911" theo account_number tiền tố '911' của company
 * (doc 45 Mục 5.4). Các báo cáo lãi lỗ / kết chuyển LOẠI TRỪ mọi chứng từ có ít
 * nhất 1 dòng chạm 911 để tránh cộng trùng lần kết chuyển trước.
 */
import { one, all } from "./db";

/** Subquery: voucher_id của mọi chứng từ có ít nhất 1 dòng GL chạm TK 911. Bind 1 lần company_id. */
export const TOUCHES_911_SUBQUERY = `
  SELECT DISTINCT gl.voucher_id
    FROM general_ledger_entries gl
    JOIN accounts aa ON aa.id = gl.account_id
   WHERE gl.company_id = ? AND aa.account_number LIKE '911%'`;

/** Dựng mệnh đề "(account_number LIKE ? OR ...)" + params cho danh sách tiền tố. */
function prefixClause(alias: string, prefixes: string[]): { sql: string; params: string[] } {
  const parts = prefixes.map(() => `${alias}.account_number LIKE ?`);
  return { sql: `(${parts.join(" OR ")})`, params: prefixes.map((p) => `${p}%`) };
}

export type BalanceRow = {
  account_id: string;
  account_number: string | null;
  account_name: string;
  root_type: string | null;
  debit: number;
  credit: number;
  net: number; // debit - credit (dương = dư Nợ)
};

/**
 * Số dư luỹ kế theo từng account cho các TK có account_number khớp 1 trong prefixes.
 * net = SUM(debit - credit). opts.to = giới hạn posting_date <= to (số dư đến ngày).
 * excludeTouch911 = loại chứng từ chạm 911 (dùng cho báo cáo KQKD).
 */
export async function balancesByPrefixes(
  db: D1Database,
  companyId: string,
  prefixes: string[],
  opts: { to?: string; from?: string; excludeTouch911?: boolean } = {},
): Promise<BalanceRow[]> {
  const pc = prefixClause("a", prefixes);
  const where: string[] = ["g.company_id = ?", pc.sql];
  const params: unknown[] = [companyId, ...pc.params];
  if (opts.from) {
    where.push("g.posting_date >= ?");
    params.push(opts.from);
  }
  if (opts.to) {
    where.push("g.posting_date <= ?");
    params.push(opts.to);
  }
  if (opts.excludeTouch911) {
    where.push(`g.voucher_id NOT IN (${TOUCHES_911_SUBQUERY})`);
    params.push(companyId);
  }
  return all<BalanceRow>(
    db,
    `SELECT g.account_id                        AS account_id,
            a.account_number                    AS account_number,
            a.account_name                      AS account_name,
            a.root_type                         AS root_type,
            COALESCE(SUM(g.debit),0)            AS debit,
            COALESCE(SUM(g.credit),0)           AS credit,
            COALESCE(SUM(g.debit - g.credit),0) AS net
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE ${where.join(" AND ")}
      GROUP BY g.account_id, a.account_number, a.account_name, a.root_type
      ORDER BY a.account_number ASC`,
    ...params,
  );
}

/**
 * Tổng số dư Nợ (SUM(debit-credit)) của nhóm TK theo prefixes — dùng cho tiền mặt/công nợ.
 * Trả số nguyên (có thể âm). Với TK dư Có (331) đảo dấu ở nơi gọi.
 */
export async function netByPrefixes(
  db: D1Database,
  companyId: string,
  prefixes: string[],
  opts: { to?: string; from?: string } = {},
): Promise<number> {
  const pc = prefixClause("a", prefixes);
  const where: string[] = ["g.company_id = ?", pc.sql];
  const params: unknown[] = [companyId, ...pc.params];
  if (opts.from) {
    where.push("g.posting_date >= ?");
    params.push(opts.from);
  }
  if (opts.to) {
    where.push("g.posting_date <= ?");
    params.push(opts.to);
  }
  const row = await one<{ net: number }>(
    db,
    `SELECT COALESCE(SUM(g.debit - g.credit),0) AS net
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE ${where.join(" AND ")}`,
    ...params,
  );
  return row?.net ?? 0;
}

export type TargetAccount = { id: string; account_number: string | null; account_name: string };

/**
 * Chọn TK đích kết chuyển theo danh sách tiền tố ưu tiên (vd ['4212','421'] cho lãi lỗ).
 * Điều kiện: is_group=0, active, chưa xóa. Trong cùng prefix chọn số hiệu NGẮN NHẤT (doc 45 5.3).
 * Trả TK đầu tiên tìm được theo thứ tự prefixes.
 */
export async function pickTarget(
  db: D1Database,
  companyId: string,
  prefixes: string[],
): Promise<TargetAccount | null> {
  for (const prefix of prefixes) {
    const row = await one<TargetAccount>(
      db,
      `SELECT id, account_number, account_name
         FROM accounts
        WHERE company_id = ? AND deleted_at IS NULL AND is_group = 0 AND status = 'active'
          AND account_number LIKE ?
        ORDER BY LENGTH(account_number) ASC, account_number ASC
        LIMIT 1`,
      companyId, `${prefix}%`,
    );
    if (row) return row;
  }
  return null;
}

export type TurnoverRow = {
  account_id: string;
  account_number: string | null;
  account_name: string;
  net: number; // theo hướng đã chuẩn hóa ở nơi gọi
};

/**
 * Phát sinh thuần trong khoảng ngày theo prefixes, LOẠI chứng từ chạm 911.
 * direction 'credit_minus_debit' cho TK 5/7 (doanh thu), 'debit_minus_credit' cho 6/8 (chi phí).
 */
export async function turnoverByPrefixes(
  db: D1Database,
  companyId: string,
  prefixes: string[],
  from: string,
  to: string,
  direction: "credit_minus_debit" | "debit_minus_credit",
): Promise<TurnoverRow[]> {
  const pc = prefixClause("a", prefixes);
  const netExpr =
    direction === "credit_minus_debit" ? "SUM(g.credit - g.debit)" : "SUM(g.debit - g.credit)";
  return all<TurnoverRow>(
    db,
    `SELECT g.account_id            AS account_id,
            a.account_number        AS account_number,
            a.account_name          AS account_name,
            COALESCE(${netExpr},0)  AS net
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND ${pc.sql}
        AND g.posting_date >= ? AND g.posting_date <= ?
        AND g.voucher_id NOT IN (${TOUCHES_911_SUBQUERY})
      GROUP BY g.account_id, a.account_number, a.account_name
      ORDER BY a.account_number ASC`,
    companyId, ...pc.params, from, to, companyId,
  );
}
