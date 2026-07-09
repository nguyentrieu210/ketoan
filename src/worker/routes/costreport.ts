import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { all } from "../lib/db";
import { parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";

/* ============================================================================
 * BÁO CÁO CHI PHÍ THEO KHOẢN MỤC / ĐỐI TƯỢNG TẬP HỢP (Phase 4 — dimension quản trị).
 * Dimension nằm trên accounting_voucher_lines (expense_item_id/cost_center_id),
 * KHÔNG ở general_ledger_entries → JOIN lines với voucher đã 'posted' trong kỳ.
 * Chi phí = Σ(Nợ − Có) trên dòng (TK 6xx/8xx dư Nợ). Chỉ đọc.
 *   GET /cost-report?from&to&by=expense_item|cost_center
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const costReportRoutes = new Hono<AppEnv>();
costReportRoutes.use("*", authMiddleware);
costReportRoutes.use("*", resolveCompany);

const schema = z.object({
  company_id: z.string().optional(),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  by: z.enum(["expense_item", "cost_center"]).optional().default("expense_item"),
});

costReportRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, schema);
  const dimCol = q.by === "cost_center" ? "cost_center_id" : "expense_item_id";
  const dimTable = q.by === "cost_center" ? "cost_centers" : "expense_items";

  // Chỉ tính TK chi phí (6xx/8xx dư Nợ) — khớp phạm vi báo cáo, phòng dimension gắn nhầm TK khác.
  const where: string[] = ["v.company_id = ?", "v.status = 'posted'", `l.${dimCol} IS NOT NULL`, "(a.account_number LIKE '6%' OR a.account_number LIKE '8%')"];
  const params: unknown[] = [companyId];
  if (q.from) { where.push("v.posting_date >= ?"); params.push(q.from); }
  if (q.to) { where.push("v.posting_date <= ?"); params.push(q.to); }

  const rows = await all<{ dim_id: string; code: string | null; name: string | null; amount: number; n: number }>(
    db,
    `SELECT l.${dimCol}                          AS dim_id,
            d.code                               AS code,
            d.name                               AS name,
            COALESCE(SUM(l.debit) - SUM(l.credit), 0) AS amount,
            COUNT(*)                             AS n
       FROM accounting_voucher_lines l
       JOIN accounting_vouchers v ON v.id = l.voucher_id
       JOIN accounts a ON a.id = l.account_id
       LEFT JOIN ${dimTable} d ON d.id = l.${dimCol}
      WHERE ${where.join(" AND ")}
      GROUP BY l.${dimCol}
      ORDER BY amount DESC`,
    ...params,
  );

  const items = rows.map((r) => ({
    dim_id: r.dim_id,
    code: r.code ?? "(không xác định)",
    name: r.name ?? "(đã xóa)",
    amount: r.amount,
    count: r.n,
  }));
  const total = items.reduce((s, r) => s + r.amount, 0);
  return ok(c, { by: q.by, from: q.from ?? null, to: q.to ?? null, items, total });
});
