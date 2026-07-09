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

const RESOURCE = "Party";

const PARTY_TYPE = z.enum(["customer", "supplier", "employee", "other"]);

type PartyRow = {
  id: string;
  company_id: string;
  party_type: string;
  code: string;
  name: string;
  tax_code: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  status: string;
  // Phase 2 (0016): field mở rộng theo MISA — đều nullable.
  is_organization: number | null;
  group_id: string | null;
  salesperson_id: string | null;
  credit_limit: number | null;
  payment_days: number | null;
  payment_term_id: string | null;
  ar_account_id: string | null;
  ap_account_id: string | null;
  foreign_name: string | null;
  contact_person: string | null;
  website: string | null;
  invoice_email: string | null;
  bank_account: string | null;
  id_number: string | null;
  is_internal: number | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

// Cột mở rộng — dùng chung cho SELECT + INSERT + UPDATE. Phase 2 (0016) + Nhân viên (0020).
const EXTRA_COLS = [
  "is_organization", "group_id", "salesperson_id", "credit_limit", "payment_days",
  "payment_term_id", "ar_account_id", "ap_account_id", "foreign_name", "contact_person",
  "website", "invoice_email", "bank_account", "id_number", "is_internal",
  // Nhân viên 1:1 MISA (0020)
  "birth_date", "gender", "department_id", "job_title", "id_issue_date", "id_issue_place",
  "passport_number", "landline", "base_salary", "salary_coefficient", "insurance_salary",
  "allowance", "personal_tax_code", "dependents_count", "contract_type", "salary_account_id",
  "bank_id", "bank_branch", "is_customer", "is_supplier",
  // Đào sâu Khách hàng/NCC 1:1 MISA (0027)
  "budget_unit_code", "legal_rep", "parent_party_id", "contact_title", "contact_email",
  "contact_phone", "note", "ext_label_1", "ext_value_1", "ext_label_2", "ext_value_2",
  "ext_label_3", "ext_value_3", "ext_label_4", "ext_value_4", "ext_label_5", "ext_value_5",
] as const;

const SELECT_COLS =
  "id, company_id, party_type, code, name, tax_code, phone, email, address, status, " +
  EXTRA_COLS.join(", ") +
  ", deleted_at, created_at, updated_at";

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

/** Đã phát sinh chứng từ chưa (chặn xóa) — dò party_id ở header + line chứng từ. */
async function partyHasVoucher(db: D1Database, companyId: string, partyId: string): Promise<boolean> {
  const hdr = await one<{ n: number }>(
    db,
    "SELECT COUNT(*) AS n FROM accounting_vouchers WHERE company_id = ? AND party_id = ?",
    companyId, partyId,
  );
  if (hdr && hdr.n > 0) return true;
  const line = await one<{ n: number }>(
    db,
    "SELECT COUNT(*) AS n FROM general_ledger_entries WHERE company_id = ? AND party_id = ?",
    companyId, partyId,
  );
  return !!line && line.n > 0;
}

export const partyRoutes = new Hono<AppEnv>();

// Mọi route: đăng nhập + resolve company (X-Company-Id / ?company_id).
partyRoutes.use("*", authMiddleware);
partyRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET / — danh sách đối tượng của company. Lọc party_type + tìm kiếm (code/name/tax/phone).
// ---------------------------------------------------------------------------
const listQuerySchema = z.object({
  company_id: z.string().optional(), // đọc bởi resolveCompany
  party_type: PARTY_TYPE.optional(),
  status: z.enum(["active", "inactive"]).optional(),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(200),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

partyRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, listQuerySchema);

  const where: string[] = ["company_id = ?", "deleted_at IS NULL"];
  const params: unknown[] = [companyId];
  if (query.party_type) {
    where.push("party_type = ?");
    params.push(query.party_type);
  }
  if (query.status) {
    where.push("status = ?");
    params.push(query.status);
  }
  if (query.q && query.q.trim()) {
    where.push("(code LIKE ? OR name LIKE ? OR tax_code LIKE ? OR phone LIKE ?)");
    const like = `%${query.q.trim()}%`;
    params.push(like, like, like, like);
  }
  const whereSql = where.join(" AND ");

  const totalRow = await one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM parties WHERE ${whereSql}`,
    ...params,
  );
  const total = totalRow?.n ?? 0;

  const items = await all<PartyRow>(
    db,
    `SELECT ${SELECT_COLS} FROM parties WHERE ${whereSql}
      ORDER BY party_type ASC, code ASC LIMIT ? OFFSET ?`,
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
// GET /:id — chi tiết 1 đối tượng.
// ---------------------------------------------------------------------------
partyRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const row = await one<PartyRow>(
    db,
    `SELECT ${SELECT_COLS} FROM parties WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
    c.req.param("id"), companyId,
  );
  if (!row) throw new ApiError("PARTY_NOT_FOUND", 404);
  return ok(c, { item: row });
});

// ---------------------------------------------------------------------------
// POST / — tạo đối tượng. UNIQUE(company_id, party_type, code).
// ---------------------------------------------------------------------------
// Phase 2 (0016): fragment field mở rộng — dùng chung create + update, đều optional/nullable.
const extraShape = {
  is_organization: z.coerce.number().int().min(0).max(1).nullable().optional(),
  group_id: z.string().trim().max(64).nullable().optional(),
  salesperson_id: z.string().trim().max(64).nullable().optional(),
  credit_limit: z.coerce.number().int().min(0).nullable().optional(),
  payment_days: z.coerce.number().int().min(0).max(3650).nullable().optional(),
  payment_term_id: z.string().trim().max(64).nullable().optional(),
  ar_account_id: z.string().trim().max(64).nullable().optional(),
  ap_account_id: z.string().trim().max(64).nullable().optional(),
  foreign_name: z.string().trim().max(255).nullable().optional(),
  contact_person: z.string().trim().max(255).nullable().optional(),
  website: z.string().trim().max(255).nullable().optional(),
  invoice_email: z.string().trim().max(255).nullable().optional(),
  bank_account: z.string().trim().max(64).nullable().optional(),
  id_number: z.string().trim().max(64).nullable().optional(),
  is_internal: z.coerce.number().int().min(0).max(1).nullable().optional(),
  // Nhân viên 1:1 MISA (0020)
  birth_date: z.string().trim().max(10).nullable().optional(),
  gender: z.enum(["male", "female"]).nullable().optional(),
  department_id: z.string().trim().max(64).nullable().optional(),
  job_title: z.string().trim().max(128).nullable().optional(),
  id_issue_date: z.string().trim().max(10).nullable().optional(),
  id_issue_place: z.string().trim().max(255).nullable().optional(),
  passport_number: z.string().trim().max(64).nullable().optional(),
  landline: z.string().trim().max(64).nullable().optional(),
  base_salary: z.coerce.number().int().min(0).nullable().optional(),
  salary_coefficient: z.coerce.number().int().min(0).nullable().optional(),
  insurance_salary: z.coerce.number().int().min(0).nullable().optional(),
  allowance: z.coerce.number().int().min(0).nullable().optional(),
  personal_tax_code: z.string().trim().max(64).nullable().optional(),
  dependents_count: z.coerce.number().int().min(0).max(50).nullable().optional(),
  contract_type: z.string().trim().max(32).nullable().optional(),
  salary_account_id: z.string().trim().max(64).nullable().optional(),
  bank_id: z.string().trim().max(64).nullable().optional(),
  bank_branch: z.string().trim().max(255).nullable().optional(),
  is_customer: z.coerce.number().int().min(0).max(1).nullable().optional(),
  is_supplier: z.coerce.number().int().min(0).max(1).nullable().optional(),
  // Đào sâu Khách hàng/NCC 1:1 MISA (0027)
  budget_unit_code: z.string().trim().max(64).nullable().optional(),
  legal_rep: z.string().trim().max(255).nullable().optional(),
  parent_party_id: z.string().trim().max(64).nullable().optional(),
  contact_title: z.string().trim().max(32).nullable().optional(),
  contact_email: z.string().trim().max(255).nullable().optional(),
  contact_phone: z.string().trim().max(64).nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  ext_label_1: z.string().trim().max(64).nullable().optional(),
  ext_value_1: z.string().trim().max(255).nullable().optional(),
  ext_label_2: z.string().trim().max(64).nullable().optional(),
  ext_value_2: z.string().trim().max(255).nullable().optional(),
  ext_label_3: z.string().trim().max(64).nullable().optional(),
  ext_value_3: z.string().trim().max(255).nullable().optional(),
  ext_label_4: z.string().trim().max(64).nullable().optional(),
  ext_value_4: z.string().trim().max(255).nullable().optional(),
  ext_label_5: z.string().trim().max(64).nullable().optional(),
  ext_value_5: z.string().trim().max(255).nullable().optional(),
};

const createSchema = z.object({
  party_type: PARTY_TYPE,
  code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(255),
  tax_code: z.string().trim().max(64).nullable().optional(),
  phone: z.string().trim().max(64).nullable().optional(),
  email: z.string().trim().max(255).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  status: z.enum(["active", "inactive"]).optional(),
  ...extraShape,
});

partyRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);

  const dup = await one<{ id: string }>(
    db,
    "SELECT id FROM parties WHERE company_id = ? AND party_type = ? AND code = ?",
    companyId, body.party_type, body.code,
  );
  if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Mã đối tượng đã tồn tại (theo loại đối tượng).");

  const id = genId("pty");
  const now = nowIso();
  const bodyRec = body as Record<string, unknown>;
  const extraVals = EXTRA_COLS.map((k) => bodyRec[k] ?? null);
  await run(
    db,
    `INSERT INTO parties
       (id, company_id, party_type, code, name, tax_code, phone, email, address, status, ${EXTRA_COLS.join(", ")}, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,${EXTRA_COLS.map(() => "?").join(",")},?,?)`,
    id,
    companyId,
    body.party_type,
    body.code,
    body.name,
    body.tax_code ?? null,
    body.phone ?? null,
    body.email ?? null,
    body.address ?? null,
    body.status ?? "active",
    ...extraVals,
    now,
    now,
  );

  const created = await one<PartyRow>(db, `SELECT ${SELECT_COLS} FROM parties WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "party.create",
    actor_user_id: user.id,
    target_type: "Party",
    target_id: id,
    company_id: companyId,
    after: created,
    ip: ipOf(c),
  });
  return ok(c, { item: created }, 201);
});

// ---------------------------------------------------------------------------
// PUT /:id — cập nhật đối tượng (partial). Đổi code/party_type kiểm trùng UNIQUE.
// ---------------------------------------------------------------------------
const updateSchema = z
  .object({
    party_type: PARTY_TYPE.optional(),
    code: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(255).optional(),
    tax_code: z.string().trim().max(64).nullable().optional(),
    phone: z.string().trim().max(64).nullable().optional(),
    email: z.string().trim().max(255).nullable().optional(),
    address: z.string().trim().max(500).nullable().optional(),
    status: z.enum(["active", "inactive"]).optional(),
    ...extraShape,
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Không có trường nào để cập nhật." });

partyRoutes.put("/:id", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<PartyRow>(
    db,
    `SELECT ${SELECT_COLS} FROM parties WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
    id, companyId,
  );
  if (!before) throw new ApiError("PARTY_NOT_FOUND", 404);

  const body = await parseBody(c, updateSchema);

  const nextType = body.party_type ?? before.party_type;
  const nextCode = body.code ?? before.code;
  if ((body.party_type !== undefined || body.code !== undefined) &&
      (nextType !== before.party_type || nextCode !== before.code)) {
    const dup = await one<{ id: string }>(
      db,
      "SELECT id FROM parties WHERE company_id = ? AND party_type = ? AND code = ? AND id <> ?",
      companyId, nextType, nextCode, id,
    );
    if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Mã đối tượng đã tồn tại (theo loại đối tượng).");
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  const put = (col: string, val: unknown) => {
    sets.push(`${col} = ?`);
    params.push(val);
  };
  if (body.party_type !== undefined) put("party_type", body.party_type);
  if (body.code !== undefined) put("code", body.code);
  if (body.name !== undefined) put("name", body.name);
  if (body.tax_code !== undefined) put("tax_code", body.tax_code);
  if (body.phone !== undefined) put("phone", body.phone);
  if (body.email !== undefined) put("email", body.email);
  if (body.address !== undefined) put("address", body.address);
  if (body.status !== undefined) put("status", body.status);
  const bodyRec = body as Record<string, unknown>;
  for (const k of EXTRA_COLS) {
    if (bodyRec[k] !== undefined) put(k, bodyRec[k]);
  }

  if (sets.length === 0) return ok(c, { item: before });

  put("updated_at", nowIso());
  params.push(id, companyId);
  await run(
    db,
    `UPDATE parties SET ${sets.join(", ")} WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
    ...params,
  );

  const after = await one<PartyRow>(db, `SELECT ${SELECT_COLS} FROM parties WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "party.update",
    actor_user_id: user.id,
    target_type: "Party",
    target_id: id,
    company_id: companyId,
    before,
    after,
    ip: ipOf(c),
  });
  return ok(c, { item: after });
});

// ---------------------------------------------------------------------------
// DELETE /:id — xóa mềm. Chặn nếu đã phát sinh chứng từ.
// ---------------------------------------------------------------------------
partyRoutes.delete("/:id", requirePermission(RESOURCE, "delete"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<PartyRow>(
    db,
    `SELECT ${SELECT_COLS} FROM parties WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
    id, companyId,
  );
  if (!before) throw new ApiError("PARTY_NOT_FOUND", 404);

  if (await partyHasVoucher(db, companyId, id)) throw new ApiError("PARTY_IN_USE", 409);

  const now = nowIso();
  await run(
    db,
    "UPDATE parties SET deleted_at = ?, status = 'inactive', updated_at = ? WHERE id = ? AND company_id = ? AND deleted_at IS NULL",
    now, now, id, companyId,
  );
  await writeAudit(c.env.PLATFORM_DB, {
    action: "party.delete",
    actor_user_id: user.id,
    target_type: "Party",
    target_id: id,
    company_id: companyId,
    before,
    after: { ...before, deleted_at: now, status: "inactive" },
    ip: ipOf(c),
  });
  return ok(c, { ok: true });
});

// ---------------------------------------------------------------------------
// Người phụ thuộc giảm trừ TNCN của nhân viên (child table employee_dependents).
// GET /:id/dependents · PUT /:id/dependents (thay toàn bộ danh sách).
// ---------------------------------------------------------------------------
// Cột người phụ thuộc (0020 + khai sinh/giấy tờ 0021) — dùng chung SELECT + INSERT.
const DEP_COLS = [
  "full_name", "relationship", "tax_code", "birth_date", "deduction_from", "deduction_to",
  "nationality", "document_type", "document_number",
  "birth_book_no", "birth_country", "birth_province", "birth_district", "birth_ward",
] as const;

partyRoutes.get("/:id/dependents", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const rows = await all(
    db,
    `SELECT id, ${DEP_COLS.join(", ")} FROM employee_dependents WHERE company_id = ? AND employee_id = ? ORDER BY created_at ASC`,
    companyId, c.req.param("id"),
  );
  return ok(c, { items: rows });
});

const dependentSchema = z.object({
  full_name: z.string().trim().min(1).max(255),
  relationship: z.string().trim().max(64).nullable().optional(),
  tax_code: z.string().trim().max(64).nullable().optional(),
  birth_date: z.string().trim().max(10).nullable().optional(),
  deduction_from: z.string().trim().max(10).nullable().optional(),
  deduction_to: z.string().trim().max(10).nullable().optional(),
  nationality: z.string().trim().max(64).nullable().optional(),
  document_type: z.string().trim().max(32).nullable().optional(),
  document_number: z.string().trim().max(64).nullable().optional(),
  birth_book_no: z.string().trim().max(64).nullable().optional(),
  birth_country: z.string().trim().max(128).nullable().optional(),
  birth_province: z.string().trim().max(128).nullable().optional(),
  birth_district: z.string().trim().max(128).nullable().optional(),
  birth_ward: z.string().trim().max(128).nullable().optional(),
});
const dependentsSchema = z.object({ items: z.array(dependentSchema).max(50) });

partyRoutes.put("/:id/dependents", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const employeeId = c.req.param("id");
  const emp = await one<{ id: string }>(db, "SELECT id FROM parties WHERE id = ? AND company_id = ? AND deleted_at IS NULL", employeeId, companyId);
  if (!emp) throw new ApiError("PARTY_NOT_FOUND", 404);
  const body = await parseBody(c, dependentsSchema);
  const now = nowIso();
  const stmts = [db.prepare("DELETE FROM employee_dependents WHERE company_id = ? AND employee_id = ?").bind(companyId, employeeId)];
  for (const d of body.items) {
    const rec = d as Record<string, unknown>;
    stmts.push(
      db.prepare(
        `INSERT INTO employee_dependents (id, company_id, employee_id, ${DEP_COLS.join(", ")}, created_at, updated_at)
         VALUES (?,?,?,${DEP_COLS.map(() => "?").join(",")},?,?)`,
      ).bind(genId("dep"), companyId, employeeId, ...DEP_COLS.map((k) => rec[k] ?? null), now, now),
    );
  }
  await db.batch(stmts);
  return ok(c, { count: body.items.length });
});

// ---------------------------------------------------------------------------
// Tài khoản ngân hàng của nhân viên (child table employee_bank_accounts) — LƯỚI
// NHIỀU DÒNG 1:1 MISA. GET /:id/bank-accounts · PUT /:id/bank-accounts (thay toàn bộ).
// Dòng đầu tiên đồng bộ ngược lên parties.bank_account/bank_id/bank_branch (backward-compat).
// ---------------------------------------------------------------------------
const BANK_COLS = ["account_number", "bank_id", "branch", "province"] as const;

partyRoutes.get("/:id/bank-accounts", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const rows = await all(
    db,
    `SELECT id, ${BANK_COLS.join(", ")} FROM employee_bank_accounts WHERE company_id = ? AND employee_id = ? ORDER BY created_at ASC`,
    companyId, c.req.param("id"),
  );
  return ok(c, { items: rows });
});

const bankAccountSchema = z.object({
  account_number: z.string().trim().max(64).nullable().optional(),
  bank_id: z.string().trim().max(64).nullable().optional(),
  branch: z.string().trim().max(255).nullable().optional(),
  province: z.string().trim().max(128).nullable().optional(),
});
const bankAccountsSchema = z.object({ items: z.array(bankAccountSchema).max(20) });

partyRoutes.put("/:id/bank-accounts", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const employeeId = c.req.param("id");
  const emp = await one<{ id: string }>(db, "SELECT id FROM parties WHERE id = ? AND company_id = ? AND deleted_at IS NULL", employeeId, companyId);
  if (!emp) throw new ApiError("PARTY_NOT_FOUND", 404);
  const body = await parseBody(c, bankAccountsSchema);
  const now = nowIso();
  const stmts = [db.prepare("DELETE FROM employee_bank_accounts WHERE company_id = ? AND employee_id = ?").bind(companyId, employeeId)];
  for (const b of body.items) {
    const rec = b as Record<string, unknown>;
    stmts.push(
      db.prepare(
        `INSERT INTO employee_bank_accounts (id, company_id, employee_id, ${BANK_COLS.join(", ")}, created_at, updated_at)
         VALUES (?,?,?,${BANK_COLS.map(() => "?").join(",")},?,?)`,
      ).bind(genId("ebank"), companyId, employeeId, ...BANK_COLS.map((k) => rec[k] ?? null), now, now),
    );
  }
  // Đồng bộ dòng đầu lên parties (backward-compat: payroll/chứng từ đọc bank_account đơn).
  const first = body.items[0];
  stmts.push(
    db.prepare("UPDATE parties SET bank_account = ?, bank_id = ?, bank_branch = ?, updated_at = ? WHERE id = ? AND company_id = ?")
      .bind(first?.account_number ?? null, first?.bank_id ?? null, first?.branch ?? null, now, employeeId, companyId),
  );
  await db.batch(stmts);
  return ok(c, { count: body.items.length });
});

// ---------------------------------------------------------------------------
// Địa chỉ giao hàng của KH/NCC (child table party_shipping_addresses) — LƯỚI
// NHIỀU DÒNG 1:1 MISA tab "Địa chỉ khác". GET · PUT (thay toàn bộ). (0027)
// ---------------------------------------------------------------------------
const SHIP_COLS = ["recipient", "phone", "address", "province", "district", "ward", "is_default"] as const;

partyRoutes.get("/:id/shipping-addresses", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const rows = await all(
    db,
    `SELECT id, ${SHIP_COLS.join(", ")} FROM party_shipping_addresses WHERE company_id = ? AND party_id = ? ORDER BY created_at ASC`,
    companyId, c.req.param("id"),
  );
  return ok(c, { items: rows });
});

const shippingAddressSchema = z.object({
  recipient: z.string().trim().max(255).nullable().optional(),
  phone: z.string().trim().max(64).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  province: z.string().trim().max(128).nullable().optional(),
  district: z.string().trim().max(128).nullable().optional(),
  ward: z.string().trim().max(128).nullable().optional(),
  is_default: z.coerce.number().int().min(0).max(1).nullable().optional(),
});
const shippingAddressesSchema = z.object({ items: z.array(shippingAddressSchema).max(50) });

partyRoutes.put("/:id/shipping-addresses", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const partyId = c.req.param("id");
  const p = await one<{ id: string }>(db, "SELECT id FROM parties WHERE id = ? AND company_id = ? AND deleted_at IS NULL", partyId, companyId);
  if (!p) throw new ApiError("PARTY_NOT_FOUND", 404);
  const body = await parseBody(c, shippingAddressesSchema);
  const now = nowIso();
  const stmts = [db.prepare("DELETE FROM party_shipping_addresses WHERE company_id = ? AND party_id = ?").bind(companyId, partyId)];
  for (const s of body.items) {
    const rec = s as Record<string, unknown>;
    stmts.push(
      db.prepare(
        `INSERT INTO party_shipping_addresses (id, company_id, party_id, ${SHIP_COLS.join(", ")}, created_at, updated_at)
         VALUES (?,?,?,${SHIP_COLS.map(() => "?").join(",")},?,?)`,
      ).bind(genId("pship"), companyId, partyId, ...SHIP_COLS.map((k) => rec[k] ?? null), now, now),
    );
  }
  await db.batch(stmts);
  return ok(c, { count: body.items.length });
});
