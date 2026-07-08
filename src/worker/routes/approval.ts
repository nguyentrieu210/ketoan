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
import { VOUCHER_COLS, type VoucherRow } from "../lib/posting";
import { resolveApprovalChain, APPROVAL_RULE_COLS, type ApprovalRuleRow } from "../lib/approval";

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

/** Số tiền tham chiếu định tuyến duyệt = magnitude chứng từ (doc 45 §4.1 dùng total_debit;
 *  draft có thể chưa cân nên lấy max để không định tuyến thiếu). */
function voucherAmount(v: VoucherRow): number {
  return Math.max(v.total_debit, v.total_credit);
}

// ===========================================================================
// voucherApprovalRoutes — mount THÊM tại /api/vouchers (submit/approve/reject).
// KHÔNG đụng logic post/cancel đã có trong vouchers.ts.
// ===========================================================================
export const voucherApprovalRoutes = new Hono<AppEnv>();
voucherApprovalRoutes.use("*", authMiddleware);
voucherApprovalRoutes.use("*", resolveCompany);

async function loadVoucher(db: D1Database, companyId: string, id: string): Promise<VoucherRow> {
  const v = await one<VoucherRow>(
    db,
    `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ? AND company_id = ?`,
    id, companyId,
  );
  if (!v) throw new ApiError("VOUCHER_NOT_FOUND", 404);
  return v;
}

// ---------------------------------------------------------------------------
// POST /:id/submit — gửi duyệt / định tuyến. draft → (pending_approval | giữ draft).
// ---------------------------------------------------------------------------
voucherApprovalRoutes.post("/:id/submit", requirePermission("Voucher", "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const vch = await loadVoucher(db, companyId, id);
  if (vch.status !== "draft") throw new ApiError("VOUCHER_NOT_DRAFT", 409);

  const amount = voucherAmount(vch);
  const chain = await resolveApprovalChain(db, companyId, vch.voucher_type, amount);

  if (chain.length === 0) {
    // Dưới ngưỡng thấp nhất → giữ draft, cho phép POST thẳng.
    return ok(c, { item: vch, approval_required: false, chain: [] });
  }

  const now = nowIso();
  // Bắt đầu CHU KỲ duyệt mới: xóa vết duyệt của chu kỳ trước (reject/edit rồi gửi lại phải duyệt lại
  // từ cấp 1 — chống bỏ qua cấp đã duyệt của nội dung cũ). Lịch sử đầy đủ giữ ở audit_logs.
  await run(db, "DELETE FROM voucher_approvals WHERE voucher_id = ?", id);
  await run(
    db,
    "UPDATE accounting_vouchers SET status = 'pending_approval', updated_at = ? WHERE id = ? AND company_id = ? AND status = 'draft'",
    now, id, companyId,
  );
  const after = await loadVoucher(db, companyId, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "voucher.submit",
    actor_user_id: user.id,
    target_type: "Voucher",
    target_id: id,
    company_id: companyId,
    before: vch,
    after,
    ip: ipOf(c),
  });
  return ok(c, {
    item: after,
    approval_required: true,
    chain: chain.map((r) => ({ level: r.level, required_role: r.required_role, sort_order: r.sort_order })),
  });
});

// ---------------------------------------------------------------------------
// POST /:id/approve — duyệt 1 cấp (role == required_role cấp hiện hành, hoặc chief).
// Đủ cấp cuối → status='approved'.
// ---------------------------------------------------------------------------
const approveSchema = z.object({
  note: z.string().trim().max(500).nullable().optional(),
});

voucherApprovalRoutes.post("/:id/approve", requirePermission("Voucher", "approve"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, approveSchema);

  const vch = await loadVoucher(db, companyId, id);
  if (vch.status !== "pending_approval") throw new ApiError("NOT_PENDING", 409);

  const amount = voucherAmount(vch);
  const chain = await resolveApprovalChain(db, companyId, vch.voucher_type, amount);
  if (chain.length === 0) throw new ApiError("APPROVAL_RULE_NOT_FOUND", 409);

  // POSITIONAL (doc 45 §4.3): tiến độ = SỐ LƯỢNG dòng approve của chu kỳ hiện tại; cấp cần duyệt kế
  // tiếp = chain[doneCount]. Đếm số (không dùng Set<level>) để nhiều rule CÙNG level đều phải duyệt.
  const doneCount = (await all<{ id: string }>(
    db, "SELECT id FROM voucher_approvals WHERE voucher_id = ? AND action = 'approve'", id,
  )).length;
  const currentRule = chain[doneCount];
  if (!currentRule) {
    // Đã đủ cấp nhưng còn pending → chốt approved (idempotent).
    await run(db, "UPDATE accounting_vouchers SET status = 'approved', updated_at = ? WHERE id = ? AND status = 'pending_approval'", nowIso(), id);
    return ok(c, { item: await loadVoucher(db, companyId, id), fully_approved: true });
  }

  const isChief = user.roles.includes("chief_accountant");
  if (!user.roles.includes(currentRule.required_role) && !isChief) {
    throw new ApiError("APPROVAL_ROLE_MISMATCH", 403);
  }

  const now = nowIso();
  await run(
    db,
    `INSERT INTO voucher_approvals (id, company_id, voucher_id, level, approver_role, approver_user_id, action, acted_at, note)
     VALUES (?,?,?,?,?,?, 'approve', ?, ?)`,
    genId("vap"), companyId, id, currentRule.level, currentRule.required_role, user.id, now, body.note ?? null,
  );

  const fullyApproved = doneCount + 1 === chain.length;
  if (fullyApproved) {
    await run(
      db,
      "UPDATE accounting_vouchers SET status = 'approved', updated_at = ? WHERE id = ? AND status = 'pending_approval'",
      now, id,
    );
  }

  const after = await loadVoucher(db, companyId, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "voucher.approve",
    actor_user_id: user.id,
    target_type: "Voucher",
    target_id: id,
    company_id: companyId,
    before: vch,
    after,
    ip: ipOf(c),
  });
  return ok(c, { item: after, level: currentRule.level, fully_approved: fullyApproved });
});

// ---------------------------------------------------------------------------
// POST /:id/reject — từ chối (note bắt buộc). pending_approval → draft.
// ---------------------------------------------------------------------------
const rejectSchema = z.object({
  note: z.string().trim().min(1, "Vui lòng nhập lý do từ chối."),
});

voucherApprovalRoutes.post("/:id/reject", requirePermission("Voucher", "approve"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, rejectSchema);

  const vch = await loadVoucher(db, companyId, id);
  if (vch.status !== "pending_approval") throw new ApiError("NOT_PENDING", 409);

  // Role-gate như approve (POSITIONAL): chỉ người duyệt của CẤP HIỆN HÀNH (hoặc chief) được từ chối.
  const amount = voucherAmount(vch);
  const chain = await resolveApprovalChain(db, companyId, vch.voucher_type, amount);
  if (chain.length === 0) throw new ApiError("APPROVAL_RULE_NOT_FOUND", 409);
  const doneCount = (await all<{ id: string }>(
    db, "SELECT id FROM voucher_approvals WHERE voucher_id = ? AND action = 'approve'", id,
  )).length;
  const currentRule = chain[doneCount];
  if (!currentRule) throw new ApiError("NOT_PENDING", 409); // đã đủ cấp, không còn để từ chối
  if (!user.roles.includes(currentRule.required_role) && !user.roles.includes("chief_accountant")) {
    throw new ApiError("APPROVAL_ROLE_MISMATCH", 403);
  }

  const now = nowIso();
  await run(
    db,
    `INSERT INTO voucher_approvals (id, company_id, voucher_id, level, approver_role, approver_user_id, action, acted_at, note)
     VALUES (?,?,?,?,?,?, 'reject', ?, ?)`,
    genId("vap"), companyId, id, currentRule.level, currentRule.required_role, user.id, now, body.note.trim(),
  );
  await run(
    db,
    "UPDATE accounting_vouchers SET status = 'draft', updated_at = ? WHERE id = ? AND company_id = ? AND status = 'pending_approval'",
    now, id, companyId,
  );

  const after = await loadVoucher(db, companyId, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "voucher.reject",
    actor_user_id: user.id,
    target_type: "Voucher",
    target_id: id,
    company_id: companyId,
    before: vch,
    after: { ...after, reject_note: body.note.trim() },
    ip: ipOf(c),
  });
  return ok(c, { item: after });
});

// ===========================================================================
// approvalRuleRoutes — mount tại /api/approval-rules (ghi: tenant_admin).
// ===========================================================================
const RULE_RESOURCE = "ApprovalRule";

export const approvalRuleRoutes = new Hono<AppEnv>();
approvalRuleRoutes.use("*", authMiddleware);
approvalRuleRoutes.use("*", resolveCompany);

const RULE_COLS = APPROVAL_RULE_COLS;

const ruleListQuery = z.object({
  company_id: z.string().optional(),
  voucher_type: z.string().optional(),
});

approvalRuleRoutes.get("/", requirePermission(RULE_RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, ruleListQuery);

  const where: string[] = ["company_id = ?"];
  const params: unknown[] = [companyId];
  if (query.voucher_type) {
    where.push("voucher_type = ?");
    params.push(query.voucher_type);
  }
  const items = await all<ApprovalRuleRow>(
    db,
    `SELECT ${RULE_COLS} FROM approval_rules WHERE ${where.join(" AND ")} ORDER BY voucher_type ASC, level ASC, sort_order ASC`,
    ...params,
  );
  return ok(c, { items });
});

const ruleCreateSchema = z.object({
  voucher_type: z.string().trim().min(1).max(16),
  level: z.number().int().min(1),
  min_amount: z.number().int().min(0).optional().default(0),
  max_amount: z.number().int().min(0).nullable().optional(),
  required_role: z.string().trim().min(1).max(64),
  sort_order: z.number().int().min(0).optional().default(0),
});

approvalRuleRoutes.post("/", requirePermission(RULE_RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, ruleCreateSchema);

  const id = genId("apr");
  const now = nowIso();
  await run(
    db,
    `INSERT INTO approval_rules
       (id, company_id, voucher_type, level, min_amount, max_amount, required_role, sort_order, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    id, companyId, body.voucher_type, body.level, body.min_amount, body.max_amount ?? null,
    body.required_role, body.sort_order, now, now,
  );

  const created = await one<ApprovalRuleRow>(db, `SELECT ${RULE_COLS} FROM approval_rules WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "approval_rule.create",
    actor_user_id: user.id,
    target_type: "ApprovalRule",
    target_id: id,
    company_id: companyId,
    after: created,
    ip: ipOf(c),
  });
  return ok(c, { item: created }, 201);
});

const ruleUpdateSchema = z
  .object({
    voucher_type: z.string().trim().min(1).max(16).optional(),
    level: z.number().int().min(1).optional(),
    min_amount: z.number().int().min(0).optional(),
    max_amount: z.number().int().min(0).nullable().optional(),
    required_role: z.string().trim().min(1).max(64).optional(),
    sort_order: z.number().int().min(0).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Không có trường nào để cập nhật." });

approvalRuleRoutes.put("/:id", requirePermission(RULE_RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<ApprovalRuleRow>(
    db,
    `SELECT ${RULE_COLS} FROM approval_rules WHERE id = ? AND company_id = ?`,
    id, companyId,
  );
  if (!before) throw new ApiError("APPROVAL_RULE_NOT_FOUND", 404);

  const body = await parseBody(c, ruleUpdateSchema);
  const sets: string[] = [];
  const params: unknown[] = [];
  const put = (col: string, val: unknown) => {
    sets.push(`${col} = ?`);
    params.push(val);
  };
  if (body.voucher_type !== undefined) put("voucher_type", body.voucher_type);
  if (body.level !== undefined) put("level", body.level);
  if (body.min_amount !== undefined) put("min_amount", body.min_amount);
  if (body.max_amount !== undefined) put("max_amount", body.max_amount);
  if (body.required_role !== undefined) put("required_role", body.required_role);
  if (body.sort_order !== undefined) put("sort_order", body.sort_order);
  put("updated_at", nowIso());
  params.push(id, companyId);
  await run(db, `UPDATE approval_rules SET ${sets.join(", ")} WHERE id = ? AND company_id = ?`, ...params);

  const after = await one<ApprovalRuleRow>(db, `SELECT ${RULE_COLS} FROM approval_rules WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "approval_rule.update",
    actor_user_id: user.id,
    target_type: "ApprovalRule",
    target_id: id,
    company_id: companyId,
    before,
    after,
    ip: ipOf(c),
  });
  return ok(c, { item: after });
});

approvalRuleRoutes.delete("/:id", requirePermission(RULE_RESOURCE, "delete"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<ApprovalRuleRow>(
    db,
    `SELECT ${RULE_COLS} FROM approval_rules WHERE id = ? AND company_id = ?`,
    id, companyId,
  );
  if (!before) throw new ApiError("APPROVAL_RULE_NOT_FOUND", 404);

  await run(db, "DELETE FROM approval_rules WHERE id = ? AND company_id = ?", id, companyId);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "approval_rule.delete",
    actor_user_id: user.id,
    target_type: "ApprovalRule",
    target_id: id,
    company_id: companyId,
    before,
    ip: ipOf(c),
  });
  return ok(c, { ok: true });
});
