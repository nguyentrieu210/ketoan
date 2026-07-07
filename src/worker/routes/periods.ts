import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all, run } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { writeAudit } from "../lib/audit";
import { parseBody, parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";

const RESOURCE = "AccountingPeriod";

type PeriodRow = {
  id: string;
  company_id: string;
  fiscal_year_id: string;
  period_type: string;
  period_no: number;
  start_date: string;
  end_date: string;
  status: string;
  closed_at: string | null;
  closed_by: string | null;
  created_at: string;
  updated_at: string;
};

const SELECT_COLS =
  "id, company_id, fiscal_year_id, period_type, period_no, start_date, end_date, status, closed_at, closed_by, created_at, updated_at";

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

/** Ghi books_closing_log (APPEND-ONLY) cho đóng/mở kỳ. closing_date NOT NULL → dùng end_date kỳ. */
async function writeClosingLog(
  db: D1Database,
  args: {
    company_id: string;
    action: "close_period" | "open_period";
    closing_date: string;
    period_id: string;
    reason?: string | null;
    executed_by: string;
  },
): Promise<void> {
  await run(
    db,
    `INSERT INTO books_closing_log
       (id, company_id, action, closing_date, period_id, prev_closing_date, reason, executed_by, executed_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    genId("bcl"),
    args.company_id,
    args.action,
    args.closing_date,
    args.period_id,
    null,
    args.reason ?? null,
    args.executed_by,
    nowIso(),
  );
}

export const periodRoutes = new Hono<AppEnv>();

periodRoutes.use("*", authMiddleware);
periodRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET / — danh sách kỳ theo company (+ lọc fiscal_year_id/period_type/status).
// ---------------------------------------------------------------------------
const listQuerySchema = z.object({
  company_id: z.string().optional(),
  fiscal_year_id: z.string().optional(),
  period_type: z.enum(["month", "quarter"]).optional(),
  status: z.enum(["open", "closed"]).optional(),
});

periodRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, listQuerySchema);

  const where: string[] = ["company_id = ?"];
  const params: unknown[] = [companyId];
  if (query.fiscal_year_id) {
    where.push("fiscal_year_id = ?");
    params.push(query.fiscal_year_id);
  }
  if (query.period_type) {
    where.push("period_type = ?");
    params.push(query.period_type);
  }
  if (query.status) {
    where.push("status = ?");
    params.push(query.status);
  }

  const items = await all<PeriodRow>(
    db,
    `SELECT ${SELECT_COLS} FROM accounting_periods WHERE ${where.join(" AND ")}
      ORDER BY period_type ASC, period_no ASC`,
    ...params,
  );
  return ok(c, { items });
});

// ---------------------------------------------------------------------------
// GET /:id — chi tiết 1 kỳ.
// ---------------------------------------------------------------------------
periodRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const row = await one<PeriodRow>(
    db,
    `SELECT ${SELECT_COLS} FROM accounting_periods WHERE id = ? AND company_id = ?`,
    c.req.param("id"), companyId,
  );
  if (!row) throw new ApiError("PERIOD_NOT_FOUND", 404);
  return ok(c, { item: row });
});

// ---------------------------------------------------------------------------
// POST /:id/close — đóng kỳ. Chặn ghi/sửa/hủy chứng từ rơi vào kỳ (posting engine).
// ---------------------------------------------------------------------------
periodRoutes.post("/:id/close", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<PeriodRow>(
    db,
    `SELECT ${SELECT_COLS} FROM accounting_periods WHERE id = ? AND company_id = ?`,
    id, companyId,
  );
  if (!before) throw new ApiError("PERIOD_NOT_FOUND", 404);
  if (before.status === "closed") throw new ApiError("PERIOD_ALREADY_CLOSED", 409);

  const now = nowIso();
  await run(
    db,
    "UPDATE accounting_periods SET status = 'closed', closed_at = ?, closed_by = ?, updated_at = ? WHERE id = ? AND company_id = ?",
    now, user.id, now, id, companyId,
  );
  await writeClosingLog(db, {
    company_id: companyId,
    action: "close_period",
    closing_date: before.end_date,
    period_id: id,
    executed_by: user.id,
  });

  const after = await one<PeriodRow>(db, `SELECT ${SELECT_COLS} FROM accounting_periods WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "period.close",
    actor_user_id: user.id,
    target_type: "AccountingPeriod",
    target_id: id,
    company_id: companyId,
    before,
    after,
    ip: ipOf(c),
  });
  return ok(c, { item: after });
});

// ---------------------------------------------------------------------------
// POST /:id/open — mở lại kỳ (bắt buộc reason → audit + books_closing_log).
// ---------------------------------------------------------------------------
const openSchema = z.object({
  reason: z.string().trim().min(1, "Vui lòng nhập lý do mở kỳ."),
});

periodRoutes.post("/:id/open", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, openSchema);

  const before = await one<PeriodRow>(
    db,
    `SELECT ${SELECT_COLS} FROM accounting_periods WHERE id = ? AND company_id = ?`,
    id, companyId,
  );
  if (!before) throw new ApiError("PERIOD_NOT_FOUND", 404);
  if (before.status === "open") throw new ApiError("PERIOD_ALREADY_OPEN", 409);

  const now = nowIso();
  await run(
    db,
    "UPDATE accounting_periods SET status = 'open', closed_at = NULL, closed_by = NULL, updated_at = ? WHERE id = ? AND company_id = ?",
    now, id, companyId,
  );
  await writeClosingLog(db, {
    company_id: companyId,
    action: "open_period",
    closing_date: before.end_date,
    period_id: id,
    reason: body.reason.trim(),
    executed_by: user.id,
  });

  const after = await one<PeriodRow>(db, `SELECT ${SELECT_COLS} FROM accounting_periods WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "period.open",
    actor_user_id: user.id,
    target_type: "AccountingPeriod",
    target_id: id,
    company_id: companyId,
    before,
    after: { ...after, reason: body.reason.trim() },
    ip: ipOf(c),
  });
  return ok(c, { item: after });
});
