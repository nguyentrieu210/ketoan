import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { writeAudit } from "../lib/audit";
import { parseBody, parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { pickTarget } from "../lib/ledger";
import { postVoucher, assertAccountsPostable } from "../lib/posting";

/* ============================================================================
 * CCDC / CHI PHÍ TRẢ TRƯỚC (242) — phân bổ dần nhiều kỳ.
 *   Ghi nhận : Nợ 242 / Có <nguồn 153/111/331> = tổng (recognition_voucher).
 *   Phân bổ  : Nợ <642/641/627> / Có 242 = giá trị kỳ (kỳ cuối lấy phần dư).
 * Cả 2 ghi sổ qua postVoucher(). prepaid_allocations UNIQUE(prepaid_id, period_no).
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const money = z.number().int().min(1);

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

/** Ngày ghi sổ kỳ thứ periodNo = ngày cuối của (tháng bắt đầu + periodNo − 1). */
function periodPostingDate(startDate: string, periodNo: number): string {
  const [y, m] = startDate.split("-").map(Number);
  const end = new Date(Date.UTC(y, (m - 1) + periodNo, 0)); // ngày 0 của tháng kế = cuối tháng đích
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${end.getUTCFullYear()}-${pad(end.getUTCMonth() + 1)}-${pad(end.getUTCDate())}`;
}

type PrepaidRow = {
  id: string; company_id: string; type: string; code: string | null; name: string;
  total_amount: number; allocation_months: number; start_date: string;
  asset_account_id: string; expense_account_id: string; source_account_id: string;
  recognition_voucher_id: string | null; allocated_amount: number; allocated_periods: number;
  status: string; description: string | null; created_by: string | null;
  created_at: string; updated_at: string; deleted_at: string | null;
  department_id: string | null;
};
const COLS =
  "id, company_id, type, code, name, total_amount, allocation_months, start_date, asset_account_id, " +
  "expense_account_id, source_account_id, recognition_voucher_id, allocated_amount, allocated_periods, " +
  "status, description, created_by, created_at, updated_at, deleted_at, department_id";

export const prepaidRoutes = new Hono<AppEnv>();
prepaidRoutes.use("*", authMiddleware);
prepaidRoutes.use("*", resolveCompany);

/** Tạo + ghi sổ 1 chứng từ JV 2 dòng (Nợ debitAcc / Có creditAcc = amount). Trả voucher. */
async function postSimpleJV(
  db: D1Database, companyId: string, userId: string,
  postingDate: string, debitAccId: string, creditAccId: string, amount: number, remark: string,
) {
  const voucherId = genId("vch");
  const now = nowIso();
  await db.batch([
    db.prepare(
      `INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, total_debit, total_credit, remarks, created_by, created_at, updated_at)
       VALUES (?,?, 'JV', NULL, ?, 'draft', ?, ?, ?, ?, ?, ?)`,
    ).bind(voucherId, companyId, postingDate, amount, amount, remark, userId, now, now),
    db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,?,0,NULL,NULL,?,1)`,
    ).bind(genId("vln"), voucherId, debitAccId, amount, remark),
    db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,0,?,NULL,NULL,?,2)`,
    ).bind(genId("vln"), voucherId, creditAccId, amount, remark),
  ]);
  try {
    const res = await postVoucher(db, companyId, voucherId, userId);
    return res.voucher;
  } catch (e) {
    await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// GET / — danh sách CCDC / chi phí trả trước.
// ---------------------------------------------------------------------------
const listSchema = z.object({
  company_id: z.string().optional(),
  type: z.enum(["ccdc", "prepaid"]).optional(),
  status: z.enum(["active", "completed", "cancelled"]).optional(),
  q: z.string().trim().optional(),
});

prepaidRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, listSchema);
  const where: string[] = ["company_id = ?", "deleted_at IS NULL"];
  const params: unknown[] = [companyId];
  if (q.type) { where.push("type = ?"); params.push(q.type); }
  if (q.status) { where.push("status = ?"); params.push(q.status); }
  if (q.q && q.q.trim()) { where.push("(name LIKE ? OR code LIKE ?)"); const l = `%${q.q.trim()}%`; params.push(l, l); }
  const items = await all<PrepaidRow>(
    db, `SELECT ${COLS} FROM prepaid_expenses WHERE ${where.join(" AND ")} ORDER BY start_date DESC, created_at DESC`, ...params,
  );
  return ok(c, { items });
});

// ---------------------------------------------------------------------------
// GET /:id — chi tiết + lịch sử phân bổ + kế hoạch kỳ tiếp theo.
// ---------------------------------------------------------------------------
prepaidRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const item = await one<PrepaidRow>(
    db, `SELECT ${COLS} FROM prepaid_expenses WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, c.req.param("id"), companyId,
  );
  if (!item) throw new ApiError("PREPAID_NOT_FOUND", 404);
  const allocations = await all(
    db, "SELECT id, period_no, posting_date, amount, voucher_id, created_at FROM prepaid_allocations WHERE prepaid_id = ? ORDER BY period_no ASC", item.id,
  );
  const remaining = item.total_amount - item.allocated_amount;
  const nextPeriod = item.allocated_periods + 1;
  const nextPlan = item.status === "active" && nextPeriod <= item.allocation_months
    ? { period_no: nextPeriod, posting_date: periodPostingDate(item.start_date, nextPeriod),
        amount: nextPeriod === item.allocation_months ? remaining : Math.round(item.total_amount / item.allocation_months) }
    : null;
  const events = await all(db, "SELECT id, event_type, event_date, from_ref, to_ref, note, created_at FROM prepaid_events WHERE company_id = ? AND prepaid_id = ? ORDER BY created_at ASC", companyId, item.id);
  return ok(c, { item, allocations, remaining, next: nextPlan, events });
});

// ---------------------------------------------------------------------------
// POST / — ghi nhận CCDC/chi phí trả trước: tạo thẻ + chứng từ Nợ 242 / Có nguồn.
// ---------------------------------------------------------------------------
const createSchema = z.object({
  type: z.enum(["ccdc", "prepaid"]),
  code: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(255),
  total_amount: money,
  allocation_months: z.number().int().min(1).max(600),
  start_date: z.string().regex(DATE_RE),
  asset_account_id: z.string().optional(),   // mặc định resolve 242
  expense_account_id: z.string().min(1),
  source_account_id: z.string().min(1),
  description: z.string().trim().max(1000).nullable().optional(),
});

prepaidRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);

  let assetAccountId = body.asset_account_id;
  if (!assetAccountId) {
    const acc242 = await pickTarget(db, companyId, ["242"]);
    if (!acc242) throw new ApiError("PREPAID_ACCOUNT_NOT_FOUND", 422, "Chưa có tài khoản 242 (chi phí trả trước).");
    assetAccountId = acc242.id;
  }
  await assertAccountsPostable(db, companyId, [assetAccountId, body.expense_account_id, body.source_account_id]);

  const id = genId("ppd");
  const now = nowIso();
  // Chứng từ ghi nhận: Nợ 242 / Có nguồn = tổng.
  const recognition = await postSimpleJV(
    db, companyId, user.id, body.start_date, assetAccountId, body.source_account_id, body.total_amount,
    `Ghi nhận ${body.type === "ccdc" ? "CCDC" : "chi phí trả trước"}: ${body.name}`,
  );

  await db.prepare(
    `INSERT INTO prepaid_expenses
       (id, company_id, type, code, name, total_amount, allocation_months, start_date, asset_account_id,
        expense_account_id, source_account_id, recognition_voucher_id, status, description, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'active', ?, ?, ?, ?)`,
  ).bind(
    id, companyId, body.type, body.code ?? null, body.name, body.total_amount, body.allocation_months, body.start_date,
    assetAccountId, body.expense_account_id, body.source_account_id, recognition.id, body.description ?? null, user.id, now, now,
  ).run();

  const created = await one<PrepaidRow>(db, `SELECT ${COLS} FROM prepaid_expenses WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "prepaid.create", actor_user_id: user.id, target_type: "Prepaid", target_id: id, company_id: companyId, after: created, ip: ipOf(c) });
  return ok(c, { item: created, recognition_voucher: recognition }, 201);
});

// ---------------------------------------------------------------------------
// POST /:id/allocate — phân bổ KỲ TIẾP THEO: Nợ chi phí / Có 242. Kỳ cuối lấy phần dư.
// ---------------------------------------------------------------------------
prepaidRoutes.post("/:id/allocate", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const p = await one<PrepaidRow>(
    db, `SELECT ${COLS} FROM prepaid_expenses WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId,
  );
  if (!p) throw new ApiError("PREPAID_NOT_FOUND", 404);
  if (p.status !== "active") throw new ApiError("PREPAID_NOT_ACTIVE", 409, "Thẻ đã phân bổ xong hoặc đã hủy.");

  const periodNo = p.allocated_periods + 1;
  if (periodNo > p.allocation_months) throw new ApiError("PREPAID_FULLY_ALLOCATED", 409, "Đã phân bổ hết các kỳ.");
  const remaining = p.total_amount - p.allocated_amount;
  const amount = periodNo === p.allocation_months ? remaining : Math.round(p.total_amount / p.allocation_months);
  if (amount <= 0) throw new ApiError("PREPAID_FULLY_ALLOCATED", 409, "Không còn giá trị để phân bổ.");
  const postingDate = periodPostingDate(p.start_date, periodNo);

  // Chứng từ phân bổ: Nợ chi phí / Có 242.
  const voucher = await postSimpleJV(
    db, companyId, user.id, postingDate, p.expense_account_id, p.asset_account_id, amount,
    `Phân bổ kỳ ${periodNo}/${p.allocation_months}: ${p.name}`,
  );

  const newAllocated = p.allocated_amount + amount;
  const newPeriods = periodNo;
  const newStatus = newPeriods >= p.allocation_months ? "completed" : "active";
  const now = nowIso();
  await db.batch([
    db.prepare(
      `INSERT INTO prepaid_allocations (id, company_id, prepaid_id, period_no, posting_date, amount, voucher_id, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(genId("pal"), companyId, id, periodNo, postingDate, amount, voucher.id, user.id, now),
    db.prepare(
      "UPDATE prepaid_expenses SET allocated_amount = ?, allocated_periods = ?, status = ?, updated_at = ? WHERE id = ? AND company_id = ?",
    ).bind(newAllocated, newPeriods, newStatus, now, id, companyId),
  ]);

  const updated = await one<PrepaidRow>(db, `SELECT ${COLS} FROM prepaid_expenses WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "prepaid.allocate", actor_user_id: user.id, target_type: "Prepaid", target_id: id, company_id: companyId, after: { period_no: periodNo, amount }, ip: ipOf(c) });
  return ok(c, { item: updated, allocation: { period_no: periodNo, posting_date: postingDate, amount }, voucher });
});

// CCDC nghiệp vụ mở rộng (doc 54): Điều chuyển / Điều chỉnh / Kiểm kê. Không hạch toán GL.
async function loadPrepaid(db: D1Database, companyId: string, id: string): Promise<PrepaidRow> {
  const p = await one<PrepaidRow>(db, `SELECT ${COLS} FROM prepaid_expenses WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
  if (!p) throw new ApiError("PREPAID_NOT_FOUND", 404);
  return p;
}
async function logPrepaidEvent(db: D1Database, companyId: string, prepaidId: string, userId: string, type: string, eventDate: string | null, fromRef: string | null, toRef: string | null, note: string | null) {
  await db.prepare(`INSERT INTO prepaid_events (id, company_id, prepaid_id, event_type, event_date, from_ref, to_ref, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .bind(genId("pev"), companyId, prepaidId, type, eventDate, fromRef, toRef, note, userId, nowIso()).run();
}

// POST /:id/transfer — điều chuyển bộ phận (+ đổi TK chi phí phân bổ kỳ sau).
const transferSchema = z.object({
  department_id: z.string().trim().max(64).nullable().optional(),
  expense_account_id: z.string().trim().max(64).nullable().optional(),
  event_date: z.string().regex(DATE_RE).optional(),
  note: z.string().trim().max(500).nullable().optional(),
});
prepaidRoutes.post("/:id/transfer", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const p = await loadPrepaid(db, companyId, id);
  const body = await parseBody(c, transferSchema);
  const to = body.department_id ?? null;
  const changedDept = (p.department_id ?? null) !== to;
  const newExp = body.expense_account_id || p.expense_account_id;
  if (!changedDept && newExp === p.expense_account_id) throw new ApiError("VALIDATION_ERROR", 422, "Không có thay đổi.");
  await db.prepare("UPDATE prepaid_expenses SET department_id = ?, expense_account_id = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(to, newExp, nowIso(), id, companyId).run();
  await logPrepaidEvent(db, companyId, id, user.id, "transfer", body.event_date ?? null, p.department_id ?? null, to, body.note ?? null);
  await writeAudit(c.env.PLATFORM_DB, { action: "prepaid.transfer", actor_user_id: user.id, target_type: "Prepaid", target_id: id, company_id: companyId, after: { from: p.department_id, to, expense_account_id: newExp }, ip: ipOf(c) });
  return ok(c, { item: await one<PrepaidRow>(db, `SELECT ${COLS} FROM prepaid_expenses WHERE id = ?`, id) });
});

// POST /:id/adjust — điều chỉnh số kỳ phân bổ (đổi mức phân bổ kỳ sau). Không GL.
const adjustSchema = z.object({
  allocation_months: z.number().int().min(1).max(1200),
  event_date: z.string().regex(DATE_RE).optional(),
  note: z.string().trim().max(500).nullable().optional(),
});
prepaidRoutes.post("/:id/adjust", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const p = await loadPrepaid(db, companyId, id);
  const body = await parseBody(c, adjustSchema);
  if (body.allocation_months < p.allocated_periods) throw new ApiError("VALIDATION_ERROR", 422, `Số kỳ mới không được nhỏ hơn số kỳ đã phân bổ (${p.allocated_periods}).`);
  if (body.allocation_months === p.allocation_months) throw new ApiError("VALIDATION_ERROR", 422, "Số kỳ không thay đổi.");
  const newStatus = body.allocation_months === p.allocated_periods ? "completed" : (p.status === "completed" ? "active" : p.status);
  await db.prepare("UPDATE prepaid_expenses SET allocation_months = ?, status = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(body.allocation_months, newStatus, nowIso(), id, companyId).run();
  await logPrepaidEvent(db, companyId, id, user.id, "adjust", body.event_date ?? null, String(p.allocation_months), String(body.allocation_months), body.note ?? null);
  await writeAudit(c.env.PLATFORM_DB, { action: "prepaid.adjust", actor_user_id: user.id, target_type: "Prepaid", target_id: id, company_id: companyId, after: { old_months: p.allocation_months, new_months: body.allocation_months }, ip: ipOf(c) });
  return ok(c, { item: await one<PrepaidRow>(db, `SELECT ${COLS} FROM prepaid_expenses WHERE id = ?`, id) });
});

// POST /:id/stocktake — kiểm kê CCDC (ghi nhận đã đếm). Không GL.
const stocktakeSchema = z.object({
  event_date: z.string().regex(DATE_RE).optional(),
  found: z.boolean().optional().default(true),
  note: z.string().trim().max(500).nullable().optional(),
});
prepaidRoutes.post("/:id/stocktake", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  await loadPrepaid(db, companyId, id);
  const body = await parseBody(c, stocktakeSchema);
  await logPrepaidEvent(db, companyId, id, user.id, "stocktake", body.event_date ?? null, null, body.found ? "found" : "missing", body.note ?? null);
  await writeAudit(c.env.PLATFORM_DB, { action: "prepaid.stocktake", actor_user_id: user.id, target_type: "Prepaid", target_id: id, company_id: companyId, after: { found: body.found }, ip: ipOf(c) });
  return ok(c, { ok: true, found: body.found });
});
