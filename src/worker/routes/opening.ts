import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all, run } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { writeAudit } from "../lib/audit";
import { parseBody } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { assertAccountsPostable, postVoucher, VOUCHER_COLS, type VoucherRow } from "../lib/posting";

/**
 * Số dư đầu kỳ (doc 45 §9) — bút toán mở sổ = voucher đặc biệt is_opening=1
 * (voucher_type JV). Cân Nợ=Có bắt buộc để POST. Không phá bất biến kế toán kép.
 */
const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const money = z.number().int().min(0);

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

/** Nhóm hiển thị theo tiền tố TK (doc 45 §9.1). */
const GROUPS: Array<{ key: string; label: string; prefixes: string[]; party: boolean }> = [
  { key: "cash", label: "Tiền mặt", prefixes: ["111"], party: false },
  { key: "bank", label: "Tiền gửi ngân hàng", prefixes: ["112"], party: false },
  { key: "receivable_131", label: "Phải thu khách hàng (131)", prefixes: ["131"], party: true },
  { key: "payable_331", label: "Phải trả người bán (331)", prefixes: ["331"], party: true },
];

export const openingRoutes = new Hono<AppEnv>();
openingRoutes.use("*", authMiddleware);
openingRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET /status — tiến độ + cân đối số dư đầu kỳ (từ GL của voucher is_opening=1).
// ---------------------------------------------------------------------------
openingRoutes.get("/status", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");

  type Agg = {
    account_number: string | null;
    debit: number;
    credit: number;
    party_type: string | null;
    party_id: string | null;
  };
  const rows = await all<Agg>(
    db,
    `SELECT a.account_number AS account_number, g.debit AS debit, g.credit AS credit,
            g.party_type AS party_type, g.party_id AS party_id
       FROM general_ledger_entries g
       JOIN accounting_vouchers v ON v.id = g.voucher_id AND v.is_opening = 1
       JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ?`,
    companyId,
  );

  let totalDebit = 0;
  let totalCredit = 0;
  const groupState = GROUPS.map((gp) => ({ ...gp, debit: 0, credit: 0, parties: new Set<string>(), count: 0 }));
  let otherDebit = 0;
  let otherCredit = 0;
  let otherCount = 0;

  for (const r of rows) {
    totalDebit += r.debit;
    totalCredit += r.credit;
    const num = r.account_number ?? "";
    const gp = groupState.find((g) => g.prefixes.some((p) => num.startsWith(p)));
    if (gp) {
      gp.debit += r.debit;
      gp.credit += r.credit;
      gp.count += 1;
      if (r.party_id) gp.parties.add(r.party_id);
    } else {
      otherDebit += r.debit;
      otherCredit += r.credit;
      otherCount += 1;
    }
  }

  const groups = groupState.map((g) => ({
    key: g.key,
    label: g.label,
    status: g.count > 0 ? "done" : "empty",
    party_count: g.parties.size,
    net_balance: g.debit - g.credit,
  }));
  groups.push({
    key: "other",
    label: "Tài khoản khác",
    status: otherCount > 0 ? "done" : "empty",
    party_count: 0,
    net_balance: otherDebit - otherCredit,
  });

  return ok(c, {
    total_debit: totalDebit,
    total_credit: totalCredit,
    balanced: totalDebit === totalCredit && totalDebit > 0,
    groups,
  });
});

const lineSchema = z.object({
  account_id: z.string().min(1),
  debit: money.optional().default(0),
  credit: money.optional().default(0),
  party_type: z.string().trim().max(64).nullable().optional(),
  party_id: z.string().trim().max(128).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
});

const createSchema = z.object({
  opening_date: z.string().regex(DATE_RE),
  remarks: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(lineSchema).min(1),
  post: z.boolean().optional().default(false),
});

// ---------------------------------------------------------------------------
// POST / — nhập tay số dư đầu kỳ. Tạo voucher is_opening=1; ?post → ghi sổ luôn.
// ---------------------------------------------------------------------------
openingRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);

  await assertAccountsPostable(db, companyId, body.lines.map((l) => l.account_id));

  const id = genId("vch");
  const now = nowIso();
  let totalDebit = 0;
  let totalCredit = 0;
  for (const l of body.lines) {
    totalDebit += l.debit;
    totalCredit += l.credit;
  }
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO accounting_vouchers
           (id, company_id, voucher_type, voucher_no, posting_date, status, is_opening,
            total_debit, total_credit, remarks, created_by, created_at, updated_at)
         VALUES (?,?, 'JV', NULL, ?, 'draft', 1, ?,?,?,?,?,?)`,
      )
      .bind(id, companyId, body.opening_date, totalDebit, totalCredit,
        body.remarks ?? "Số dư đầu kỳ", user.id, now, now),
  ];
  body.lines.forEach((l, i) => {
    stmts.push(
      db
        .prepare(
          `INSERT INTO accounting_voucher_lines
             (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
           VALUES (?,?,?,?,?,?,?,?,?)`,
        )
        .bind(genId("vln"), id, l.account_id, l.debit, l.credit,
          l.party_type ?? null, l.party_id ?? null, l.description ?? null, i + 1),
    );
  });
  await db.batch(stmts);

  if (body.post) {
    // Ghi sổ luôn; nếu fail (chưa có kỳ/khóa sổ/chưa cân) → XÓA draft mồ côi rồi ném lỗi.
    try {
      const { voucher, gl_entries } = await postVoucher(db, companyId, id, user.id);
      await writeAudit(c.env.PLATFORM_DB, {
        action: "opening.posted", actor_user_id: user.id, target_type: "Voucher",
        target_id: id, company_id: companyId, after: { voucher_id: id, opening: true, posted: true }, ip: ipOf(c),
      });
      return ok(c, { item: voucher, gl_entries, posted: true }, 201);
    } catch (e) {
      await run(db, "DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'", id, companyId);
      throw e;
    }
  }

  await writeAudit(c.env.PLATFORM_DB, {
    action: "opening.create", actor_user_id: user.id, target_type: "Voucher",
    target_id: id, company_id: companyId, after: { voucher_id: id, opening: true, posted: false }, ip: ipOf(c),
  });
  const created = await one<VoucherRow>(db, `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ?`, id);
  return ok(c, { item: created, posted: false }, 201);
});

// ---------------------------------------------------------------------------
// POST /import — nhập số dư đầu kỳ từ bảng (rows đã map cột ở FE). Validate trước
// khi ghi; lỗi → 422 IMPORT_VALIDATION_FAILED kèm details.errors.
// ---------------------------------------------------------------------------
const importRow = z.object({
  account_number: z.string().trim().min(1),
  debit: money.optional().default(0),
  credit: money.optional().default(0),
  party_code: z.string().trim().max(64).nullable().optional(),
});
const importSchema = z.object({
  opening_date: z.string().regex(DATE_RE),
  rows: z.array(importRow).min(1),
  post: z.boolean().optional().default(false),
});

openingRoutes.post("/import", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, importSchema);

  const errors: Array<{ row: number; code: string; message: string }> = [];
  const lines: Array<{ account_id: string; debit: number; credit: number; party_type: string | null; party_id: string | null }> = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (let i = 0; i < body.rows.length; i++) {
    const r = body.rows[i];
    const acc = await one<{ id: string; is_group: number; status: string }>(
      db,
      "SELECT id, is_group, status FROM accounts WHERE company_id = ? AND account_number = ? AND deleted_at IS NULL",
      companyId, r.account_number,
    );
    if (!acc) { errors.push({ row: i + 1, code: "ACCOUNT_NOT_FOUND", message: `Không có TK số hiệu ${r.account_number}` }); continue; }
    if (acc.is_group === 1) { errors.push({ row: i + 1, code: "ACCOUNT_IS_GROUP", message: `TK ${r.account_number} là tổng hợp` }); continue; }
    if (acc.status !== "active") { errors.push({ row: i + 1, code: "ACCOUNT_INACTIVE", message: `TK ${r.account_number} ngừng dùng` }); continue; }
    if ((r.debit > 0) === (r.credit > 0)) {
      errors.push({ row: i + 1, code: "LINE_NOT_XOR", message: `Dòng ${i + 1} phải ghi Nợ HOẶC Có` }); continue;
    }
    let partyType: string | null = null;
    let partyId: string | null = null;
    if (r.party_code) {
      const p = await one<{ id: string; party_type: string }>(
        db, "SELECT id, party_type FROM parties WHERE company_id = ? AND code = ? AND deleted_at IS NULL LIMIT 1",
        companyId, r.party_code,
      );
      if (!p) { errors.push({ row: i + 1, code: "PARTY_NOT_FOUND", message: `Không có đối tượng mã ${r.party_code}` }); continue; }
      partyId = p.id;
      partyType = p.party_type;
    }
    totalDebit += r.debit;
    totalCredit += r.credit;
    lines.push({ account_id: acc.id, debit: r.debit, credit: r.credit, party_type: partyType, party_id: partyId });
  }

  const balanced = totalDebit === totalCredit && totalDebit > 0;
  if (errors.length > 0) {
    throw new ApiError("IMPORT_VALIDATION_FAILED", 422, "Dữ liệu nhập khẩu có lỗi.", { errors, balanced });
  }

  // post=false → DRY-RUN (chỉ kiểm tra, KHÔNG ghi gì) phục vụ bước "Kiểm tra" của wizard.
  if (!body.post) {
    return ok(c, {
      imported: lines.length, errors: [], balanced, dry_run: true, posted: false,
      total_debit: totalDebit, total_credit: totalCredit,
    });
  }
  // post=true → phải cân Nợ=Có mới ghi sổ được.
  if (!balanced) {
    throw new ApiError("IMPORT_VALIDATION_FAILED", 422, "Số dư chưa cân (tổng Nợ ≠ tổng Có).", { errors: [], balanced: false });
  }

  // Ghi voucher mở sổ (giống nhập tay) rồi ghi sổ luôn.
  const id = genId("vch");
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO accounting_vouchers
           (id, company_id, voucher_type, voucher_no, posting_date, status, is_opening,
            total_debit, total_credit, remarks, created_by, created_at, updated_at)
         VALUES (?,?, 'JV', NULL, ?, 'draft', 1, ?,?, 'Số dư đầu kỳ (nhập khẩu)', ?,?,?)`,
      )
      .bind(id, companyId, body.opening_date, totalDebit, totalCredit, user.id, now, now),
  ];
  lines.forEach((l, i) => {
    stmts.push(
      db
        .prepare(
          `INSERT INTO accounting_voucher_lines
             (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
           VALUES (?,?,?,?,?,?,?, NULL, ?)`,
        )
        .bind(genId("vln"), id, l.account_id, l.debit, l.credit, l.party_type, l.party_id, i + 1),
    );
  });
  await db.batch(stmts);

  // Tới đây chắc chắn body.post=true & balanced (dry-run/lệch đã return/throw ở trên) → ghi sổ,
  // fail thì XÓA draft mồ côi rồi ném lỗi.
  try {
    await postVoucher(db, companyId, id, user.id);
  } catch (e) {
    await run(db, "DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'", id, companyId);
    throw e;
  }
  await writeAudit(c.env.PLATFORM_DB, {
    action: "opening.import", actor_user_id: user.id, target_type: "Voucher",
    target_id: id, company_id: companyId, after: { imported: lines.length, posted: true }, ip: ipOf(c),
  });
  return ok(c, { imported: lines.length, errors: [], balanced, voucher_id: id, posted: true }, 201);
});
