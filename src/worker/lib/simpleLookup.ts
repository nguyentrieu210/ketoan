import { Hono, type MiddlewareHandler } from "hono";
import { z, type ZodTypeAny } from "zod";
import type { AppEnv } from "../types";
import { ok } from "./respond";
import { ApiError } from "./errors";
import { one, all, run } from "./db";
import { genId } from "./id";
import { nowIso } from "./time";
import { parseBody, parseQuery } from "./validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission, requireRole } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";

/* ============================================================================
 * Factory CRUD dùng chung cho danh mục "mã + tên + trạng thái" đơn giản (party_groups,
 * item_groups, warehouses, cost_centers, project_types, projects, banks, departments,
 * asset_categories, payment_terms, statistics_codes, cashflow_categories, contracts).
 * 13 bảng cùng hình dạng (company_id, code, name, status, note, deleted_at) + vài cột
 * scalar riêng (`extra`) → tránh lặp 13 route file gần như giống hệt nhau.
 *   GET / (q, status, filter theo extraFilters) · POST / · PUT /:id · DELETE /:id (xóa mềm).
 * Resource quyền dùng chung "Voucher" (đúng convention module mới — khỏi seed quyền riêng).
 * ========================================================================== */

const RESOURCE = "Voucher";

export type ExtraField = { key: string; create: ZodTypeAny; update?: ZodTypeAny };
export type ExtraFilter = { key: string; zod: ZodTypeAny };

export function createLookupRoutes(opts: {
  table: string;
  idPrefix: string;
  extra?: ExtraField[];
  extraFilters?: ExtraFilter[];
  /** Role bắt buộc để GHI (create/update/delete) — segregation of duties cho danh mục nhạy cảm
   *  (vd bank_accounts). View vẫn theo quyền Voucher.view. Rỗng = chỉ cần quyền như thường. */
  writeRoles?: string[];
}) {
  const extra = opts.extra ?? [];
  const extraFilters = opts.extraFilters ?? [];
  const cols = ["id", "company_id", "code", "name", "status", "note", ...extra.map((f) => f.key), "created_at", "updated_at"];
  const selectCols = cols.join(", ");

  const r = new Hono<AppEnv>();
  r.use("*", authMiddleware);
  r.use("*", resolveCompany);

  // Cổng ghi bổ sung (role-gate) — chỉ áp cho POST/PUT/DELETE. No-op nếu không cấu hình writeRoles.
  const writeGate: MiddlewareHandler<AppEnv> =
    opts.writeRoles && opts.writeRoles.length
      ? requireRole(...opts.writeRoles)
      : async (_c, next) => { await next(); };

  const listShape: Record<string, ZodTypeAny> = {
    company_id: z.string().optional(),
    status: z.enum(["active", "inactive"]).optional(),
    q: z.string().trim().optional(),
    limit: z.coerce.number().int().min(1).max(500).optional().default(200),
    offset: z.coerce.number().int().min(0).optional().default(0),
  };
  for (const f of extraFilters) listShape[f.key] = f.zod.optional();
  const listSchema = z.object(listShape);

  r.get("/", requirePermission(RESOURCE, "view"), async (c) => {
    const db = c.env.CUSTOMER_DB;
    const companyId = c.get("companyId");
    const q = parseQuery(c, listSchema) as Record<string, unknown>;

    const where: string[] = ["company_id = ?", "deleted_at IS NULL"];
    const params: unknown[] = [companyId];
    if (q.status) { where.push("status = ?"); params.push(q.status); }
    for (const f of extraFilters) {
      const v = q[f.key];
      if (v !== undefined) { where.push(`${f.key} = ?`); params.push(v); }
    }
    if (q.q && String(q.q).trim()) {
      where.push("(code LIKE ? OR name LIKE ?)");
      const like = `%${String(q.q).trim()}%`;
      params.push(like, like);
    }
    const whereSql = where.join(" AND ");

    const totalRow = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${opts.table} WHERE ${whereSql}`, ...params);
    const items = await all(
      db,
      `SELECT ${selectCols} FROM ${opts.table} WHERE ${whereSql} ORDER BY code ASC LIMIT ? OFFSET ?`,
      ...params, q.limit, q.offset,
    );
    return ok(c, { items, total: totalRow?.n ?? 0, limit: q.limit as number, offset: q.offset as number });
  });

  const baseCreate: Record<string, ZodTypeAny> = {
    code: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(255),
    status: z.enum(["active", "inactive"]).optional(),
    note: z.string().trim().max(500).nullable().optional(),
  };
  for (const f of extra) baseCreate[f.key] = f.create;
  const createSchema = z.object(baseCreate);

  const baseUpdate: Record<string, ZodTypeAny> = {
    code: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(255).optional(),
    status: z.enum(["active", "inactive"]).optional(),
    note: z.string().trim().max(500).nullable().optional(),
  };
  for (const f of extra) baseUpdate[f.key] = f.update ?? f.create.optional();
  const updateSchema = z.object(baseUpdate).refine((v) => Object.keys(v).length > 0, { message: "Không có trường nào để cập nhật." });

  r.post("/", requirePermission(RESOURCE, "create"), writeGate, async (c) => {
    const db = c.env.CUSTOMER_DB;
    const companyId = c.get("companyId");
    const body = (await parseBody(c, createSchema)) as Record<string, unknown>;

    const dup = await one<{ id: string }>(db, `SELECT id FROM ${opts.table} WHERE company_id = ? AND code = ? AND deleted_at IS NULL`, companyId, body.code);
    if (dup) throw new ApiError("UNIQUE_CONFLICT", 409);

    const id = genId(opts.idPrefix);
    const now = nowIso();
    const insertCols = ["id", "company_id", "code", "name", "status", "note", ...extra.map((f) => f.key), "created_at", "updated_at"];
    const values = [id, companyId, body.code, body.name, body.status ?? "active", body.note ?? null, ...extra.map((f) => body[f.key] ?? null), now, now];
    await run(db, `INSERT INTO ${opts.table} (${insertCols.join(", ")}) VALUES (${insertCols.map(() => "?").join(",")})`, ...values);

    const created = await one(db, `SELECT ${selectCols} FROM ${opts.table} WHERE id = ?`, id);
    return ok(c, { item: created }, 201);
  });

  r.put("/:id", requirePermission(RESOURCE, "update"), writeGate, async (c) => {
    const db = c.env.CUSTOMER_DB;
    const companyId = c.get("companyId");
    const id = c.req.param("id");

    const before = await one(db, `SELECT ${selectCols} FROM ${opts.table} WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
    if (!before) throw new ApiError("NOT_FOUND", 404);

    const body = (await parseBody(c, updateSchema)) as Record<string, unknown>;
    if (body.code !== undefined) {
      const dup = await one<{ id: string }>(db, `SELECT id FROM ${opts.table} WHERE company_id = ? AND code = ? AND deleted_at IS NULL AND id <> ?`, companyId, body.code, id);
      if (dup) throw new ApiError("UNIQUE_CONFLICT", 409);
    }

    const sets: string[] = [];
    const params: unknown[] = [];
    const editableKeys = ["code", "name", "status", "note", ...extra.map((f) => f.key)];
    for (const key of editableKeys) {
      if (body[key] !== undefined) { sets.push(`${key} = ?`); params.push(body[key]); }
    }
    if (sets.length === 0) return ok(c, { item: before });
    sets.push("updated_at = ?");
    params.push(nowIso(), id, companyId);
    await run(db, `UPDATE ${opts.table} SET ${sets.join(", ")} WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, ...params);

    const after = await one(db, `SELECT ${selectCols} FROM ${opts.table} WHERE id = ?`, id);
    return ok(c, { item: after });
  });

  r.delete("/:id", requirePermission(RESOURCE, "delete"), writeGate, async (c) => {
    const db = c.env.CUSTOMER_DB;
    const companyId = c.get("companyId");
    const id = c.req.param("id");

    const before = await one(db, `SELECT id FROM ${opts.table} WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
    if (!before) throw new ApiError("NOT_FOUND", 404);

    const now = nowIso();
    await run(db, `UPDATE ${opts.table} SET deleted_at = ?, status = 'inactive', updated_at = ? WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, now, now, id, companyId);
    return ok(c, { ok: true });
  });

  return r;
}
