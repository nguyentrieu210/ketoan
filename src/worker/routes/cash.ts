import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { writeAudit } from "../lib/audit";
import { parseBody } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { pickTarget } from "../lib/ledger";
import { postVoucher, assertAccountsPostable } from "../lib/posting";

/* ============================================================================
 * QUỸ — Kiểm kê quỹ (doc 52 §3). Đếm tiền mặt thực tế vs số dư sổ TK 111 → điều chỉnh:
 *   Thừa (đếm > sổ): Nợ 111 / Có 3381 (tài sản thừa chờ xử lý)
 *   Thiếu (đếm < sổ): Nợ 1381 (tài sản thiếu chờ xử lý) / Có 111
 * Ghi sổ qua engine kép. Không bảng mới (chỉ sinh chứng từ JV).
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

async function accountBalance(db: D1Database, companyId: string, accountId: string, to: string): Promise<number> {
  const r = await one<{ debit: number; credit: number }>(
    db,
    `SELECT COALESCE(SUM(debit),0) AS debit, COALESCE(SUM(credit),0) AS credit
       FROM general_ledger_entries WHERE company_id = ? AND account_id = ? AND posting_date <= ?`,
    companyId, accountId, to,
  );
  return (r?.debit ?? 0) - (r?.credit ?? 0); // dư Nợ (tiền)
}

async function postSimpleJV(db: D1Database, companyId: string, userId: string, postingDate: string, debitAccId: string, creditAccId: string, amount: number, remark: string) {
  const voucherId = genId("vch");
  const now = nowIso();
  await db.batch([
    db.prepare(`INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, total_debit, total_credit, remarks, created_by, created_at, updated_at)
       VALUES (?,?, 'JV', NULL, ?, 'draft', ?, ?, ?, ?, ?, ?)`).bind(voucherId, companyId, postingDate, amount, amount, remark, userId, now, now),
    db.prepare(`INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no) VALUES (?,?,?,?,0,NULL,NULL,?,1)`).bind(genId("vln"), voucherId, debitAccId, amount, remark),
    db.prepare(`INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no) VALUES (?,?,?,0,?,NULL,NULL,?,2)`).bind(genId("vln"), voucherId, creditAccId, amount, remark),
  ]);
  try { return (await postVoucher(db, companyId, voucherId, userId)).voucher; }
  catch (e) { await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run(); throw e; }
}

export const cashRoutes = new Hono<AppEnv>();
cashRoutes.use("*", authMiddleware);
cashRoutes.use("*", resolveCompany);

// GET /balance?account_id — số dư sổ hiện tại của TK quỹ (để đối chiếu khi kiểm kê).
cashRoutes.get("/balance", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const accId = c.req.query("account_id");
  const to = c.req.query("to") ?? new Date().toISOString().slice(0, 10);
  if (!accId) throw new ApiError("VALIDATION_ERROR", 400, "Thiếu account_id.");
  const book = await accountBalance(db, companyId, accId, to);
  return ok(c, { account_id: accId, book_balance: book, to });
});

// POST /count — kiểm kê quỹ: đếm thực tế → điều chỉnh thừa/thiếu.
const countSchema = z.object({
  cash_account_id: z.string().min(1),          // TK quỹ (111x)
  counted_amount: z.number().int().min(0),     // tiền thực đếm (đồng)
  posting_date: z.string().regex(DATE_RE),
  note: z.string().trim().max(500).nullable().optional(),
});
cashRoutes.post("/count", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, countSchema);

  const book = await accountBalance(db, companyId, body.cash_account_id, body.posting_date);
  const diff = body.counted_amount - book; // >0 thừa, <0 thiếu
  if (diff === 0) return ok(c, { adjusted: false, book_balance: book, counted: body.counted_amount, diff: 0, voucher: null });

  const isSurplus = diff > 0;
  const counter = await pickTarget(db, companyId, isSurplus ? ["3381", "338"] : ["1381", "138"]);
  if (!counter) throw new ApiError("TARGET_ACCOUNT_NOT_FOUND", 422, `Thiếu TK ${isSurplus ? "3381" : "1381"} để hạch toán kiểm kê quỹ.`);
  await assertAccountsPostable(db, companyId, [body.cash_account_id, counter.id]);

  const amount = Math.abs(diff);
  const voucher = isSurplus
    ? await postSimpleJV(db, companyId, user.id, body.posting_date, body.cash_account_id, counter.id, amount, body.note ?? "Kiểm kê quỹ - thừa tiền mặt")
    : await postSimpleJV(db, companyId, user.id, body.posting_date, counter.id, body.cash_account_id, amount, body.note ?? "Kiểm kê quỹ - thiếu tiền mặt");

  await writeAudit(c.env.PLATFORM_DB, { action: "cash.count", actor_user_id: user.id, target_type: "Voucher", target_id: voucher.id, company_id: companyId, after: { book, counted: body.counted_amount, diff }, ip: ipOf(c) });
  return ok(c, { adjusted: true, book_balance: book, counted: body.counted_amount, diff, kind: isSurplus ? "surplus" : "shortage", voucher });
});
