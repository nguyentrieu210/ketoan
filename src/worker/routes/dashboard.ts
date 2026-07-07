import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { one, all } from "../lib/db";
import { parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { netByPrefixes, TOUCHES_911_SUBQUERY } from "../lib/ledger";

const RESOURCE = "GeneralLedger";

export const dashboardRoutes = new Hono<AppEnv>();
dashboardRoutes.use("*", authMiddleware);
dashboardRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET /summary?period — số liệu Dashboard sống, tính từ GL.
//   cash 111+112, AR 131 (dư Nợ), AP 331 (dư Có), doanh thu/chi phí/lợi nhuận,
//   monthly[{month,revenue,expense,profit}]. period? = period_id → khoanh theo niên độ kỳ đó.
// ---------------------------------------------------------------------------
const summaryQuery = z.object({
  company_id: z.string().optional(),
  period: z.string().optional(), // period_id (tùy chọn)
});

type MonthAgg = { month: string; revenue: number; expense: number };

dashboardRoutes.get("/summary", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, summaryQuery);

  // Khoanh phạm vi theo niên độ của kỳ (nếu truyền period). Không truyền → toàn bộ GL.
  let from: string | undefined;
  let to: string | undefined;
  let asOf: string | undefined;
  if (query.period) {
    const period = await one<{ end_date: string; fiscal_year_id: string }>(
      db,
      "SELECT end_date, fiscal_year_id FROM accounting_periods WHERE id = ? AND company_id = ?",
      query.period, companyId,
    );
    if (period) {
      asOf = period.end_date;
      const fy = await one<{ start_date: string; end_date: string }>(
        db,
        "SELECT start_date, end_date FROM fiscal_years WHERE id = ? AND company_id = ?",
        period.fiscal_year_id, companyId,
      );
      if (fy) {
        from = fy.start_date;
        to = fy.end_date;
      }
    }
  }

  // Số dư luỹ kế (đến asOf nếu có kỳ). Tiền mặt/ngân hàng dư Nợ; công nợ đảo dấu.
  const cashTotal = await netByPrefixes(db, companyId, ["111", "112"], { to: asOf });
  const arTotal = await netByPrefixes(db, companyId, ["131"], { to: asOf });
  const apTotal = -(await netByPrefixes(db, companyId, ["331"], { to: asOf }));

  // Doanh thu/chi phí theo tháng, loại chứng từ chạm 911.
  const where: string[] = ["g.company_id = ?"];
  const params: unknown[] = [companyId];
  if (from) {
    where.push("g.posting_date >= ?");
    params.push(from);
  }
  if (to) {
    where.push("g.posting_date <= ?");
    params.push(to);
  }
  where.push(`g.voucher_id NOT IN (${TOUCHES_911_SUBQUERY})`);
  params.push(companyId);

  const monthly = await all<MonthAgg>(
    db,
    `SELECT substr(g.posting_date,1,7) AS month,
            COALESCE(SUM(CASE WHEN (a.account_number LIKE '5%' OR a.account_number LIKE '7%') THEN g.credit - g.debit ELSE 0 END),0) AS revenue,
            COALESCE(SUM(CASE WHEN (a.account_number LIKE '6%' OR a.account_number LIKE '8%') THEN g.debit - g.credit ELSE 0 END),0) AS expense
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE ${where.join(" AND ")}
      GROUP BY month
      ORDER BY month ASC`,
    ...params,
  );

  const monthlyRows = monthly.map((m) => ({
    month: m.month,
    revenue: m.revenue,
    expense: m.expense,
    profit: m.revenue - m.expense,
  }));
  const revenue = monthlyRows.reduce((s, m) => s + m.revenue, 0);
  const expense = monthlyRows.reduce((s, m) => s + m.expense, 0);

  return ok(c, {
    period: query.period ?? null,
    cash_total: cashTotal,
    ar_total: arTotal,
    ap_total: apTotal,
    revenue,
    expense,
    profit: revenue - expense,
    monthly: monthlyRows,
  });
});
