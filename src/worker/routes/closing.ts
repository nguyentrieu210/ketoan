import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all, run } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso, todayVN } from "../lib/time";
import { writeAudit } from "../lib/audit";
import { parseBody, parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";

const RESOURCE = "BooksClosing";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type ClosingRow = {
  company_id: string;
  closed_until_date: string | null;
  auto_close_enabled: number;
  auto_close_offset_days: number;
  updated_at: string;
};

type ClosingLogRow = {
  id: string;
  company_id: string;
  action: string;
  closing_date: string;
  period_id: string | null;
  prev_closing_date: string | null;
  reason: string | null;
  executed_by: string;
  executed_at: string;
};

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

async function getClosing(db: D1Database, companyId: string): Promise<ClosingRow | null> {
  return one<ClosingRow>(
    db,
    "SELECT company_id, closed_until_date, auto_close_enabled, auto_close_offset_days, updated_at FROM books_closing WHERE company_id = ?",
    companyId,
  );
}

export const closingRoutes = new Hono<AppEnv>();

closingRoutes.use("*", authMiddleware);
closingRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET / — trạng thái khóa sổ rolling-date hiện tại + log gần đây.
// ---------------------------------------------------------------------------
const logQuerySchema = z.object({
  company_id: z.string().optional(),
  action: z.enum(["close", "unlock", "auto_close", "close_period", "open_period"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

closingRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, logQuerySchema);

  const closing = await getClosing(db, companyId);

  const where: string[] = ["company_id = ?"];
  const params: unknown[] = [companyId];
  if (query.action) {
    where.push("action = ?");
    params.push(query.action);
  }
  const log = await all<ClosingLogRow>(
    db,
    `SELECT id, company_id, action, closing_date, period_id, prev_closing_date, reason, executed_by, executed_at
       FROM books_closing_log WHERE ${where.join(" AND ")}
      ORDER BY executed_at DESC LIMIT ? OFFSET ?`,
    ...params, query.limit, query.offset,
  );

  return ok(c, {
    company_id: companyId,
    closed_until_date: closing?.closed_until_date ?? null,
    auto_close_enabled: closing ? !!closing.auto_close_enabled : false,
    auto_close_offset_days: closing?.auto_close_offset_days ?? 0,
    updated_at: closing?.updated_at ?? null,
    log,
  });
});

// ---------------------------------------------------------------------------
// POST /close — khóa sổ đến ngày. Chỉ dời TIẾN (không lùi) → CLOSING_DATE_BACKWARD.
// Chặn ghi/hủy chứng từ có posting_date <= ngày này (posting.assertNotLocked).
// ---------------------------------------------------------------------------
const closeSchema = z.object({
  closed_until_date: z.string().regex(DATE_RE, "Ngày khóa dạng YYYY-MM-DD."),
});

closingRoutes.post("/close", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, closeSchema);

  const before = await getClosing(db, companyId);
  const prev = before?.closed_until_date ?? null;
  // Chỉ dời tiến: ngày khóa mới không được < ngày đã khóa hiện tại.
  if (prev && body.closed_until_date < prev) throw new ApiError("CLOSING_DATE_BACKWARD", 422);

  const now = nowIso();
  await run(
    db,
    `INSERT INTO books_closing (company_id, closed_until_date, auto_close_enabled, auto_close_offset_days, updated_at)
     VALUES (?,?,COALESCE((SELECT auto_close_enabled FROM books_closing WHERE company_id = ?),0),
             COALESCE((SELECT auto_close_offset_days FROM books_closing WHERE company_id = ?),0), ?)
     ON CONFLICT(company_id) DO UPDATE SET closed_until_date = excluded.closed_until_date, updated_at = excluded.updated_at`,
    companyId, body.closed_until_date, companyId, companyId, now,
  );
  await run(
    db,
    `INSERT INTO books_closing_log
       (id, company_id, action, closing_date, period_id, prev_closing_date, reason, executed_by, executed_at)
     VALUES (?,?, 'close', ?, NULL, ?, NULL, ?, ?)`,
    genId("bcl"), companyId, body.closed_until_date, prev, user.id, now,
  );

  const after = await getClosing(db, companyId);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "books.close",
    actor_user_id: user.id,
    target_type: "BooksClosing",
    target_id: companyId,
    company_id: companyId,
    before,
    after,
    ip: ipOf(c),
  });
  return ok(c, {
    company_id: companyId,
    closed_until_date: after?.closed_until_date ?? null,
    prev_closed_until_date: prev,
  });
});

// ---------------------------------------------------------------------------
// POST /open — mở khóa sổ (bắt buộc reason → audit). Lùi ngày khóa về closed_until_date
// mới (nếu gửi) hoặc gỡ khóa hoàn toàn (null). Ghi books_closing_log action='unlock'.
// ---------------------------------------------------------------------------
const openSchema = z.object({
  reason: z.string().trim().min(1, "Vui lòng nhập lý do mở khóa sổ."),
  closed_until_date: z.string().regex(DATE_RE).nullable().optional(),
});

closingRoutes.post("/open", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, openSchema);

  const before = await getClosing(db, companyId);
  const prev = before?.closed_until_date ?? null;
  const next = body.closed_until_date ?? null; // null = gỡ khóa hoàn toàn

  const now = nowIso();
  await run(
    db,
    `INSERT INTO books_closing (company_id, closed_until_date, auto_close_enabled, auto_close_offset_days, updated_at)
     VALUES (?,?,COALESCE((SELECT auto_close_enabled FROM books_closing WHERE company_id = ?),0),
             COALESCE((SELECT auto_close_offset_days FROM books_closing WHERE company_id = ?),0), ?)
     ON CONFLICT(company_id) DO UPDATE SET closed_until_date = excluded.closed_until_date, updated_at = excluded.updated_at`,
    companyId, next, companyId, companyId, now,
  );
  // closing_date NOT NULL: lưu mốc mới (hoặc mốc cũ / hôm nay khi gỡ hoàn toàn) để giữ vết.
  await run(
    db,
    `INSERT INTO books_closing_log
       (id, company_id, action, closing_date, period_id, prev_closing_date, reason, executed_by, executed_at)
     VALUES (?,?, 'unlock', ?, NULL, ?, ?, ?, ?)`,
    genId("bcl"), companyId, next ?? prev ?? todayVN(), prev, body.reason.trim(), user.id, now,
  );

  const after = await getClosing(db, companyId);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "books.unlock",
    actor_user_id: user.id,
    target_type: "BooksClosing",
    target_id: companyId,
    company_id: companyId,
    before,
    after: { ...after, reason: body.reason.trim() },
    ip: ipOf(c),
  });
  return ok(c, {
    company_id: companyId,
    closed_until_date: after?.closed_until_date ?? null,
    prev_closed_until_date: prev,
  });
});
