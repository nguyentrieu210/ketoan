import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { parseBody, parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";

/* ============================================================================
 * NGÂN SÁCH — dự toán theo tài khoản/năm; đối chiếu thực tế (phát sinh GL trong năm).
 *   GET /budget?year → ngân sách vs thực tế vs chênh lệch vs % thực hiện.
 *   POST /budget (upsert) · DELETE /budget/:id.
 * ========================================================================== */

const RESOURCE = "Voucher";

/** Giá trị "thực tế" dương theo bản chất TK: DT (Income) = Có−Nợ; CP/TS = Nợ−Có; NPT/VCSH = Có−Nợ. */
function actualByRoot(root: string | null, debit: number, credit: number): number {
  if (root === "Income" || root === "Liability" || root === "Equity") return credit - debit;
  return debit - credit; // Asset, Expense
}

export const budgetRoutes = new Hono<AppEnv>();
budgetRoutes.use("*", authMiddleware);
budgetRoutes.use("*", resolveCompany);

const listSchema = z.object({ company_id: z.string().optional(), year: z.coerce.number().int().min(2000).max(2100) });

budgetRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, listSchema);

  const rows = await all<{ id: string; account_id: string; amount: number; note: string | null; account_number: string | null; account_name: string; root_type: string | null }>(
    db,
    `SELECT b.id, b.account_id, b.amount, b.note, a.account_number, a.account_name, a.root_type
       FROM budgets b JOIN accounts a ON a.id = b.account_id
      WHERE b.company_id = ? AND b.year = ?
      ORDER BY a.account_number ASC`,
    companyId, q.year,
  );

  const from = `${q.year}-01-01`, to = `${q.year}-12-31`;
  const actuals = new Map<string, { debit: number; credit: number }>();
  if (rows.length) {
    const ph = rows.map(() => "?").join(",");
    const ga = await all<{ account_id: string; d: number; cr: number }>(
      db,
      `SELECT account_id, COALESCE(SUM(debit),0) AS d, COALESCE(SUM(credit),0) AS cr
         FROM general_ledger_entries
        WHERE company_id = ? AND posting_date >= ? AND posting_date <= ? AND account_id IN (${ph})
        GROUP BY account_id`,
      companyId, from, to, ...rows.map((r) => r.account_id),
    );
    for (const g of ga) actuals.set(g.account_id, { debit: g.d, credit: g.cr });
  }

  const items = rows.map((r) => {
    const ac = actuals.get(r.account_id) ?? { debit: 0, credit: 0 };
    const actual = actualByRoot(r.root_type, ac.debit, ac.credit);
    const variance = actual - r.amount;
    const pct = r.amount ? Math.round((actual / r.amount) * 1000) / 10 : 0;
    return { id: r.id, account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, budget: r.amount, actual, variance, pct, note: r.note };
  });
  const totals = items.reduce((a, r) => ({ budget: a.budget + r.budget, actual: a.actual + r.actual, variance: a.variance + r.variance }), { budget: 0, actual: 0, variance: 0 });
  return ok(c, { year: q.year, items, totals });
});

const upsertSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  account_id: z.string().min(1),
  amount: z.number().int().min(0),
  note: z.string().trim().max(255).nullable().optional(),
});

budgetRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, upsertSchema);
  const acc = await one<{ id: string }>(db, "SELECT id FROM accounts WHERE id = ? AND company_id = ? AND deleted_at IS NULL AND is_group = 0", body.account_id, companyId);
  if (!acc) throw new ApiError("ACCOUNT_NOT_FOUND", 422);

  const now = nowIso();
  const ex = await one<{ id: string }>(db, "SELECT id FROM budgets WHERE company_id = ? AND year = ? AND account_id = ?", companyId, body.year, body.account_id);
  if (ex) {
    await db.prepare("UPDATE budgets SET amount = ?, note = ?, updated_at = ? WHERE id = ?").bind(body.amount, body.note ?? null, now, ex.id).run();
    return ok(c, { id: ex.id, updated: true });
  }
  const id = genId("bdg");
  await db.prepare("INSERT INTO budgets (id, company_id, year, account_id, amount, note, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(id, companyId, body.year, body.account_id, body.amount, body.note ?? null, user.id, now, now).run();
  return ok(c, { id, created: true }, 201);
});

budgetRoutes.delete("/:id", requirePermission(RESOURCE, "delete"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  await db.prepare("DELETE FROM budgets WHERE id = ? AND company_id = ?").bind(c.req.param("id"), companyId).run();
  return ok(c, { deleted: true });
});
