import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { one, all } from "../lib/db";
import { parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";

/* ============================================================================
 * SỔ SÁCH KẾ TOÁN — suy diễn từ general_ledger_entries (không bảng mới).
 *   GET /books/journal?from&to&limit&offset   — Sổ Nhật ký chung (S03a): mọi bút
 *       toán theo trình tự thời gian, kèm số hiệu TK + PS Nợ/Có.
 *   GET /books/cashbook?account=111|112&from&to — Sổ quỹ tiền mặt (S07) / Sổ tiền
 *       gửi ngân hàng (S08): số dư đầu + Thu(Nợ)/Chi(Có)/Tồn (số dư lũy kế).
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const descSub =
  "(SELECT l.description FROM accounting_voucher_lines l WHERE l.voucher_id = g.voucher_id AND l.account_id = g.account_id LIMIT 1)";

export const bookRoutes = new Hono<AppEnv>();
bookRoutes.use("*", authMiddleware);
bookRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET /books/journal — Sổ Nhật ký chung (mọi TK, theo thời gian).
// ---------------------------------------------------------------------------
const journalSchema = z.object({
  company_id: z.string().optional(),
  from: z.string().regex(DATE_RE),
  to: z.string().regex(DATE_RE),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(200),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

bookRoutes.get("/journal", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, journalSchema);

  const where: string[] = ["g.company_id = ?", "g.posting_date >= ?", "g.posting_date <= ?"];
  const params: unknown[] = [companyId, q.from, q.to];
  if (q.q && q.q.trim()) {
    where.push("(g.voucher_no LIKE ? OR a.account_number LIKE ?)");
    const like = `%${q.q.trim()}%`;
    params.push(like, like);
  }
  const whereSql = where.join(" AND ");

  const totalRow = await one<{ n: number; d: number; cr: number }>(
    db,
    `SELECT COUNT(*) AS n, COALESCE(SUM(g.debit),0) AS d, COALESCE(SUM(g.credit),0) AS cr
       FROM general_ledger_entries g JOIN accounts a ON a.id = g.account_id WHERE ${whereSql}`,
    ...params,
  );

  const rows = await all<{
    posting_date: string; voucher_no: string; voucher_type: string; voucher_id: string;
    account_number: string | null; account_name: string | null; debit: number; credit: number; description: string | null;
  }>(
    db,
    `SELECT g.posting_date AS posting_date, g.voucher_no AS voucher_no, g.voucher_type AS voucher_type,
            g.voucher_id AS voucher_id, a.account_number AS account_number, a.account_name AS account_name,
            g.debit AS debit, g.credit AS credit, ${descSub} AS description
       FROM general_ledger_entries g JOIN accounts a ON a.id = g.account_id
      WHERE ${whereSql}
      ORDER BY g.posting_date ASC, g.voucher_no ASC, g.created_at ASC
      LIMIT ? OFFSET ?`,
    ...params, q.limit, q.offset,
  );

  return ok(c, {
    from: q.from, to: q.to, rows,
    total: totalRow?.n ?? 0, total_debit: totalRow?.d ?? 0, total_credit: totalRow?.cr ?? 0,
    limit: q.limit, offset: q.offset, has_more: q.offset + rows.length < (totalRow?.n ?? 0),
  });
});

// ---------------------------------------------------------------------------
// GET /books/cashbook — Sổ quỹ tiền mặt (111) / Sổ tiền gửi ngân hàng (112).
// Thu = PS Nợ, Chi = PS Có, Tồn = số dư lũy kế (dư Nợ). Số dư đầu kỳ tính trước `from`.
// ---------------------------------------------------------------------------
const cashbookSchema = z.object({
  company_id: z.string().optional(),
  account: z.enum(["111", "112"]).default("111"),
  from: z.string().regex(DATE_RE),
  to: z.string().regex(DATE_RE),
});

bookRoutes.get("/cashbook", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, cashbookSchema);
  const like = `${q.account}%`;

  const openRow = await one<{ debit: number; credit: number }>(
    db,
    `SELECT COALESCE(SUM(g.debit),0) AS debit, COALESCE(SUM(g.credit),0) AS credit
       FROM general_ledger_entries g JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND a.account_number LIKE ? AND g.posting_date < ?`,
    companyId, like, q.from,
  );
  const opening = (openRow?.debit ?? 0) - (openRow?.credit ?? 0);

  const raw = await all<{ posting_date: string; voucher_no: string; voucher_type: string; debit: number; credit: number; description: string | null }>(
    db,
    `SELECT g.posting_date AS posting_date, g.voucher_no AS voucher_no, g.voucher_type AS voucher_type,
            g.debit AS debit, g.credit AS credit, ${descSub} AS description
       FROM general_ledger_entries g JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND a.account_number LIKE ? AND g.posting_date >= ? AND g.posting_date <= ?
      ORDER BY g.posting_date ASC, g.created_at ASC`,
    companyId, like, q.from, q.to,
  );

  let balance = opening, thuTotal = 0, chiTotal = 0;
  const rows = raw.map((r) => {
    balance += r.debit - r.credit;
    thuTotal += r.debit; chiTotal += r.credit;
    return { posting_date: r.posting_date, voucher_no: r.voucher_no, voucher_type: r.voucher_type, description: r.description, thu: r.debit, chi: r.credit, balance };
  });

  return ok(c, {
    account: q.account, from: q.from, to: q.to,
    opening, rows, thu_total: thuTotal, chi_total: chiTotal, closing: balance,
  });
});
