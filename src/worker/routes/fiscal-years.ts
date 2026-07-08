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

/**
 * Fiscal years (niên độ) — bảng cứng theo company. Đóng niên độ → resolveFiscalYear
 * chặn POST voucher rơi vào FY đó (FISCAL_YEAR_CLOSED). RBAC = AccountingPeriod.
 */
const RESOURCE = "AccountingPeriod";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type FiscalYearRow = {
  id: string;
  company_id: string;
  code: string;
  start_date: string;
  end_date: string;
  status: string;
  closed_at: string | null;
  closed_by: string | null;
  created_at: string;
  updated_at: string;
};

const COLS =
  "id, company_id, code, start_date, end_date, status, closed_at, closed_by, created_at, updated_at";

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

export const fiscalYearRoutes = new Hono<AppEnv>();
fiscalYearRoutes.use("*", authMiddleware);
fiscalYearRoutes.use("*", resolveCompany);

const listQuery = z.object({
  company_id: z.string().optional(),
  status: z.enum(["open", "closed"]).optional(),
});

fiscalYearRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, listQuery);
  const where: string[] = ["company_id = ?"];
  const params: unknown[] = [companyId];
  if (query.status) {
    where.push("status = ?");
    params.push(query.status);
  }
  const items = await all<FiscalYearRow>(
    db,
    `SELECT ${COLS} FROM fiscal_years WHERE ${where.join(" AND ")} ORDER BY start_date DESC`,
    ...params,
  );
  return ok(c, { items });
});

fiscalYearRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const row = await one<FiscalYearRow>(
    db, `SELECT ${COLS} FROM fiscal_years WHERE id = ? AND company_id = ?`, c.req.param("id"), companyId,
  );
  if (!row) throw new ApiError("FISCAL_YEAR_NOT_FOUND", 404);
  return ok(c, { item: row });
});

const createSchema = z.object({
  code: z.string().trim().min(1).max(32),
  start_date: z.string().regex(DATE_RE),
  end_date: z.string().regex(DATE_RE),
  status: z.enum(["open", "closed"]).optional(),
});

fiscalYearRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);
  if (body.end_date < body.start_date) {
    throw new ApiError("VALIDATION_ERROR", 400, "Ngày kết thúc phải sau ngày bắt đầu.");
  }
  const dup = await one<{ id: string }>(
    db, "SELECT id FROM fiscal_years WHERE company_id = ? AND code = ?", companyId, body.code,
  );
  if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Mã niên độ đã tồn tại.");

  const id = genId("fy");
  const now = nowIso();
  await run(
    db,
    `INSERT INTO fiscal_years (id, company_id, code, start_date, end_date, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    id, companyId, body.code, body.start_date, body.end_date, body.status ?? "open", now, now,
  );
  const created = await one<FiscalYearRow>(db, `SELECT ${COLS} FROM fiscal_years WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "fiscal_year.create", actor_user_id: user.id, target_type: "AccountingPeriod",
    target_id: id, company_id: companyId, after: created, ip: ipOf(c),
  });
  return ok(c, { item: created }, 201);
});

const patchSchema = z.object({
  status: z.enum(["open", "closed"]),
});

fiscalYearRoutes.patch("/:id", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, patchSchema);

  const before = await one<FiscalYearRow>(
    db, `SELECT ${COLS} FROM fiscal_years WHERE id = ? AND company_id = ?`, id, companyId,
  );
  if (!before) throw new ApiError("FISCAL_YEAR_NOT_FOUND", 404);

  const now = nowIso();
  const closing = body.status === "closed";
  await run(
    db,
    `UPDATE fiscal_years SET status = ?, closed_at = ?, closed_by = ?, updated_at = ? WHERE id = ? AND company_id = ?`,
    body.status, closing ? now : null, closing ? user.id : null, now, id, companyId,
  );
  const after = await one<FiscalYearRow>(db, `SELECT ${COLS} FROM fiscal_years WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: closing ? "fiscal_year.close" : "fiscal_year.open", actor_user_id: user.id,
    target_type: "AccountingPeriod", target_id: id, company_id: companyId, before, after, ip: ipOf(c),
  });
  return ok(c, { item: after });
});
