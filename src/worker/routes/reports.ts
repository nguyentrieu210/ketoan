import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { balancesByPrefixes } from "../lib/ledger";

const RESOURCE = "GeneralLedger";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const reportRoutes = new Hono<AppEnv>();
reportRoutes.use("*", authMiddleware);
reportRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET /general-ledger?account_id&from&to — sổ cái 1 TK: phát sinh + số dư luỹ kế.
// ---------------------------------------------------------------------------
const glQuery = z.object({
  company_id: z.string().optional(),
  account_id: z.string().min(1),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional().default(500),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

type GlEntry = {
  id: string;
  voucher_id: string;
  voucher_type: string;
  voucher_no: string;
  posting_date: string;
  account_id: string;
  party_type: string | null;
  party_id: string | null;
  debit: number;
  credit: number;
  is_reversal: number;
  created_at: string;
};

reportRoutes.get("/general-ledger", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, glQuery);

  const account = await one<{ id: string; account_number: string | null; account_name: string; root_type: string | null }>(
    db,
    "SELECT id, account_number, account_name, root_type FROM accounts WHERE id = ? AND company_id = ? AND deleted_at IS NULL",
    query.account_id, companyId,
  );
  if (!account) throw new ApiError("ACCOUNT_NOT_FOUND", 404);

  // Số dư đầu = luỹ kế trước `from` (nếu có).
  let opening = 0;
  if (query.from) {
    const op = await one<{ net: number }>(
      db,
      `SELECT COALESCE(SUM(debit - credit),0) AS net FROM general_ledger_entries
        WHERE company_id = ? AND account_id = ? AND posting_date < ?`,
      companyId, query.account_id, query.from,
    );
    opening = op?.net ?? 0;
  }

  const where: string[] = ["company_id = ?", "account_id = ?"];
  const params: unknown[] = [companyId, query.account_id];
  if (query.from) {
    where.push("posting_date >= ?");
    params.push(query.from);
  }
  if (query.to) {
    where.push("posting_date <= ?");
    params.push(query.to);
  }
  const whereSql = where.join(" AND ");

  const totalRow = await one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM general_ledger_entries WHERE ${whereSql}`,
    ...params,
  );
  const total = totalRow?.n ?? 0;

  const entries = await all<GlEntry>(
    db,
    `SELECT id, voucher_id, voucher_type, voucher_no, posting_date, account_id, party_type, party_id,
            debit, credit, is_reversal, created_at
       FROM general_ledger_entries WHERE ${whereSql}
      ORDER BY posting_date ASC, created_at ASC LIMIT ? OFFSET ?`,
    ...params, query.limit, query.offset,
  );

  let running = opening;
  let sumDebit = 0;
  let sumCredit = 0;
  const rows = entries.map((e) => {
    running += e.debit - e.credit;
    sumDebit += e.debit;
    sumCredit += e.credit;
    return { ...e, balance: running };
  });

  return ok(c, {
    account,
    from: query.from ?? null,
    to: query.to ?? null,
    opening_balance: opening,
    rows,
    closing_balance: running,
    total_debit: sumDebit,
    total_credit: sumCredit,
    total,
    limit: query.limit,
    offset: query.offset,
    has_more: query.offset + entries.length < total,
  });
});

// ---------------------------------------------------------------------------
// GET /bctc/balance-sheet — B01 rút gọn: nhóm TK theo loại 1-4 (số dư đến `to`).
//   Tài sản = loại 1,2 (dư Nợ) ; Nợ phải trả = loại 3, Vốn chủ = loại 4 (dư Có).
// ---------------------------------------------------------------------------
const bsQuery = z.object({
  company_id: z.string().optional(),
  to: z.string().regex(DATE_RE).optional(),
  as_of: z.string().regex(DATE_RE).optional(),
});

reportRoutes.get("/bctc/balance-sheet", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, bsQuery);
  const to = query.to ?? query.as_of;

  const assetsRaw = await balancesByPrefixes(db, companyId, ["1", "2"], { to });
  const liabRaw = await balancesByPrefixes(db, companyId, ["3"], { to });
  const equityRaw = await balancesByPrefixes(db, companyId, ["4"], { to });

  const assetRows = assetsRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: r.net }))
    .filter((r) => r.amount !== 0);
  const liabRows = liabRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: -r.net }))
    .filter((r) => r.amount !== 0);
  const equityRows = equityRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: -r.net }))
    .filter((r) => r.amount !== 0);

  const totalAssets = assetRows.reduce((s, r) => s + r.amount, 0);
  const totalLiabilities = liabRows.reduce((s, r) => s + r.amount, 0);
  const totalEquity = equityRows.reduce((s, r) => s + r.amount, 0);
  const totalLiabEquity = totalLiabilities + totalEquity;

  return ok(c, {
    as_of: to ?? null,
    sections: [
      { code: "TAI_SAN", label: "Tài sản", total: totalAssets, rows: assetRows },
      { code: "NO_PHAI_TRA", label: "Nợ phải trả", total: totalLiabilities, rows: liabRows },
      { code: "VON_CHU_SO_HUU", label: "Vốn chủ sở hữu", total: totalEquity, rows: equityRows },
    ],
    summary: {
      total_assets: totalAssets,
      total_liabilities: totalLiabilities,
      total_equity: totalEquity,
      total_liabilities_equity: totalLiabEquity,
      balanced: totalAssets === totalLiabEquity,
    },
  });
});

// ---------------------------------------------------------------------------
// GET /bctc/income-statement — B02: doanh thu (5/7) − chi phí (6/8) = lợi nhuận.
//   Loại chứng từ chạm 911 (tránh cộng trùng phần đã kết chuyển).
// ---------------------------------------------------------------------------
const isQuery = z.object({
  company_id: z.string().optional(),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
});

reportRoutes.get("/bctc/income-statement", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, isQuery);
  const opts = { from: query.from, to: query.to, excludeTouch911: true };

  const revenueRaw = await balancesByPrefixes(db, companyId, ["5", "7"], opts);
  const expenseRaw = await balancesByPrefixes(db, companyId, ["6", "8"], opts);

  const revenueRows = revenueRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: -r.net }))
    .filter((r) => r.amount !== 0);
  const expenseRows = expenseRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: r.net }))
    .filter((r) => r.amount !== 0);

  const revenue = revenueRows.reduce((s, r) => s + r.amount, 0);
  const expense = expenseRows.reduce((s, r) => s + r.amount, 0);
  const profit = revenue - expense;

  return ok(c, {
    from: query.from ?? null,
    to: query.to ?? null,
    revenue,
    expense,
    profit,
    revenue_rows: revenueRows,
    expense_rows: expenseRows,
  });
});
