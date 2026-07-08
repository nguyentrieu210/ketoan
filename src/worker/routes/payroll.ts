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
import { postVoucher } from "../lib/posting";

/* ============================================================================
 * BẢNG LƯƠNG (Payroll). Tỷ lệ VN: NLĐ trừ 10.5% (BHXH8+BHYT1.5+BHTN1);
 * DN chịu 21.5% (BHXH17.5+BHYT3+BHTN1) trên lương đóng BH.
 * Ghi sổ (gộp kỳ, qua postVoucher): Nợ642 gross + Nợ642 ins_er / Có334 gross;
 *   Nợ334 (ins_emp+pit) / Có 3383/3384/3385 (BH gộp emp+DN) + Có 3335 (TNCN).
 * TK con 3383/3384/3385/3335 tự tạo nếu COA chưa có.
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const R_INS_EMP = 0.105; // NLĐ trừ
const R_INS_ER = 0.215;  // DN chịu
const R_BHXH = 0.255;    // gộp (8+17.5)
const R_BHYT = 0.045;    // gộp (1.5+3)

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

type PeriodRow = {
  id: string; company_id: string; code: string; month: number; year: number; posting_date: string; status: string;
  expense_account_id: string; payable_account_id: string; bhxh_account_id: string; bhyt_account_id: string; bhtn_account_id: string; pit_account_id: string;
  total_gross: number; total_ins_emp: number; total_ins_er: number; total_pit: number; total_net: number; voucher_id: string | null;
  created_at: string; updated_at: string; deleted_at: string | null;
};
const P_COLS =
  "id, company_id, code, month, year, posting_date, status, expense_account_id, payable_account_id, bhxh_account_id, " +
  "bhyt_account_id, bhtn_account_id, pit_account_id, total_gross, total_ins_emp, total_ins_er, total_pit, total_net, voucher_id, created_at, updated_at, deleted_at";

export const payrollRoutes = new Hono<AppEnv>();
payrollRoutes.use("*", authMiddleware);
payrollRoutes.use("*", resolveCompany);

/** Tìm TK theo số hiệu; chưa có thì TẠO (is_group=0, active, nợ phải trả). Trả id. */
async function ensureAccount(db: D1Database, companyId: string, number: string, name: string): Promise<string> {
  const ex = await one<{ id: string }>(db, "SELECT id FROM accounts WHERE company_id = ? AND account_number = ? AND deleted_at IS NULL", companyId, number);
  if (ex) return ex.id;
  const id = genId("acc");
  const now = nowIso();
  await db.prepare(
    `INSERT INTO accounts (id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, created_at, updated_at)
     VALUES (?,?,?,?,?, 'liability','Liability', NULL, 0, 'VND', 'active', ?, ?)`,
  ).bind(id, companyId, number, number, name, now, now).run();
  return id;
}

function computeLine(base: number, allowance: number, pit: number) {
  const gross = base + allowance;
  const ins_emp = Math.round(base * R_INS_EMP);
  const ins_er = Math.round(base * R_INS_ER);
  const net = gross - ins_emp - pit;
  return { gross, ins_emp, ins_er, net };
}

// ---------------------------------------------------------------------------
// GET / — danh sách kỳ lương.
// ---------------------------------------------------------------------------
payrollRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const items = await all<PeriodRow>(db, `SELECT ${P_COLS} FROM payroll_periods WHERE company_id = ? AND deleted_at IS NULL ORDER BY year DESC, month DESC`, companyId);
  return ok(c, { items });
});

// GET /:id — kỳ + dòng lương.
payrollRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const item = await one<PeriodRow>(db, `SELECT ${P_COLS} FROM payroll_periods WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, c.req.param("id"), companyId);
  if (!item) throw new ApiError("PAYROLL_NOT_FOUND", 404);
  const lines = await all(db, "SELECT id, employee_id, employee_name, base_salary, allowance, gross, ins_emp, ins_er, pit, net FROM payroll_lines WHERE period_id = ? ORDER BY created_at ASC", item.id);
  return ok(c, { item, lines });
});

// ---------------------------------------------------------------------------
// POST / — tạo kỳ lương (draft). Resolve 642/334 + tự tạo 3383/3384/3385/3335.
// ---------------------------------------------------------------------------
const createSchema = z.object({
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
  posting_date: z.string().regex(DATE_RE),
  code: z.string().trim().max(64).optional(),
  expense_account_id: z.string().optional(),  // mặc định 642
});

payrollRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);

  const dup = await one<{ id: string }>(db, "SELECT id FROM payroll_periods WHERE company_id = ? AND year = ? AND month = ? AND deleted_at IS NULL", companyId, body.year, body.month);
  if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Kỳ lương tháng này đã tồn tại.");

  let expenseAcc = body.expense_account_id;
  if (!expenseAcc) { const a = await pickTarget(db, companyId, ["642", "641", "622"]); if (!a) throw new ApiError("PAYROLL_ACCOUNT_NOT_FOUND", 422, "Chưa có TK chi phí (642)."); expenseAcc = a.id; }
  const payableAcc = await pickTarget(db, companyId, ["334"]);
  if (!payableAcc) throw new ApiError("PAYROLL_ACCOUNT_NOT_FOUND", 422, "Chưa có TK 334 (phải trả người lao động).");
  const bhxh = await ensureAccount(db, companyId, "3383", "Bảo hiểm xã hội");
  const bhyt = await ensureAccount(db, companyId, "3384", "Bảo hiểm y tế");
  const bhtn = await ensureAccount(db, companyId, "3385", "Bảo hiểm thất nghiệp");
  const pit = await ensureAccount(db, companyId, "3335", "Thuế thu nhập cá nhân");

  const id = genId("pay");
  const now = nowIso();
  const code = body.code ?? `Lương ${String(body.month).padStart(2, "0")}/${body.year}`;
  await db.prepare(
    `INSERT INTO payroll_periods (id, company_id, code, month, year, posting_date, status, expense_account_id, payable_account_id, bhxh_account_id, bhyt_account_id, bhtn_account_id, pit_account_id, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?, 'draft', ?,?,?,?,?,?, ?, ?, ?)`,
  ).bind(id, companyId, code, body.month, body.year, body.posting_date, expenseAcc, payableAcc.id, bhxh, bhyt, bhtn, pit, user.id, now, now).run();
  const created = await one<PeriodRow>(db, `SELECT ${P_COLS} FROM payroll_periods WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "payroll.create", actor_user_id: user.id, target_type: "Payroll", target_id: id, company_id: companyId, after: created, ip: ipOf(c) });
  return ok(c, { item: created }, 201);
});

// ---------------------------------------------------------------------------
// PUT /:id/lines — upsert 1 dòng lương (draft). Tính BH/net server-side.
// ---------------------------------------------------------------------------
const lineSchema = z.object({
  employee_id: z.string().min(1),
  base_salary: z.number().int().min(0),
  allowance: z.number().int().min(0).optional().default(0),
  pit: z.number().int().min(0).optional().default(0),
});

payrollRoutes.put("/:id/lines", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const id = c.req.param("id");
  const body = await parseBody(c, lineSchema);

  const period = await one<PeriodRow>(db, `SELECT ${P_COLS} FROM payroll_periods WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
  if (!period) throw new ApiError("PAYROLL_NOT_FOUND", 404);
  if (period.status !== "draft") throw new ApiError("PAYROLL_NOT_DRAFT", 409, "Kỳ lương đã ghi sổ.");
  const emp = await one<{ id: string; name: string; party_type: string }>(db, "SELECT id, name, party_type FROM parties WHERE id = ? AND company_id = ? AND deleted_at IS NULL", body.employee_id, companyId);
  if (!emp || emp.party_type !== "employee") throw new ApiError("PARTY_NOT_FOUND", 422, "Đối tượng phải là nhân viên.");

  const { gross, ins_emp, ins_er, net } = computeLine(body.base_salary, body.allowance, body.pit);
  const existing = await one<{ id: string }>(db, "SELECT id FROM payroll_lines WHERE period_id = ? AND employee_id = ?", id, body.employee_id);
  const now = nowIso();
  if (existing) {
    await db.prepare("UPDATE payroll_lines SET base_salary=?, allowance=?, gross=?, ins_emp=?, ins_er=?, pit=?, net=? WHERE id = ?")
      .bind(body.base_salary, body.allowance, gross, ins_emp, ins_er, body.pit, net, existing.id).run();
  } else {
    await db.prepare(
      `INSERT INTO payroll_lines (id, company_id, period_id, employee_id, employee_name, base_salary, allowance, gross, ins_emp, ins_er, pit, net, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(genId("pln"), companyId, id, emp.id, emp.name, body.base_salary, body.allowance, gross, ins_emp, ins_er, body.pit, net, now).run();
  }
  const lines = await all(db, "SELECT id, employee_id, employee_name, base_salary, allowance, gross, ins_emp, ins_er, pit, net FROM payroll_lines WHERE period_id = ? ORDER BY created_at ASC", id);
  return ok(c, { lines });
});

// DELETE /:id/lines/:lineId
payrollRoutes.delete("/:id/lines/:lineId", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const period = await one<{ status: string }>(db, "SELECT status FROM payroll_periods WHERE id = ? AND company_id = ?", c.req.param("id"), companyId);
  if (!period) throw new ApiError("PAYROLL_NOT_FOUND", 404);
  if (period.status !== "draft") throw new ApiError("PAYROLL_NOT_DRAFT", 409);
  await db.prepare("DELETE FROM payroll_lines WHERE id = ? AND period_id = ? AND company_id = ?").bind(c.req.param("lineId"), c.req.param("id"), companyId).run();
  return ok(c, { deleted: true });
});

// ---------------------------------------------------------------------------
// POST /:id/post — ghi sổ bảng lương (1 chứng từ gộp). BHTN lấy phần dư để cân.
// ---------------------------------------------------------------------------
payrollRoutes.post("/:id/post", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const p = await one<PeriodRow>(db, `SELECT ${P_COLS} FROM payroll_periods WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
  if (!p) throw new ApiError("PAYROLL_NOT_FOUND", 404);
  if (p.status !== "draft") throw new ApiError("PAYROLL_ALREADY_POSTED", 409);
  const lines = await all<{ base_salary: number; gross: number; ins_emp: number; ins_er: number; pit: number; net: number }>(
    db, "SELECT base_salary, gross, ins_emp, ins_er, pit, net FROM payroll_lines WHERE period_id = ?", id,
  );
  if (lines.length === 0) throw new ApiError("PAYROLL_EMPTY", 422, "Bảng lương chưa có dòng nào.");

  const t = lines.reduce((a, l) => ({
    base: a.base + l.base_salary, gross: a.gross + l.gross, insEmp: a.insEmp + l.ins_emp,
    insEr: a.insEr + l.ins_er, pit: a.pit + l.pit, net: a.net + l.net,
  }), { base: 0, gross: 0, insEmp: 0, insEr: 0, pit: 0, net: 0 });

  const totalBH = t.insEmp + t.insEr;
  const bhxh = Math.round(t.base * R_BHXH);
  const bhyt = Math.round(t.base * R_BHYT);
  const bhtn = totalBH - bhxh - bhyt;   // phần dư → cân tuyệt đối

  // Dựng dòng hạch toán, bỏ dòng = 0.
  type L = { account_id: string; debit: number; credit: number; description: string };
  const draft: L[] = [
    { account_id: p.expense_account_id, debit: t.gross, credit: 0, description: "Chi phí tiền lương" },
    { account_id: p.expense_account_id, debit: t.insEr, credit: 0, description: "Chi phí BHXH/YT/TN (DN chịu)" },
    { account_id: p.payable_account_id, debit: t.insEmp + t.pit, credit: 0, description: "Trích BH + TNCN trừ lương NLĐ" },
    { account_id: p.payable_account_id, debit: 0, credit: t.gross, description: "Lương phải trả người lao động" },
    { account_id: p.bhxh_account_id, debit: 0, credit: bhxh, description: "BHXH phải nộp" },
    { account_id: p.bhyt_account_id, debit: 0, credit: bhyt, description: "BHYT phải nộp" },
    { account_id: p.bhtn_account_id, debit: 0, credit: bhtn, description: "BHTN phải nộp" },
    { account_id: p.pit_account_id, debit: 0, credit: t.pit, description: "Thuế TNCN khấu trừ" },
  ].filter((l) => l.debit > 0 || l.credit > 0);

  const voucherId = genId("vch");
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, total_debit, total_credit, remarks, created_by, created_at, updated_at)
       VALUES (?,?, 'JV', NULL, ?, 'draft', ?, ?, ?, ?, ?, ?)`,
    ).bind(voucherId, companyId, p.posting_date, t.gross + t.insEr + t.insEmp + t.pit, t.gross + totalBH + t.pit, `Bảng lương ${p.code}`, user.id, now, now),
  ];
  draft.forEach((l, i) => {
    stmts.push(db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,?,?,NULL,NULL,?,?)`,
    ).bind(genId("vln"), voucherId, l.account_id, l.debit, l.credit, l.description, i + 1));
  });
  await db.batch(stmts);

  let voucher;
  try { voucher = (await postVoucher(db, companyId, voucherId, user.id)).voucher; }
  catch (e) { await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run(); throw e; }

  await db.prepare(
    `UPDATE payroll_periods SET status='posted', voucher_id=?, total_gross=?, total_ins_emp=?, total_ins_er=?, total_pit=?, total_net=?, updated_at=? WHERE id=? AND company_id=? AND status='draft'`,
  ).bind(voucher.id, t.gross, t.insEmp, t.insEr, t.pit, t.net, now, id, companyId).run();

  const updated = await one<PeriodRow>(db, `SELECT ${P_COLS} FROM payroll_periods WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "payroll.posted", actor_user_id: user.id, target_type: "Payroll", target_id: id, company_id: companyId, after: { gross: t.gross, net: t.net }, ip: ipOf(c) });
  return ok(c, { item: updated, voucher, summary: { total_bh: totalBH, bhxh, bhyt, bhtn } });
});
