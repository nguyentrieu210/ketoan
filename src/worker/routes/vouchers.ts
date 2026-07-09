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
import {
  VOUCHER_COLS,
  assertAccountsPostable,
  postVoucher,
  cancelVoucher,
  type VoucherRow,
  type LineRow,
} from "../lib/posting";

const RESOURCE = "Voucher";

const VOUCHER_TYPE = z.enum(["JV", "RV", "PV", "SI", "PI", "PA", "REV"]);
const VOUCHER_STATUS = z.enum(["draft", "pending_approval", "approved", "posted", "cancelled"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

// Cờ khoá (doc 44 §D.2/§5.1): posting_date <= ngày khoá sổ rolling-date HOẶC kỳ tháng
// chứa ngày đã 'closed'. Correlated subquery tham chiếu bảng accounting_vouchers (không alias).
const IS_LOCKED_EXPR = `
  (CASE WHEN EXISTS (
      SELECT 1 FROM books_closing bc
       WHERE bc.company_id = accounting_vouchers.company_id
         AND bc.closed_until_date IS NOT NULL
         AND accounting_vouchers.posting_date <= bc.closed_until_date)
    OR EXISTS (
      SELECT 1 FROM accounting_periods p
       WHERE p.company_id = accounting_vouchers.company_id AND p.period_type = 'month'
         AND p.status = 'closed'
         AND p.start_date <= accounting_vouchers.posting_date
         AND p.end_date >= accounting_vouchers.posting_date)
   THEN 1 ELSE 0 END) AS is_locked`;

type VoucherApprovalRow = {
  id: string;
  level: number;
  approver_role: string;
  approver_user_id: string;
  action: string;
  acted_at: string;
  note: string | null;
};

/** Số tiền: số nguyên đồng, không âm (INTEGER). */
const money = z.number().int().min(0);

/** Dòng hạch toán khi tạo/sửa nháp. Chưa ép cân bằng ở draft (BRD 5.4). */
const lineSchema = z.object({
  account_id: z.string().min(1),
  debit: money.optional().default(0),
  credit: money.optional().default(0),
  party_type: z.string().trim().max(64).nullable().optional(),
  party_id: z.string().trim().max(128).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  // Phase 4: dimension quản trị (nullable) — chỉ metadata, không ảnh hưởng GL.
  cost_center_id: z.string().trim().max(64).nullable().optional(),
  expense_item_id: z.string().trim().max(64).nullable().optional(),
});

export const voucherRoutes = new Hono<AppEnv>();

// Mọi route: đăng nhập + resolve company (X-Company-Id / ?company_id).
voucherRoutes.use("*", authMiddleware);
voucherRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET / — list header theo company (không kèm lines). Lọc type/status/period/date.
// ---------------------------------------------------------------------------
const listQuerySchema = z.object({
  company_id: z.string().optional(), // đọc bởi resolveCompany
  voucher_type: VOUCHER_TYPE.optional(),
  status: VOUCHER_STATUS.optional(),
  period_id: z.string().optional(),
  fiscal_year_id: z.string().optional(),
  party_id: z.string().optional(),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

voucherRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, listQuerySchema);

  const where: string[] = ["company_id = ?"];
  const params: unknown[] = [companyId];
  if (query.voucher_type) {
    where.push("voucher_type = ?");
    params.push(query.voucher_type);
  }
  if (query.status) {
    where.push("status = ?");
    params.push(query.status);
  }
  if (query.period_id) {
    where.push("period_id = ?");
    params.push(query.period_id);
  }
  if (query.fiscal_year_id) {
    where.push("fiscal_year_id = ?");
    params.push(query.fiscal_year_id);
  }
  if (query.party_id) {
    where.push("party_id = ?");
    params.push(query.party_id);
  }
  if (query.from) {
    where.push("posting_date >= ?");
    params.push(query.from);
  }
  if (query.to) {
    where.push("posting_date <= ?");
    params.push(query.to);
  }
  if (query.q && query.q.trim()) {
    where.push("(voucher_no LIKE ? OR remarks LIKE ?)");
    const like = `%${query.q.trim()}%`;
    params.push(like, like);
  }
  const whereSql = where.join(" AND ");

  const totalRow = await one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM accounting_vouchers WHERE ${whereSql}`,
    ...params,
  );
  const total = totalRow?.n ?? 0;

  const items = await all<VoucherRow & { is_locked: number }>(
    db,
    `SELECT ${VOUCHER_COLS}, ${IS_LOCKED_EXPR} FROM accounting_vouchers WHERE ${whereSql}
      ORDER BY posting_date DESC, created_at DESC LIMIT ? OFFSET ?`,
    ...params, query.limit, query.offset,
  );

  return ok(c, {
    items,
    total,
    limit: query.limit,
    offset: query.offset,
    has_more: query.offset + items.length < total,
  });
});

// ---------------------------------------------------------------------------
// GET /:id — chi tiết header + lines.
// ---------------------------------------------------------------------------
voucherRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const vch = await one<VoucherRow & { is_locked: number }>(
    db,
    `SELECT ${VOUCHER_COLS}, ${IS_LOCKED_EXPR} FROM accounting_vouchers WHERE id = ? AND company_id = ?`,
    c.req.param("id"), companyId,
  );
  if (!vch) throw new ApiError("VOUCHER_NOT_FOUND", 404);
  // Lines + tên/số hiệu TK (FE hiển thị số hiệu ở panel/timeline).
  const lines = await all<LineRow & { account_number: string | null; account_name: string | null }>(
    db,
    `SELECT l.*, a.account_number AS account_number, a.account_name AS account_name
       FROM accounting_voucher_lines l
       LEFT JOIN accounts a ON a.id = l.account_id
      WHERE l.voucher_id = ? ORDER BY l.line_no ASC`,
    vch.id,
  );
  // Timeline duyệt (append-only) + đính kèm (chưa có bảng → []).
  const approvals = await all<VoucherApprovalRow>(
    db,
    `SELECT id, level, approver_role, approver_user_id, action, acted_at, note
       FROM voucher_approvals WHERE voucher_id = ? ORDER BY acted_at ASC, level ASC`,
    vch.id,
  );
  return ok(c, { item: vch, lines, approvals, attachments: [], is_locked: vch.is_locked });
});

// ---------------------------------------------------------------------------
// GET /:id/audit — nhật ký before/after (append-only, PLATFORM_DB.audit_logs).
// ---------------------------------------------------------------------------
voucherRoutes.get("/:id/audit", requirePermission(RESOURCE, "view"), async (c) => {
  const companyId = c.get("companyId");
  const id = c.req.param("id");
  const vch = await one<{ id: string }>(
    c.env.CUSTOMER_DB, "SELECT id FROM accounting_vouchers WHERE id = ? AND company_id = ?", id, companyId,
  );
  if (!vch) throw new ApiError("VOUCHER_NOT_FOUND", 404);
  const rows = await all<{
    id: string; action: string; actor_user_id: string | null;
    old_json: string | null; new_json: string | null; ip: string | null; created_at: string;
  }>(
    c.env.PLATFORM_DB,
    `SELECT id, action, actor_user_id, old_json, new_json, ip, created_at
       FROM audit_logs WHERE target_type = 'Voucher' AND target_id = ? AND company_id = ?
      ORDER BY created_at ASC`,
    id, companyId,
  );
  const safeParse = (s: string | null): unknown => {
    if (!s) return null;
    try { return JSON.parse(s); } catch { return null; }
  };
  const items = rows.map((r) => ({
    id: r.id, action: r.action, actor_user_id: r.actor_user_id,
    before: safeParse(r.old_json), after: safeParse(r.new_json), ip: r.ip, created_at: r.created_at,
  }));
  return ok(c, { items });
});

// ---------------------------------------------------------------------------
// Helper: dựng statements ghi lines (đánh line_no 1..N) + tính tổng debit/credit.
// ---------------------------------------------------------------------------
function sumLines(lines: Array<{ debit: number; credit: number }>): { totalDebit: number; totalCredit: number } {
  let totalDebit = 0;
  let totalCredit = 0;
  for (const l of lines) {
    totalDebit += l.debit;
    totalCredit += l.credit;
  }
  return { totalDebit, totalCredit };
}

// ---------------------------------------------------------------------------
// POST / — tạo nháp (draft). Header {voucher_type, voucher_date, description}
// + lines. Validate account (tồn tại/đúng company/không group/active). KHÔNG ép
// cân bằng ở draft. Ghi header + N lines trong 1 D1 batch.
// ---------------------------------------------------------------------------
const createSchema = z.object({
  voucher_type: VOUCHER_TYPE.optional().default("JV"),
  // Chấp nhận cả voucher_date (theo yêu cầu) lẫn posting_date (tên cột thật).
  voucher_date: z.string().regex(DATE_RE).optional(),
  posting_date: z.string().regex(DATE_RE).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  party_type: z.string().trim().max(64).nullable().optional(),
  party_id: z.string().trim().max(128).nullable().optional(),
  // Phiếu đảo (REV): link tới chứng từ gốc bị đảo (doc 45 §5.10 "lập bản đảo").
  reversed_voucher_id: z.string().trim().max(128).nullable().optional(),
  lines: z.array(lineSchema).min(1),
});

voucherRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);

  const postingDate = body.posting_date ?? body.voucher_date;
  if (!postingDate) {
    throw new ApiError("VALIDATION_ERROR", 400, "Thiếu ngày chứng từ (voucher_date/posting_date).");
  }

  // Validate tài khoản từng dòng (tồn tại/đúng company/không group/active).
  await assertAccountsPostable(db, companyId, body.lines.map((l) => l.account_id));

  const id = genId("vch");
  const now = nowIso();
  const { totalDebit, totalCredit } = sumLines(body.lines);

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO accounting_vouchers
           (id, company_id, voucher_type, voucher_no, posting_date, status, party_type, party_id,
            total_debit, total_credit, remarks, is_reversal, reversed_voucher_id, created_by, created_at, updated_at)
         VALUES (?,?,?, NULL, ?, 'draft', ?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        id, companyId, body.voucher_type, postingDate, body.party_type ?? null, body.party_id ?? null,
        totalDebit, totalCredit, body.description ?? null,
        body.voucher_type === "REV" ? 1 : 0, body.reversed_voucher_id ?? null, user.id, now, now,
      ),
  ];
  body.lines.forEach((l, i) => {
    stmts.push(
      db
        .prepare(
          `INSERT INTO accounting_voucher_lines
             (id, voucher_id, account_id, debit, credit, party_type, party_id, description, cost_center_id, expense_item_id, line_no)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          genId("vln"), id, l.account_id, l.debit, l.credit,
          l.party_type ?? null, l.party_id ?? null, l.description ?? null,
          l.cost_center_id ?? null, l.expense_item_id ?? null, i + 1,
        ),
    );
  });
  await db.batch(stmts);

  const created = await one<VoucherRow>(db, `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ?`, id);
  const lines = await all<LineRow>(
    db,
    "SELECT * FROM accounting_voucher_lines WHERE voucher_id = ? ORDER BY line_no ASC",
    id,
  );
  await writeAudit(c.env.PLATFORM_DB, {
    action: "voucher.create",
    actor_user_id: user.id,
    target_type: "Voucher",
    target_id: id,
    company_id: companyId,
    after: created,
    ip: ipOf(c),
  });
  return ok(c, { item: created, lines }, 201);
});

// ---------------------------------------------------------------------------
// PATCH /:id — sửa nháp (CHỈ status='draft'). Ghi đè toàn bộ lines nếu gửi lines.
// ---------------------------------------------------------------------------
const patchSchema = z
  .object({
    voucher_type: VOUCHER_TYPE.optional(),
    voucher_date: z.string().regex(DATE_RE).optional(),
    posting_date: z.string().regex(DATE_RE).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    party_type: z.string().trim().max(64).nullable().optional(),
    party_id: z.string().trim().max(128).nullable().optional(),
    lines: z.array(lineSchema).min(1).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Không có trường nào để cập nhật." });

voucherRoutes.patch("/:id", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<VoucherRow>(
    db,
    `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ? AND company_id = ?`,
    id, companyId,
  );
  if (!before) throw new ApiError("VOUCHER_NOT_FOUND", 404);
  if (before.status !== "draft") throw new ApiError("VOUCHER_NOT_DRAFT", 409);

  const body = await parseBody(c, patchSchema);
  const postingDate = body.posting_date ?? body.voucher_date;

  if (body.lines) {
    await assertAccountsPostable(db, companyId, body.lines.map((l) => l.account_id));
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  if (body.voucher_type !== undefined) {
    sets.push("voucher_type = ?");
    params.push(body.voucher_type);
  }
  if (postingDate !== undefined) {
    sets.push("posting_date = ?");
    params.push(postingDate);
  }
  if (body.description !== undefined) {
    sets.push("remarks = ?");
    params.push(body.description);
  }
  if (body.party_type !== undefined) {
    sets.push("party_type = ?");
    params.push(body.party_type);
  }
  if (body.party_id !== undefined) {
    sets.push("party_id = ?");
    params.push(body.party_id);
  }
  if (body.lines) {
    const { totalDebit, totalCredit } = sumLines(body.lines);
    sets.push("total_debit = ?", "total_credit = ?");
    params.push(totalDebit, totalCredit);
  }

  const now = nowIso();
  sets.push("updated_at = ?");
  params.push(now);

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE accounting_vouchers SET ${sets.join(", ")} WHERE id = ? AND company_id = ? AND status = 'draft'`,
      )
      .bind(...params, id, companyId),
  ];
  if (body.lines) {
    // Ghi đè toàn bộ lines: xóa cũ + chèn lại (kế thừa company qua voucher, CASCADE).
    stmts.push(db.prepare("DELETE FROM accounting_voucher_lines WHERE voucher_id = ?").bind(id));
    body.lines.forEach((l, i) => {
      stmts.push(
        db
          .prepare(
            `INSERT INTO accounting_voucher_lines
               (id, voucher_id, account_id, debit, credit, party_type, party_id, description, cost_center_id, expense_item_id, line_no)
             VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .bind(
            genId("vln"), id, l.account_id, l.debit, l.credit,
            l.party_type ?? null, l.party_id ?? null, l.description ?? null,
            l.cost_center_id ?? null, l.expense_item_id ?? null, i + 1,
          ),
      );
    });
  }
  await db.batch(stmts);

  const after = await one<VoucherRow>(db, `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ?`, id);
  const lines = await all<LineRow>(
    db,
    "SELECT * FROM accounting_voucher_lines WHERE voucher_id = ? ORDER BY line_no ASC",
    id,
  );
  await writeAudit(c.env.PLATFORM_DB, {
    action: "voucher.update",
    actor_user_id: user.id,
    target_type: "Voucher",
    target_id: id,
    company_id: companyId,
    before,
    after,
    ip: ipOf(c),
  });
  return ok(c, { item: after, lines });
});

// ---------------------------------------------------------------------------
// POST /:id/post — ghi sổ (draft→posted). Engine: validate → cấp số → sinh GL →
// set posted, tất cả trong 1 D1 batch. 409/422 nếu kỳ đóng/không cân.
// ---------------------------------------------------------------------------
voucherRoutes.post("/:id/post", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<VoucherRow>(
    db,
    `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ? AND company_id = ?`,
    id, companyId,
  );
  const { voucher, gl_entries } = await postVoucher(db, companyId, id, user.id);

  await writeAudit(c.env.PLATFORM_DB, {
    action: "voucher.posted",
    actor_user_id: user.id,
    target_type: "Voucher",
    target_id: id,
    company_id: companyId,
    before,
    after: voucher,
    ip: ipOf(c),
  });
  return ok(c, { item: voucher, gl_entries });
});

// ---------------------------------------------------------------------------
// POST /:id/cancel — hủy = bút toán đảo (posted→cancelled). cancel_reason bắt buộc.
// ---------------------------------------------------------------------------
const cancelSchema = z.object({
  cancel_reason: z.string().trim().min(1, "Vui lòng nhập lý do hủy."),
});

voucherRoutes.post("/:id/cancel", requirePermission(RESOURCE, "delete"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, cancelSchema);

  const before = await one<VoucherRow>(
    db,
    `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ? AND company_id = ?`,
    id, companyId,
  );
  const { voucher, reversal_entries } = await cancelVoucher(db, companyId, id, body.cancel_reason, user.id, user.roles);

  await writeAudit(c.env.PLATFORM_DB, {
    action: "voucher.cancelled",
    actor_user_id: user.id,
    target_type: "Voucher",
    target_id: id,
    company_id: companyId,
    before,
    after: voucher,
    ip: ipOf(c),
  });
  return ok(c, { item: voucher, reversal_entries });
});
