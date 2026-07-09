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

const RESOURCE = "Account";

const ACCOUNT_TYPE = z.enum(["asset", "liability", "equity", "income", "expense"]);
const ROOT_TYPE = z.enum(["Asset", "Liability", "Equity", "Income", "Expense"]);

type AccountRow = {
  id: string;
  company_id: string;
  account_code: string;
  account_number: string | null;
  account_name: string;
  account_type: string | null;
  root_type: string | null;
  parent_account_id: string | null;
  is_group: number;
  currency: string;
  status: string;
  // Khối 3 (0025): chi tiết TK 1:1 MISA — đều nullable.
  description: string | null; english_name: string | null; chinese_name: string | null; korean_name: string | null;
  nature: string | null; is_foreign_currency: number | null;
  track_party: number | null; track_cost_center: number | null; track_sales_order: number | null;
  track_purchase_contract: number | null; track_dept: number | null; track_cashflow: number | null;
  track_bank_account: number | null; track_project: number | null; track_sales_contract: number | null;
  track_expense_item: number | null; track_stat_code: number | null; track_config: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

type AccountNode = AccountRow & { children: AccountNode[] };

// Cột chi tiết (0025) — dùng chung SELECT + INSERT + UPDATE.
const ACCOUNT_EXTRA = [
  "description", "english_name", "chinese_name", "korean_name", "nature", "is_foreign_currency",
  "track_party", "track_cost_center", "track_sales_order", "track_purchase_contract", "track_dept",
  "track_cashflow", "track_bank_account", "track_project", "track_sales_contract", "track_expense_item", "track_stat_code",
  "track_config", // JSON mức kiểm tra từng chiều (warn/required) — 0026
] as const;

const SELECT_COLS =
  "id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, " +
  ACCOUNT_EXTRA.join(", ") +
  ", deleted_at, created_at, updated_at";

// Fragment zod dùng chung create + update (đều optional/nullable).
const flag = () => z.coerce.number().int().min(0).max(1).nullable().optional();
const accountExtraShape = {
  description: z.string().trim().max(500).nullable().optional(),
  english_name: z.string().trim().max(255).nullable().optional(),
  chinese_name: z.string().trim().max(255).nullable().optional(),
  korean_name: z.string().trim().max(255).nullable().optional(),
  nature: z.enum(["debit", "credit", "dual", "none"]).nullable().optional(),
  is_foreign_currency: flag(),
  track_party: flag(), track_cost_center: flag(), track_sales_order: flag(),
  track_purchase_contract: flag(), track_dept: flag(), track_cashflow: flag(),
  track_bank_account: flag(), track_project: flag(), track_sales_contract: flag(),
  track_expense_item: flag(), track_stat_code: flag(),
  track_config: z.string().max(2000).nullable().optional(), // JSON mức kiểm tra
};

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

/** Đã phát sinh sổ cái chưa (khóa sửa số hiệu / chặn xóa). */
async function accountHasGl(db: D1Database, companyId: string, accountId: string): Promise<boolean> {
  const row = await one<{ n: number }>(
    db,
    "SELECT COUNT(*) AS n FROM general_ledger_entries WHERE company_id = ? AND account_id = ?",
    companyId, accountId,
  );
  return !!row && row.n > 0;
}

export const accountRoutes = new Hono<AppEnv>();

// Mọi route: đăng nhập + resolve company (X-Company-Id / ?company_id).
accountRoutes.use("*", authMiddleware);
accountRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET / — danh sách COA của company. include=tree → kèm cây theo parent_account_id.
// ---------------------------------------------------------------------------
const listQuerySchema = z.object({
  company_id: z.string().optional(), // đọc bởi resolveCompany, giữ để không lỗi validate
  root_type: ROOT_TYPE.optional(),
  account_type: ACCOUNT_TYPE.optional(),
  is_group: z.enum(["0", "1"]).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  parent_account_id: z.string().optional(),
  q: z.string().trim().optional(),
  include: z.enum(["tree"]).optional(),
});

accountRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, listQuerySchema);

  const where: string[] = ["company_id = ?", "deleted_at IS NULL"];
  const params: unknown[] = [companyId];
  if (query.root_type) {
    where.push("root_type = ?");
    params.push(query.root_type);
  }
  if (query.account_type) {
    where.push("account_type = ?");
    params.push(query.account_type);
  }
  if (query.is_group) {
    where.push("is_group = ?");
    params.push(Number(query.is_group));
  }
  if (query.status) {
    where.push("status = ?");
    params.push(query.status);
  }
  if (query.parent_account_id) {
    where.push("parent_account_id = ?");
    params.push(query.parent_account_id);
  }
  if (query.q && query.q.trim()) {
    where.push("(account_code LIKE ? OR account_number LIKE ? OR account_name LIKE ?)");
    const like = `%${query.q.trim()}%`;
    params.push(like, like, like);
  }

  const rows = await all<AccountRow>(
    db,
    `SELECT ${SELECT_COLS} FROM accounts WHERE ${where.join(" AND ")}
     ORDER BY account_number ASC, account_code ASC`,
    ...params,
  );

  if (query.include === "tree") {
    const byId = new Map<string, AccountNode>();
    for (const r of rows) byId.set(r.id, { ...r, children: [] });
    const roots: AccountNode[] = [];
    for (const node of byId.values()) {
      const parent = node.parent_account_id ? byId.get(node.parent_account_id) : undefined;
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
    return ok(c, { items: rows, tree: roots });
  }
  return ok(c, { items: rows });
});

// ---------------------------------------------------------------------------
// GET /:id — chi tiết + cờ has_gl (FE khóa field số hiệu nếu đã phát sinh GL).
// ---------------------------------------------------------------------------
accountRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const row = await one<AccountRow>(
    db,
    `SELECT ${SELECT_COLS} FROM accounts WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
    c.req.param("id"), companyId,
  );
  if (!row) throw new ApiError("ACCOUNT_NOT_FOUND", 404);
  const has_gl = await accountHasGl(db, companyId, row.id);
  return ok(c, { item: row, has_gl });
});

// ---------------------------------------------------------------------------
// Helper: xác thực parent tồn tại, cùng company, chưa xóa, không tự tham chiếu.
// ---------------------------------------------------------------------------
async function assertParentValid(
  db: D1Database,
  companyId: string,
  parentId: string | null,
  selfId: string | null,
): Promise<void> {
  if (!parentId) return;
  if (selfId && parentId === selfId) {
    throw new ApiError("VALIDATION_ERROR", 422, "Tài khoản không thể là cha của chính nó.");
  }
  const p = await one<{ id: string }>(
    db,
    "SELECT id FROM accounts WHERE id = ? AND company_id = ? AND deleted_at IS NULL",
    parentId, companyId,
  );
  if (!p) throw new ApiError("ACCOUNT_PARENT_NOT_FOUND", 422);
}

// ---------------------------------------------------------------------------
// POST / — tạo TK (chief/gen theo RBAC). UNIQUE(company_id, account_code).
// ---------------------------------------------------------------------------
const createSchema = z.object({
  account_code: z.string().trim().min(1).max(64),
  account_number: z.string().trim().max(64).nullable().optional(),
  account_name: z.string().trim().min(1).max(255),
  account_type: ACCOUNT_TYPE.nullable().optional(),
  root_type: ROOT_TYPE.nullable().optional(),
  parent_account_id: z.string().min(1).nullable().optional(),
  is_group: z.boolean().optional(),
  currency: z.string().trim().min(1).max(8).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  ...accountExtraShape,
});

accountRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);

  const parentId = body.parent_account_id ?? null;
  await assertParentValid(db, companyId, parentId, null);

  const dup = await one<{ id: string }>(
    db,
    "SELECT id FROM accounts WHERE company_id = ? AND account_code = ?",
    companyId, body.account_code,
  );
  if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Mã tài khoản đã tồn tại trong công ty.");

  const id = genId("acc");
  const now = nowIso();
  const bodyRec = body as Record<string, unknown>;
  const extraVals = ACCOUNT_EXTRA.map((k) => bodyRec[k] ?? null);
  await run(
    db,
    `INSERT INTO accounts
       (id, company_id, account_code, account_number, account_name, account_type, root_type,
        parent_account_id, is_group, currency, status, ${ACCOUNT_EXTRA.join(", ")}, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,${ACCOUNT_EXTRA.map(() => "?").join(",")},?,?)`,
    id,
    companyId,
    body.account_code,
    body.account_number ?? null,
    body.account_name,
    body.account_type ?? null,
    body.root_type ?? null,
    parentId,
    body.is_group ? 1 : 0,
    body.currency ?? "VND",
    body.status ?? "active",
    ...extraVals,
    now,
    now,
  );

  const created = await one<AccountRow>(db, `SELECT ${SELECT_COLS} FROM accounts WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "account.create",
    actor_user_id: user.id,
    target_type: "Account",
    target_id: id,
    company_id: companyId,
    after: created,
    ip: ipOf(c),
  });
  return ok(c, { item: created }, 201);
});

// ---------------------------------------------------------------------------
// PUT /:id — cập nhật TK. CHẶN đổi account_code/account_number/account_type
//            nếu TK đã có general_ledger_entries → 409 ACCOUNT_HAS_GL.
// ---------------------------------------------------------------------------
const updateSchema = z
  .object({
    account_code: z.string().trim().min(1).max(64).optional(),
    account_number: z.string().trim().max(64).nullable().optional(),
    account_name: z.string().trim().min(1).max(255).optional(),
    account_type: ACCOUNT_TYPE.nullable().optional(),
    root_type: ROOT_TYPE.nullable().optional(),
    parent_account_id: z.string().min(1).nullable().optional(),
    is_group: z.boolean().optional(),
    currency: z.string().trim().min(1).max(8).optional(),
    status: z.enum(["active", "inactive"]).optional(),
    ...accountExtraShape,
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Không có trường nào để cập nhật." });

accountRoutes.put("/:id", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<AccountRow>(
    db,
    `SELECT ${SELECT_COLS} FROM accounts WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
    id, companyId,
  );
  if (!before) throw new ApiError("ACCOUNT_NOT_FOUND", 404);

  const body = await parseBody(c, updateSchema);

  // Các thay đổi "nhạy cảm" bị khóa khi TK đã phát sinh sổ cái.
  const wantsCode = body.account_code !== undefined && body.account_code !== before.account_code;
  const wantsNumber =
    body.account_number !== undefined && (body.account_number ?? null) !== before.account_number;
  const wantsType =
    body.account_type !== undefined && (body.account_type ?? null) !== before.account_type;
  if (wantsCode || wantsNumber || wantsType) {
    if (await accountHasGl(db, companyId, id)) throw new ApiError("ACCOUNT_HAS_GL", 409);
  }

  const sets: string[] = [];
  const params: unknown[] = [];

  if (wantsCode) {
    const dup = await one<{ id: string }>(
      db,
      "SELECT id FROM accounts WHERE company_id = ? AND account_code = ? AND id <> ?",
      companyId, body.account_code, id,
    );
    if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Mã tài khoản đã tồn tại trong công ty.");
    sets.push("account_code = ?");
    params.push(body.account_code);
  }
  if (body.account_number !== undefined) {
    sets.push("account_number = ?");
    params.push(body.account_number);
  }
  if (body.account_name !== undefined) {
    sets.push("account_name = ?");
    params.push(body.account_name);
  }
  if (body.account_type !== undefined) {
    sets.push("account_type = ?");
    params.push(body.account_type);
  }
  if (body.root_type !== undefined) {
    sets.push("root_type = ?");
    params.push(body.root_type);
  }
  if (body.parent_account_id !== undefined) {
    const parentId = body.parent_account_id ?? null;
    await assertParentValid(db, companyId, parentId, id);
    sets.push("parent_account_id = ?");
    params.push(parentId);
  }
  if (body.is_group !== undefined) {
    sets.push("is_group = ?");
    params.push(body.is_group ? 1 : 0);
  }
  if (body.currency !== undefined) {
    sets.push("currency = ?");
    params.push(body.currency);
  }
  if (body.status !== undefined) {
    sets.push("status = ?");
    params.push(body.status);
  }
  const bodyRec = body as Record<string, unknown>;
  for (const k of ACCOUNT_EXTRA) {
    if (bodyRec[k] !== undefined) { sets.push(`${k} = ?`); params.push(bodyRec[k]); }
  }

  if (sets.length === 0) return ok(c, { item: before });

  sets.push("updated_at = ?");
  params.push(nowIso());
  params.push(id, companyId);
  await run(
    db,
    `UPDATE accounts SET ${sets.join(", ")} WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
    ...params,
  );

  const after = await one<AccountRow>(db, `SELECT ${SELECT_COLS} FROM accounts WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "account.update",
    actor_user_id: user.id,
    target_type: "Account",
    target_id: id,
    company_id: companyId,
    before,
    after,
    ip: ipOf(c),
  });
  return ok(c, { item: after });
});

// ---------------------------------------------------------------------------
// DELETE /:id — xóa mềm. Chặn nếu đã có GL hoặc còn TK con.
// ---------------------------------------------------------------------------
accountRoutes.delete("/:id", requirePermission(RESOURCE, "delete"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<AccountRow>(
    db,
    `SELECT ${SELECT_COLS} FROM accounts WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
    id, companyId,
  );
  if (!before) throw new ApiError("ACCOUNT_NOT_FOUND", 404);

  if (await accountHasGl(db, companyId, id)) throw new ApiError("ACCOUNT_IN_USE", 409);
  const child = await one<{ n: number }>(
    db,
    "SELECT COUNT(*) AS n FROM accounts WHERE company_id = ? AND parent_account_id = ? AND deleted_at IS NULL",
    companyId, id,
  );
  if (child && child.n > 0) throw new ApiError("ACCOUNT_IN_USE", 409, "Còn tài khoản con, không thể xóa.");

  const now = nowIso();
  await run(
    db,
    "UPDATE accounts SET deleted_at = ?, status = 'inactive', updated_at = ? WHERE id = ? AND company_id = ? AND deleted_at IS NULL",
    now, now, id, companyId,
  );
  await writeAudit(c.env.PLATFORM_DB, {
    action: "account.delete",
    actor_user_id: user.id,
    target_type: "Account",
    target_id: id,
    company_id: companyId,
    before,
    after: { ...before, deleted_at: now, status: "inactive" },
    ip: ipOf(c),
  });
  return ok(c, { ok: true });
});
