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
 * TẠM ỨNG NHÂN VIÊN (141) — subledger theo nhân viên.
 *   Chi tạm ứng : Nợ 141 / Có <nguồn 111/112> (party=employee).
 *   Quyết toán  : Nợ <chi phí> / Có 141 (expense) | Nợ <tiền> / Có 141 (return).
 * Ghi sổ qua postVoucher(). Dư 141 phiếu giảm dần → hết → 'settled'.
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const money = z.number().int().min(1);

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

type AdvanceRow = {
  id: string; company_id: string; code: string | null; employee_id: string; employee_name: string | null;
  advance_date: string; amount: number; reason: string | null;
  advance_account_id: string; cash_account_id: string; advance_voucher_id: string | null;
  settled_amount: number; status: string; created_by: string | null; created_at: string; updated_at: string; deleted_at: string | null;
};
const COLS =
  "id, company_id, code, employee_id, employee_name, advance_date, amount, reason, advance_account_id, " +
  "cash_account_id, advance_voucher_id, settled_amount, status, created_by, created_at, updated_at, deleted_at";

export const advanceRoutes = new Hono<AppEnv>();
advanceRoutes.use("*", authMiddleware);
advanceRoutes.use("*", resolveCompany);

/** JV 2 dòng Nợ debitAcc / Có creditAcc = amount; party đặt trên CẢ 2 dòng (141 line dùng để lên subledger). */
async function postSimpleJV(
  db: D1Database, companyId: string, userId: string, postingDate: string,
  debitAccId: string, creditAccId: string, amount: number, partyId: string, remark: string,
) {
  const voucherId = genId("vch");
  const now = nowIso();
  await db.batch([
    db.prepare(
      `INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, party_type, party_id, total_debit, total_credit, remarks, created_by, created_at, updated_at)
       VALUES (?,?, 'JV', NULL, ?, 'draft', 'employee', ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(voucherId, companyId, postingDate, partyId, amount, amount, remark, userId, now, now),
    db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,?,0,'employee',?,?,1)`,
    ).bind(genId("vln"), voucherId, debitAccId, amount, partyId, remark),
    db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,0,?,'employee',?,?,2)`,
    ).bind(genId("vln"), voucherId, creditAccId, amount, partyId, remark),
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
// GET / — danh sách tạm ứng.
// ---------------------------------------------------------------------------
const listSchema = z.object({
  company_id: z.string().optional(),
  status: z.enum(["outstanding", "settled", "cancelled"]).optional(),
  employee_id: z.string().optional(),
});

advanceRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, listSchema);
  const where: string[] = ["company_id = ?", "deleted_at IS NULL"];
  const params: unknown[] = [companyId];
  if (q.status) { where.push("status = ?"); params.push(q.status); }
  if (q.employee_id) { where.push("employee_id = ?"); params.push(q.employee_id); }
  const items = await all<AdvanceRow>(
    db, `SELECT ${COLS} FROM employee_advances WHERE ${where.join(" AND ")} ORDER BY advance_date DESC, created_at DESC`, ...params,
  );
  const totals = items.reduce((a, r) => ({ amount: a.amount + r.amount, settled: a.settled + r.settled_amount, remaining: a.remaining + (r.amount - r.settled_amount) }), { amount: 0, settled: 0, remaining: 0 });
  return ok(c, { items, totals });
});

// ---------------------------------------------------------------------------
// GET /:id — chi tiết + lịch sử quyết toán.
// ---------------------------------------------------------------------------
advanceRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const item = await one<AdvanceRow>(db, `SELECT ${COLS} FROM employee_advances WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, c.req.param("id"), companyId);
  if (!item) throw new ApiError("ADVANCE_NOT_FOUND", 404);
  const settlements = await all(
    db, "SELECT id, settle_date, settle_type, amount, account_id, voucher_id, description, created_at FROM advance_settlements WHERE advance_id = ? ORDER BY created_at ASC", item.id,
  );
  return ok(c, { item, settlements, remaining: item.amount - item.settled_amount });
});

// ---------------------------------------------------------------------------
// POST / — chi tạm ứng: Nợ 141 / Có nguồn.
// ---------------------------------------------------------------------------
const createSchema = z.object({
  code: z.string().trim().max(64).nullable().optional(),
  employee_id: z.string().min(1),
  advance_date: z.string().regex(DATE_RE),
  amount: money,
  reason: z.string().trim().max(500).nullable().optional(),
  cash_account_id: z.string().min(1),
  advance_account_id: z.string().optional(),   // mặc định 141
});

advanceRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);

  const emp = await one<{ id: string; name: string; party_type: string; deleted_at: string | null }>(
    db, "SELECT id, name, party_type, deleted_at FROM parties WHERE id = ? AND company_id = ?", body.employee_id, companyId,
  );
  if (!emp || emp.deleted_at) throw new ApiError("PARTY_NOT_FOUND", 422, "Không tìm thấy nhân viên.");
  if (emp.party_type !== "employee") throw new ApiError("VALIDATION_ERROR", 422, "Đối tượng tạm ứng phải là nhân viên.");

  let advAcc = body.advance_account_id;
  if (!advAcc) { const a = await pickTarget(db, companyId, ["141"]); if (!a) throw new ApiError("ADVANCE_ACCOUNT_NOT_FOUND", 422); advAcc = a.id; }
  await assertAccountsPostable(db, companyId, [advAcc, body.cash_account_id]);

  const voucher = await postSimpleJV(db, companyId, user.id, body.advance_date, advAcc, body.cash_account_id, body.amount, emp.id, `Tạm ứng: ${emp.name}`);

  const id = genId("adv");
  const now = nowIso();
  await db.prepare(
    `INSERT INTO employee_advances (id, company_id, code, employee_id, employee_name, advance_date, amount, reason, advance_account_id, cash_account_id, advance_voucher_id, status, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?, 'outstanding', ?, ?, ?)`,
  ).bind(id, companyId, body.code ?? null, emp.id, emp.name, body.advance_date, body.amount, body.reason ?? null, advAcc, body.cash_account_id, voucher.id, user.id, now, now).run();

  const created = await one<AdvanceRow>(db, `SELECT ${COLS} FROM employee_advances WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "advance.create", actor_user_id: user.id, target_type: "Advance", target_id: id, company_id: companyId, after: created, ip: ipOf(c) });
  return ok(c, { item: created, voucher }, 201);
});

// ---------------------------------------------------------------------------
// POST /:id/settle — quyết toán (Nợ chi phí/Có 141) hoặc hoàn ứng thừa (Nợ tiền/Có 141).
// ---------------------------------------------------------------------------
const settleSchema = z.object({
  settle_date: z.string().regex(DATE_RE),
  settle_type: z.enum(["expense", "return"]),
  amount: money,
  account_id: z.string().min(1),   // TK Nợ đối ứng: chi phí (expense) / tiền (return)
  description: z.string().trim().max(500).nullable().optional(),
});

advanceRoutes.post("/:id/settle", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, settleSchema);

  const adv = await one<AdvanceRow>(db, `SELECT ${COLS} FROM employee_advances WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
  if (!adv) throw new ApiError("ADVANCE_NOT_FOUND", 404);
  if (adv.status !== "outstanding") throw new ApiError("ADVANCE_NOT_OUTSTANDING", 409, "Phiếu đã tất toán hoặc đã hủy.");
  const remaining = adv.amount - adv.settled_amount;
  if (body.amount > remaining) throw new ApiError("ADVANCE_OVER_SETTLE", 422, `Vượt số dư tạm ứng còn lại (${remaining}).`);
  await assertAccountsPostable(db, companyId, [body.account_id, adv.advance_account_id]);

  // Nợ <account_id> / Có 141 = amount.
  const remark = body.settle_type === "expense" ? `Quyết toán tạm ứng: ${adv.employee_name}` : `Hoàn ứng thừa: ${adv.employee_name}`;
  const voucher = await postSimpleJV(db, companyId, user.id, body.settle_date, body.account_id, adv.advance_account_id, body.amount, adv.employee_id, remark);

  const newSettled = adv.settled_amount + body.amount;
  const newStatus = newSettled >= adv.amount ? "settled" : "outstanding";
  const now = nowIso();
  await db.batch([
    db.prepare(
      `INSERT INTO advance_settlements (id, company_id, advance_id, settle_date, settle_type, amount, account_id, voucher_id, description, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(genId("ase"), companyId, id, body.settle_date, body.settle_type, body.amount, body.account_id, voucher.id, body.description ?? null, user.id, now),
    db.prepare("UPDATE employee_advances SET settled_amount = ?, status = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(newSettled, newStatus, now, id, companyId),
  ]);

  const updated = await one<AdvanceRow>(db, `SELECT ${COLS} FROM employee_advances WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "advance.settle", actor_user_id: user.id, target_type: "Advance", target_id: id, company_id: companyId, after: { type: body.settle_type, amount: body.amount }, ip: ipOf(c) });
  return ok(c, { item: updated, settlement: { settle_type: body.settle_type, amount: body.amount }, remaining: adv.amount - newSettled, voucher });
});
