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
import { userHasCompany } from "../middleware/company";
import { buildCoaSeedStmts } from "../lib/coa-seed";

const RESOURCE = "Company";

type CompanyRow = {
  id: string;
  code: string;
  name: string;
  tax_code: string | null;
  accounting_regime: string;
  base_currency: string;
  status: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

const SELECT_COLS =
  "id, code, name, tax_code, accounting_regime, base_currency, status, created_at, updated_at, deleted_at";

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

export const companyRoutes = new Hono<AppEnv>();

// Mọi route yêu cầu đăng nhập. KHÔNG resolveCompany (đây là company switcher).
companyRoutes.use("*", authMiddleware);

// ---------------------------------------------------------------------------
// GET / — danh sách company user được phép (theo user_companies; '*' = tất cả).
// ---------------------------------------------------------------------------
const listQuerySchema = z.object({
  status: z.enum(["active", "inactive"]).optional(),
  q: z.string().trim().optional(),
});

companyRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const user = c.get("user");
  const query = parseQuery(c, listQuerySchema);

  const scopes = await all<{ company_id: string }>(
    c.env.PLATFORM_DB,
    "SELECT company_id FROM user_companies WHERE user_id = ?",
    user.id,
  );
  const scopeIds = scopes.map((s) => s.company_id);
  const wildcard = scopeIds.includes("*");
  const allowedIds = scopeIds.filter((id) => id !== "*");
  if (!wildcard && allowedIds.length === 0) return ok(c, { items: [] });

  const where: string[] = ["deleted_at IS NULL"];
  const params: unknown[] = [];
  if (!wildcard) {
    where.push(`id IN (${allowedIds.map(() => "?").join(",")})`);
    params.push(...allowedIds);
  }
  if (query.status) {
    where.push("status = ?");
    params.push(query.status);
  }
  if (query.q && query.q.trim()) {
    where.push("(code LIKE ? OR name LIKE ?)");
    const like = `%${query.q.trim()}%`;
    params.push(like, like);
  }

  const rows = await all<CompanyRow>(
    c.env.CUSTOMER_DB,
    `SELECT ${SELECT_COLS} FROM companies WHERE ${where.join(" AND ")} ORDER BY code ASC`,
    ...params,
  );
  return ok(c, { items: rows });
});

// ---------------------------------------------------------------------------
// GET /:id — chi tiết 1 company (phải nằm trong phạm vi user).
// ---------------------------------------------------------------------------
companyRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const id = c.req.param("id");
  const allowed = await userHasCompany(c.env.PLATFORM_DB, c.get("user").id, id);
  if (!allowed) throw new ApiError("COMPANY_FORBIDDEN", 403);
  const row = await one<CompanyRow>(
    c.env.CUSTOMER_DB,
    `SELECT ${SELECT_COLS} FROM companies WHERE id = ? AND deleted_at IS NULL`,
    id,
  );
  if (!row) throw new ApiError("COMPANY_NOT_FOUND", 404);
  return ok(c, { item: row });
});

// ---------------------------------------------------------------------------
// POST / — tạo company (quyền Company·create ⇒ chỉ tenant_admin theo seed RBAC).
// ---------------------------------------------------------------------------
const createSchema = z.object({
  code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(255),
  tax_code: z.string().trim().max(64).nullable().optional(),
  accounting_regime: z.enum(["TT99", "TT200", "TT133"]).optional(),
  base_currency: z.string().trim().min(1).max(8).optional(),
  status: z.enum(["active", "inactive"]).optional(),
});

companyRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const user = c.get("user");
  const body = await parseBody(c, createSchema);

  const dup = await one<{ id: string }>(db, "SELECT id FROM companies WHERE code = ?", body.code);
  if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Mã công ty đã tồn tại.");

  const id = genId("com");
  const now = nowIso();
  // ?seed_coa=true → sinh COA TT99 lõi cho company mới (doc 45 §2.3).
  const seedCoa = c.req.query("seed_coa") === "true";
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO companies (id, code, name, tax_code, accounting_regime, base_currency, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        id, body.code, body.name, body.tax_code ?? null, body.accounting_regime ?? "TT99",
        body.base_currency ?? "VND", body.status ?? "active", now, now,
      ),
  ];
  if (seedCoa) stmts.push(...buildCoaSeedStmts(db, id, now));
  await db.batch(stmts);

  const created = await one<CompanyRow>(db, `SELECT ${SELECT_COLS} FROM companies WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "company.create",
    actor_user_id: user.id,
    target_type: "Company",
    target_id: id,
    company_id: id,
    after: created,
    ip: ipOf(c),
  });
  return ok(c, { item: created }, 201);
});

// ---------------------------------------------------------------------------
// PUT /:id — cập nhật company. CHẶN đổi code nếu công ty đã phát sinh sổ cái.
// ---------------------------------------------------------------------------
const updateSchema = z
  .object({
    code: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(255).optional(),
    tax_code: z.string().trim().max(64).nullable().optional(),
    accounting_regime: z.enum(["TT99", "TT200", "TT133"]).optional(),
    base_currency: z.string().trim().min(1).max(8).optional(),
    status: z.enum(["active", "inactive"]).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Không có trường nào để cập nhật." });

companyRoutes.on(["PUT", "PATCH"], "/:id", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const user = c.get("user");
  const id = c.req.param("id");

  const allowed = await userHasCompany(c.env.PLATFORM_DB, user.id, id);
  if (!allowed) throw new ApiError("COMPANY_FORBIDDEN", 403);
  const before = await one<CompanyRow>(
    db,
    `SELECT ${SELECT_COLS} FROM companies WHERE id = ? AND deleted_at IS NULL`,
    id,
  );
  if (!before) throw new ApiError("COMPANY_NOT_FOUND", 404);

  const body = await parseBody(c, updateSchema);

  const sets: string[] = [];
  const params: unknown[] = [];

  if (body.code !== undefined && body.code !== before.code) {
    // Đã phát sinh sổ cái → khóa mã.
    const gl = await one<{ n: number }>(
      db,
      "SELECT COUNT(*) AS n FROM general_ledger_entries WHERE company_id = ?",
      id,
    );
    if (gl && gl.n > 0) throw new ApiError("COMPANY_CODE_LOCKED", 409);
    const dup = await one<{ id: string }>(db, "SELECT id FROM companies WHERE code = ? AND id <> ?", body.code, id);
    if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Mã công ty đã tồn tại.");
    sets.push("code = ?");
    params.push(body.code);
  }
  if (body.name !== undefined) {
    sets.push("name = ?");
    params.push(body.name);
  }
  if (body.tax_code !== undefined) {
    sets.push("tax_code = ?");
    params.push(body.tax_code);
  }
  if (body.accounting_regime !== undefined) {
    sets.push("accounting_regime = ?");
    params.push(body.accounting_regime);
  }
  if (body.base_currency !== undefined) {
    sets.push("base_currency = ?");
    params.push(body.base_currency);
  }
  if (body.status !== undefined) {
    sets.push("status = ?");
    params.push(body.status);
  }

  if (sets.length === 0) return ok(c, { item: before });

  sets.push("updated_at = ?");
  params.push(nowIso());
  params.push(id);
  await run(db, `UPDATE companies SET ${sets.join(", ")} WHERE id = ? AND deleted_at IS NULL`, ...params);

  const after = await one<CompanyRow>(db, `SELECT ${SELECT_COLS} FROM companies WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "company.update",
    actor_user_id: user.id,
    target_type: "Company",
    target_id: id,
    company_id: id,
    before,
    after,
    ip: ipOf(c),
  });
  return ok(c, { item: after });
});

// ---------------------------------------------------------------------------
// DELETE /:id — xóa mềm company. Chặn nếu còn chứng từ/sổ cái (COMPANY_IN_USE).
// ---------------------------------------------------------------------------
companyRoutes.delete("/:id", requirePermission(RESOURCE, "delete"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const user = c.get("user");
  const id = c.req.param("id");

  const allowed = await userHasCompany(c.env.PLATFORM_DB, user.id, id);
  if (!allowed) throw new ApiError("COMPANY_FORBIDDEN", 403);
  const before = await one<CompanyRow>(
    db, `SELECT ${SELECT_COLS} FROM companies WHERE id = ? AND deleted_at IS NULL`, id,
  );
  if (!before) throw new ApiError("COMPANY_NOT_FOUND", 404);

  const inUse = await one<{ n: number }>(
    db,
    `SELECT (SELECT COUNT(*) FROM accounting_vouchers WHERE company_id = ?)
          + (SELECT COUNT(*) FROM general_ledger_entries WHERE company_id = ?) AS n`,
    id, id,
  );
  if (inUse && inUse.n > 0) throw new ApiError("COMPANY_IN_USE", 409);

  await run(db, "UPDATE companies SET deleted_at = ?, updated_at = ? WHERE id = ?", nowIso(), nowIso(), id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "company.delete", actor_user_id: user.id, target_type: "Company",
    target_id: id, company_id: id, before, ip: ipOf(c),
  });
  return ok(c, { ok: true });
});

// ---------------------------------------------------------------------------
// Gán user ↔ company (user_companies ở PLATFORM_DB). company_id='*' = mọi công ty.
// ---------------------------------------------------------------------------
companyRoutes.get("/:id/users", requirePermission(RESOURCE, "view"), async (c) => {
  const id = c.req.param("id");
  // Company-scope (như GET /:id): chặn xem roster công ty ngoài phạm vi user (rò PII).
  if (!(await userHasCompany(c.env.PLATFORM_DB, c.get("user").id, id))) {
    throw new ApiError("COMPANY_FORBIDDEN", 403);
  }
  const items = await all<{ user_id: string; company_id: string; email: string; full_name: string }>(
    c.env.PLATFORM_DB,
    `SELECT uc.user_id AS user_id, uc.company_id AS company_id, u.email AS email, u.full_name AS full_name
       FROM user_companies uc JOIN users u ON u.id = uc.user_id
      WHERE uc.company_id = ? ORDER BY u.full_name ASC`,
    id,
  );
  return ok(c, { items });
});

const assignSchema = z.object({
  user_id: z.string().min(1),
  company_id: z.string().min(1).optional(),
});

companyRoutes.post("/:id/users", requirePermission(RESOURCE, "update"), async (c) => {
  const pdb = c.env.PLATFORM_DB;
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, assignSchema);
  const companyId = body.company_id ?? id;

  // Cô lập tenant: actor phải có phạm vi trên CẢ công ty đường dẫn `id` LẪN công ty đích
  // được gán (`companyId`). userHasCompany khớp company cụ thể HOẶC '*' → admin phạm vi 1
  // công ty KHÔNG thể tự nâng mình lên '*' hay gán chéo sang công ty khác (chống leo thang).
  if (!(await userHasCompany(pdb, user.id, id)) || !(await userHasCompany(pdb, user.id, companyId))) {
    throw new ApiError("COMPANY_FORBIDDEN", 403);
  }

  const dup = await one<{ id: string }>(
    pdb, "SELECT id FROM user_companies WHERE user_id = ? AND company_id = ?", body.user_id, companyId,
  );
  if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "User đã được gán công ty này.");

  await run(
    pdb, "INSERT INTO user_companies (id, user_id, company_id, created_at) VALUES (?,?,?,?)",
    genId("uc"), body.user_id, companyId, nowIso(),
  );
  await writeAudit(pdb, {
    action: "company.assign_user", actor_user_id: user.id, target_type: "Company",
    target_id: id, company_id: id, after: { user_id: body.user_id, company_id: companyId }, ip: ipOf(c),
  });
  return ok(c, { ok: true }, 201);
});

companyRoutes.delete("/:id/users/:userId", requirePermission(RESOURCE, "update"), async (c) => {
  const pdb = c.env.PLATFORM_DB;
  const user = c.get("user");
  const id = c.req.param("id");
  const userId = c.req.param("userId");
  // Cô lập tenant: chỉ gỡ user khỏi công ty mà actor có phạm vi (chống DoS/khóa khách khác).
  if (!(await userHasCompany(pdb, user.id, id))) throw new ApiError("COMPANY_FORBIDDEN", 403);
  await run(pdb, "DELETE FROM user_companies WHERE user_id = ? AND company_id = ?", userId, id);
  await writeAudit(pdb, {
    action: "company.unassign_user", actor_user_id: user.id, target_type: "Company",
    target_id: id, company_id: id, before: { user_id: userId, company_id: id }, ip: ipOf(c),
  });
  return ok(c, { ok: true });
});
