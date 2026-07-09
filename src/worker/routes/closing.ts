import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all, run } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso, todayVN, todayVNMinusDays } from "../lib/time";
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

// ---------------------------------------------------------------------------
// PATCH /auto — cấu hình khóa sổ tự động (scheduler daily dời closing_date về
// today − offset_days). auto_close_enabled + auto_close_offset_days.
// ---------------------------------------------------------------------------
const autoSchema = z
  .object({
    auto_close_enabled: z.boolean().optional(),
    auto_close_offset_days: z.number().int().min(0).max(3650).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Không có trường nào để cập nhật." });

closingRoutes.patch("/auto", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, autoSchema);

  const before = await getClosing(db, companyId);
  const enabled = body.auto_close_enabled ?? (before ? !!before.auto_close_enabled : false);
  const offset = body.auto_close_offset_days ?? before?.auto_close_offset_days ?? 0;
  const now = nowIso();
  await run(
    db,
    `INSERT INTO books_closing (company_id, closed_until_date, auto_close_enabled, auto_close_offset_days, updated_at)
     VALUES (?, (SELECT closed_until_date FROM books_closing WHERE company_id = ?), ?, ?, ?)
     ON CONFLICT(company_id) DO UPDATE SET auto_close_enabled = excluded.auto_close_enabled,
       auto_close_offset_days = excluded.auto_close_offset_days, updated_at = excluded.updated_at`,
    companyId, companyId, enabled ? 1 : 0, offset, now,
  );
  const after = await getClosing(db, companyId);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "books.auto_config", actor_user_id: user.id, target_type: "BooksClosing",
    target_id: companyId, company_id: companyId, before, after, ip: ipOf(c),
  });
  // Cảnh báo cấu hình: offset nhỏ (0-2 ngày) → cron khóa tới sát hôm nay mỗi ngày, có thể
  // chặn ghi/hủy chứng từ đang nhập dở (BOOKS_CLOSED). Không chặn, chỉ nhắc.
  const warning = after?.auto_close_enabled && (after?.auto_close_offset_days ?? 0) < 3
    ? "Offset nhỏ: khóa sổ tự động tới sát ngày hiện tại có thể chặn ghi chứng từ đang nhập dở. Cân nhắc đặt đệm ≥ 5 ngày."
    : undefined;
  return ok(c, {
    company_id: companyId,
    auto_close_enabled: !!after?.auto_close_enabled,
    auto_close_offset_days: after?.auto_close_offset_days ?? 0,
    warning,
  });
});

// ---------------------------------------------------------------------------
// GET /log — lịch sử khóa/mở sổ + đóng/mở kỳ (standalone, doc 45 §8.5).
// ---------------------------------------------------------------------------
closingRoutes.get("/log", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, logQuerySchema);
  const where: string[] = ["company_id = ?"];
  const params: unknown[] = [companyId];
  if (query.action) {
    where.push("action = ?");
    params.push(query.action);
  }
  const items = await all<ClosingLogRow>(
    db,
    `SELECT id, company_id, action, closing_date, period_id, prev_closing_date, reason, executed_by, executed_at
       FROM books_closing_log WHERE ${where.join(" AND ")}
      ORDER BY executed_at DESC LIMIT ? OFFSET ?`,
    ...params, query.limit, query.offset,
  );
  return ok(c, { items });
});

/**
 * runAutoClose — chạy bởi Cloudflare Cron (scheduled). Với mỗi company bật
 * auto_close_enabled: target = today(VN) − offset_days; nếu target dời TIẾN so với
 * closed_until_date hiện tại → cập nhật + ghi log 'auto_close'. Idempotent, chỉ dời tiến.
 * Trả số company đã khóa (để log). KHÔNG cần user (thao tác hệ thống).
 */
export async function runAutoClose(customerDb: D1Database): Promise<number> {
  const companies = await all<{ company_id: string; closed_until_date: string | null; auto_close_offset_days: number }>(
    customerDb,
    "SELECT company_id, closed_until_date, auto_close_offset_days FROM books_closing WHERE auto_close_enabled = 1",
  );
  let closed = 0;
  const now = nowIso();
  for (const co of companies) {
    const target = todayVNMinusDays(co.auto_close_offset_days ?? 0);
    if (co.closed_until_date && target <= co.closed_until_date) continue; // chỉ dời tiến
    await run(
      customerDb,
      "UPDATE books_closing SET closed_until_date = ?, updated_at = ? WHERE company_id = ?",
      target, now, co.company_id,
    );
    await run(
      customerDb,
      `INSERT INTO books_closing_log
         (id, company_id, action, closing_date, period_id, prev_closing_date, reason, executed_by, executed_at)
       VALUES (?,?, 'auto_close', ?, NULL, ?, 'Khóa sổ tự động', 'system', ?)`,
      genId("bcl"), co.company_id, target, co.closed_until_date, now,
    );
    closed++;
  }
  return closed;
}
