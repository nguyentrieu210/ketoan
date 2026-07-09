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
import { resolveWarehouse, getWhStock, upsertWhStockStmt } from "../lib/warehouse";

/* ============================================================================
 * KHO (156/152) — tính giá xuất kho BÌNH QUÂN GIA QUYỀN LIÊN HOÀN.
 *   Nhập : Nợ 156 / Có <nguồn 331/111/112> = SL × đơn giá nhập.
 *   Xuất : Nợ 632 / Có 156 = SL × đơn giá BQ (= value_on_hand / qty_on_hand).
 * Ghi sổ qua postVoucher(). Tồn (SL + giá trị) cập nhật liên hoàn; xuất hết → tồn=0.
 * LƯU Ý: đọc-tính-ghi tồn không khóa (đủ cho kế toán single-user); race hiếm.
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EPS = 1e-9;

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

type ItemRow = {
  id: string; company_id: string; code: string | null; name: string; unit: string | null;
  inventory_account_id: string; cogs_account_id: string; qty_on_hand: number; value_on_hand: number;
  // Phase 3 (0017): metadata mở rộng theo MISA — đều nullable.
  group_id: string | null; item_type: string | null; unit_id: string | null; sale_price: number | null;
  vat_rate: string | null; min_stock: number | null; revenue_account_id: string | null;
  track_inventory: number | null; specification: string | null; default_supplier_id: string | null;
  // Khối 2 (0024): form VTHH 1:1 MISA — ngầm định TK + đơn giá/thuế + top fields.
  default_warehouse_id: string | null; discount_account_id: string | null; sale_return_account_id: string | null;
  sales_discount_account_id: string | null; fixed_purchase_price: number | null; last_purchase_price: number | null;
  import_tax_rate: string | null; export_tax_rate: string | null; ckmh_rate: string | null; ttdb_group: string | null;
  warranty_months: number | null; origin: string | null; purchase_desc: string | null; sale_desc: string | null;
  special_type: string | null; tax_reduction: string | null;
  status: string; created_at: string; updated_at: string; deleted_at: string | null;
};
// Cột metadata — dùng chung SELECT + INSERT + UPDATE (không gồm 2 TK bắt buộc kho/giá vốn).
const ITEM_EXTRA = [
  "group_id", "item_type", "unit_id", "sale_price", "vat_rate", "min_stock",
  "revenue_account_id", "track_inventory", "specification", "default_supplier_id",
  // Khối 2 (0024)
  "default_warehouse_id", "discount_account_id", "sale_return_account_id", "sales_discount_account_id",
  "fixed_purchase_price", "last_purchase_price", "import_tax_rate", "export_tax_rate", "ckmh_rate", "ttdb_group",
  "warranty_months", "origin", "purchase_desc", "sale_desc", "special_type", "tax_reduction",
  // §4D — 5 trường mở rộng (0028)
  "ext_label_1", "ext_value_1", "ext_label_2", "ext_value_2", "ext_label_3", "ext_value_3",
  "ext_label_4", "ext_value_4", "ext_label_5", "ext_value_5",
] as const;
const ITEM_COLS =
  "id, company_id, code, name, unit, inventory_account_id, cogs_account_id, qty_on_hand, value_on_hand, " +
  ITEM_EXTRA.join(", ") +
  ", status, created_at, updated_at, deleted_at";

export const inventoryRoutes = new Hono<AppEnv>();
inventoryRoutes.use("*", authMiddleware);
inventoryRoutes.use("*", resolveCompany);

/** Ghi sổ JV 2 dòng Nợ debitAcc / Có creditAcc = amount. Trả voucher; lỗi → xóa mồ côi. */
async function postSimpleJV(
  db: D1Database, companyId: string, userId: string,
  postingDate: string, debitAccId: string, creditAccId: string, amount: number,
  partyType: string | null, partyId: string | null, remark: string,
) {
  const voucherId = genId("vch");
  const now = nowIso();
  await db.batch([
    db.prepare(
      `INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, party_type, party_id, total_debit, total_credit, remarks, created_by, created_at, updated_at)
       VALUES (?,?, 'JV', NULL, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(voucherId, companyId, postingDate, partyType, partyId, amount, amount, remark, userId, now, now),
    db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,?,0,?,?,?,1)`,
    ).bind(genId("vln"), voucherId, debitAccId, amount, partyType, partyId, remark),
    db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,0,?,?,?,?,2)`,
    ).bind(genId("vln"), voucherId, creditAccId, amount, partyType, partyId, remark),
  ]);
  try {
    const res = await postVoucher(db, companyId, voucherId, userId);
    return res.voucher;
  } catch (e) {
    await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run();
    throw e;
  }
}

/* --- Đa kho (0019): helper chung ở lib/warehouse.ts --- */

// ===========================================================================
// ITEMS — hàng hóa / vật tư.
// ===========================================================================
inventoryRoutes.get("/items", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = c.req.query("q");
  const where: string[] = ["company_id = ?", "deleted_at IS NULL"];
  const params: unknown[] = [companyId];
  if (q && q.trim()) { where.push("(name LIKE ? OR code LIKE ?)"); const l = `%${q.trim()}%`; params.push(l, l); }
  const items = await all<ItemRow & { avg_cost: number }>(
    db,
    `SELECT ${ITEM_COLS}, CASE WHEN qty_on_hand > 0 THEN value_on_hand / qty_on_hand ELSE 0 END AS avg_cost
       FROM inventory_items WHERE ${where.join(" AND ")} ORDER BY code ASC, name ASC`,
    ...params,
  );
  const totals = items.reduce((a, r) => ({ qty: a.qty + r.qty_on_hand, value: a.value + r.value_on_hand }), { qty: 0, value: 0 });
  return ok(c, { items, totals });
});

// Fragment scalar dùng chung create + update (đều optional/nullable) — khớp ITEM_EXTRA.
const itemScalarShape = {
  group_id: z.string().trim().max(64).nullable().optional(),
  item_type: z.enum(["goods", "material", "tool", "finished", "service", "combo"]).nullable().optional(),
  unit_id: z.string().trim().max(64).nullable().optional(),
  sale_price: z.coerce.number().int().min(0).nullable().optional(),
  vat_rate: z.string().trim().max(8).nullable().optional(),
  min_stock: z.coerce.number().min(0).nullable().optional(),
  revenue_account_id: z.string().trim().max(64).nullable().optional(),
  track_inventory: z.coerce.number().int().min(0).max(1).nullable().optional(),
  specification: z.string().trim().max(500).nullable().optional(),
  default_supplier_id: z.string().trim().max(64).nullable().optional(),
  // Khối 2 (0024)
  default_warehouse_id: z.string().trim().max(64).nullable().optional(),
  discount_account_id: z.string().trim().max(64).nullable().optional(),
  sale_return_account_id: z.string().trim().max(64).nullable().optional(),
  sales_discount_account_id: z.string().trim().max(64).nullable().optional(),
  fixed_purchase_price: z.coerce.number().int().min(0).nullable().optional(),
  last_purchase_price: z.coerce.number().int().min(0).nullable().optional(),
  import_tax_rate: z.string().trim().max(16).nullable().optional(),
  export_tax_rate: z.string().trim().max(16).nullable().optional(),
  ckmh_rate: z.string().trim().max(16).nullable().optional(),
  ttdb_group: z.string().trim().max(128).nullable().optional(),
  warranty_months: z.coerce.number().int().min(0).max(600).nullable().optional(),
  origin: z.string().trim().max(128).nullable().optional(),
  purchase_desc: z.string().trim().max(500).nullable().optional(),
  sale_desc: z.string().trim().max(500).nullable().optional(),
  special_type: z.string().trim().max(64).nullable().optional(),
  tax_reduction: z.string().trim().max(64).nullable().optional(),
  // §4D — 5 trường mở rộng (0028)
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
// Bảng con — chiết khấu bậc SL / ĐVT chuyển đổi / combo / multi-nhóm (replace-all).
const childArraysShape = {
  discount_tiers: z.array(z.object({
    qty_from: z.coerce.number().min(0).nullable().optional(),
    qty_to: z.coerce.number().min(0).nullable().optional(),
    discount_pct: z.coerce.number().min(0).max(100).nullable().optional(),
  })).max(50).optional(),
  uom_conversions: z.array(z.object({
    unit: z.string().trim().max(32).nullable().optional(),
    ratio: z.coerce.number().min(0).nullable().optional(),
    operation: z.enum(["multiply", "divide"]).nullable().optional(),
  })).max(50).optional(),
  combo_details: z.array(z.object({
    component_item_id: z.string().trim().min(1).max(64),
    qty: z.coerce.number().min(0).nullable().optional(),
  })).max(200).optional(),
  group_ids: z.array(z.string().trim().max(64)).max(20).optional(),
};

const createItemSchema = z.object({
  code: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(255),
  unit: z.string().trim().max(32).nullable().optional(),
  inventory_account_id: z.string().optional(),   // mặc định 156
  cogs_account_id: z.string().optional(),        // mặc định 632
  ...itemScalarShape,
  ...childArraysShape,
});

/** Xây các statement thay-toàn-bộ bảng con của 1 hàng + sync group_id chính. */
function itemChildStmts(
  db: D1Database, companyId: string, itemId: string, now: string,
  body: { discount_tiers?: unknown[]; uom_conversions?: unknown[]; combo_details?: unknown[]; group_ids?: string[] },
): D1PreparedStatement[] {
  const stmts: D1PreparedStatement[] = [];
  if (body.discount_tiers !== undefined) {
    stmts.push(db.prepare("DELETE FROM item_discount_tiers WHERE company_id = ? AND item_id = ?").bind(companyId, itemId));
    for (const t of body.discount_tiers as Array<Record<string, unknown>>) {
      stmts.push(db.prepare("INSERT INTO item_discount_tiers (id, company_id, item_id, qty_from, qty_to, discount_pct, created_at) VALUES (?,?,?,?,?,?,?)")
        .bind(genId("dtr"), companyId, itemId, t.qty_from ?? null, t.qty_to ?? null, t.discount_pct ?? null, now));
    }
  }
  if (body.uom_conversions !== undefined) {
    stmts.push(db.prepare("DELETE FROM item_uom_conversions WHERE company_id = ? AND item_id = ?").bind(companyId, itemId));
    for (const u of body.uom_conversions as Array<Record<string, unknown>>) {
      if (!u.unit) continue;
      stmts.push(db.prepare("INSERT INTO item_uom_conversions (id, company_id, item_id, unit, ratio, operation, created_at) VALUES (?,?,?,?,?,?,?)")
        .bind(genId("uom"), companyId, itemId, u.unit, u.ratio ?? null, u.operation ?? "multiply", now));
    }
  }
  if (body.combo_details !== undefined) {
    stmts.push(db.prepare("DELETE FROM combo_details WHERE company_id = ? AND combo_item_id = ?").bind(companyId, itemId));
    for (const cd of body.combo_details as Array<Record<string, unknown>>) {
      if (!cd.component_item_id) continue;
      stmts.push(db.prepare("INSERT INTO combo_details (id, company_id, combo_item_id, component_item_id, qty, created_at) VALUES (?,?,?,?,?,?)")
        .bind(genId("cbd"), companyId, itemId, cd.component_item_id, cd.qty ?? null, now));
    }
  }
  if (body.group_ids !== undefined) {
    stmts.push(db.prepare("DELETE FROM item_group_links WHERE company_id = ? AND item_id = ?").bind(companyId, itemId));
    for (const gid of body.group_ids) {
      if (!gid) continue;
      stmts.push(db.prepare("INSERT INTO item_group_links (id, company_id, item_id, group_id, created_at) VALUES (?,?,?,?,?)")
        .bind(genId("igl"), companyId, itemId, gid, now));
    }
  }
  return stmts;
}

inventoryRoutes.post("/items", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createItemSchema);

  let invAcc = body.inventory_account_id;
  if (!invAcc) { const a = await pickTarget(db, companyId, ["156", "152"]); if (!a) throw new ApiError("INVENTORY_ACCOUNT_NOT_FOUND", 422); invAcc = a.id; }
  let cogsAcc = body.cogs_account_id;
  if (!cogsAcc) { const a = await pickTarget(db, companyId, ["632"]); if (!a) throw new ApiError("INVENTORY_ACCOUNT_NOT_FOUND", 422, "Chưa có tài khoản 632 (giá vốn)."); cogsAcc = a.id; }
  await assertAccountsPostable(db, companyId, [invAcc, cogsAcc]);

  if (body.code) {
    const dup = await one<{ id: string }>(db, "SELECT id FROM inventory_items WHERE company_id = ? AND code = ? AND deleted_at IS NULL", companyId, body.code);
    if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Mã hàng đã tồn tại.");
  }
  const id = genId("itm");
  const now = nowIso();
  const bodyRec = body as Record<string, unknown>;
  // Nhóm chính = nhóm đầu trong multi-tag (giữ group_id đơn cho cột danh sách/báo cáo).
  if (Array.isArray(body.group_ids) && body.group_ids.length) bodyRec.group_id = body.group_ids[0];
  const extraVals = ITEM_EXTRA.map((k) => bodyRec[k] ?? null);
  const stmts: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO inventory_items (id, company_id, code, name, unit, inventory_account_id, cogs_account_id, ${ITEM_EXTRA.join(", ")}, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,${ITEM_EXTRA.map(() => "?").join(",")},?,?,?)`,
    ).bind(id, companyId, body.code ?? null, body.name, body.unit ?? null, invAcc, cogsAcc, ...extraVals, user.id, now, now),
    ...itemChildStmts(db, companyId, id, now, body),
  ];
  await db.batch(stmts);
  const created = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "item.create", actor_user_id: user.id, target_type: "InventoryItem", target_id: id, company_id: companyId, after: created, ip: ipOf(c) });
  return ok(c, { item: created }, 201);
});

// ===========================================================================
// GET /items/:id — chi tiết 1 hàng + bảng con (chiết khấu bậc / ĐVT quy đổi / combo / nhóm).
// ===========================================================================
inventoryRoutes.get("/items/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const id = c.req.param("id");
  const item = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
  if (!item) throw new ApiError("ITEM_NOT_FOUND", 404);
  const discount_tiers = await all(db, "SELECT id, qty_from, qty_to, discount_pct FROM item_discount_tiers WHERE company_id = ? AND item_id = ? ORDER BY qty_from ASC, created_at ASC", companyId, id);
  const uom_conversions = await all(db, "SELECT id, unit, ratio, operation FROM item_uom_conversions WHERE company_id = ? AND item_id = ? ORDER BY created_at ASC", companyId, id);
  const combo_details = await all(db, "SELECT id, component_item_id, qty FROM combo_details WHERE company_id = ? AND combo_item_id = ? ORDER BY created_at ASC", companyId, id);
  const groups = await all<{ group_id: string }>(db, "SELECT group_id FROM item_group_links WHERE company_id = ? AND item_id = ? ORDER BY created_at ASC", companyId, id);
  return ok(c, { item, discount_tiers, uom_conversions, combo_details, group_ids: groups.map((g) => g.group_id) });
});

// ===========================================================================
// PUT /items/:id — sửa hàng (scalar + bảng con). NON-DESTRUCTIVE với tồn/GL (chỉ metadata).
// ===========================================================================
const updateItemSchema = z.object({
  code: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(255).optional(),
  unit: z.string().trim().max(32).nullable().optional(),
  inventory_account_id: z.string().optional(),
  cogs_account_id: z.string().optional(),
  ...itemScalarShape,
  ...childArraysShape,
}).refine((v) => Object.keys(v).length > 0, { message: "Không có trường nào để cập nhật." });

inventoryRoutes.put("/items/:id", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const before = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
  if (!before) throw new ApiError("ITEM_NOT_FOUND", 404);
  const body = await parseBody(c, updateItemSchema);
  const bodyRec = body as Record<string, unknown>;

  if (body.code !== undefined && body.code && body.code !== before.code) {
    const dup = await one<{ id: string }>(db, "SELECT id FROM inventory_items WHERE company_id = ? AND code = ? AND deleted_at IS NULL AND id <> ?", companyId, body.code, id);
    if (dup) throw new ApiError("UNIQUE_CONFLICT", 409, "Mã hàng đã tồn tại.");
  }
  // 2 TK bắt buộc: nếu đổi thì phải hạch toán được.
  const accToCheck = [body.inventory_account_id, body.cogs_account_id].filter((x): x is string => !!x);
  if (accToCheck.length) await assertAccountsPostable(db, companyId, accToCheck);
  // Nhóm chính = nhóm đầu multi-tag (nếu gửi group_ids).
  if (Array.isArray(body.group_ids)) bodyRec.group_id = body.group_ids[0] ?? null;

  const now = nowIso();
  const sets: string[] = [];
  const params: unknown[] = [];
  const put = (col: string, val: unknown) => { sets.push(`${col} = ?`); params.push(val); };
  if (body.name !== undefined) put("name", body.name);
  if (body.code !== undefined) put("code", body.code);
  if (body.unit !== undefined) put("unit", body.unit);
  if (body.inventory_account_id !== undefined) put("inventory_account_id", body.inventory_account_id);
  if (body.cogs_account_id !== undefined) put("cogs_account_id", body.cogs_account_id);
  for (const k of ITEM_EXTRA) if (bodyRec[k] !== undefined) put(k, bodyRec[k]);
  put("updated_at", now);
  params.push(id, companyId);

  await db.batch([
    db.prepare(`UPDATE inventory_items SET ${sets.join(", ")} WHERE id = ? AND company_id = ? AND deleted_at IS NULL`).bind(...params),
    ...itemChildStmts(db, companyId, id, now, body),
  ]);
  const after = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "item.update", actor_user_id: user.id, target_type: "InventoryItem", target_id: id, company_id: companyId, before, after, ip: ipOf(c) });
  return ok(c, { item: after });
});

// ===========================================================================
// GET /ledger?item_id — thẻ kho (nhập/xuất + tồn lũy kế).
// ===========================================================================
inventoryRoutes.get("/ledger", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const itemId = c.req.query("item_id");
  if (!itemId) throw new ApiError("VALIDATION_ERROR", 400, "Thiếu item_id.");
  const item = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ?`, itemId, companyId);
  if (!item) throw new ApiError("ITEM_NOT_FOUND", 404);
  const moves = await all(
    db,
    `SELECT id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, description
       FROM stock_moves WHERE item_id = ? AND company_id = ? ORDER BY posting_date ASC, created_at ASC`,
    itemId, companyId,
  );
  return ok(c, { item, moves });
});

// ===========================================================================
// GET /stock?item_id — tồn kho theo TỪNG KHO của 1 hàng (đa kho).
// ===========================================================================
inventoryRoutes.get("/stock", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const itemId = c.req.query("item_id");
  if (!itemId) throw new ApiError("VALIDATION_ERROR", 400, "Thiếu item_id.");
  const rows = await all<{ warehouse_id: string; warehouse_code: string | null; warehouse_name: string | null; qty_on_hand: number; value_on_hand: number }>(
    db,
    `SELECT s.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name, s.qty_on_hand, s.value_on_hand
       FROM item_warehouse_stock s
       LEFT JOIN warehouses w ON w.id = s.warehouse_id
      WHERE s.company_id = ? AND s.item_id = ? AND s.qty_on_hand > 0
      ORDER BY w.code ASC`,
    companyId, itemId,
  );
  return ok(c, { items: rows });
});

// GET /warehouse-stock?warehouse_id — tồn mọi hàng trong 1 kho (cho kiểm kê).
inventoryRoutes.get("/warehouse-stock", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const warehouseId = c.req.query("warehouse_id");
  if (!warehouseId) throw new ApiError("VALIDATION_ERROR", 400, "Thiếu warehouse_id.");
  const rows = await all<{ item_id: string; qty_on_hand: number; value_on_hand: number }>(
    db,
    `SELECT item_id, qty_on_hand, value_on_hand FROM item_warehouse_stock WHERE company_id = ? AND warehouse_id = ?`,
    companyId, warehouseId,
  );
  return ok(c, { items: rows });
});

// ===========================================================================
// POST /receipt — nhập kho: Nợ 156 / Có nguồn = SL × đơn giá. Tồn += .
// ===========================================================================
const receiptSchema = z.object({
  item_id: z.string().min(1),
  posting_date: z.string().regex(DATE_RE),
  qty: z.number().positive(),
  unit_cost: z.number().int().min(0),
  source_account_id: z.string().min(1),
  warehouse_id: z.string().trim().max(64).nullable().optional(),
  party_id: z.string().trim().max(128).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
});

inventoryRoutes.post("/receipt", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, receiptSchema);

  const item = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, body.item_id, companyId);
  if (!item) throw new ApiError("ITEM_NOT_FOUND", 404);
  await assertAccountsPostable(db, companyId, [item.inventory_account_id, body.source_account_id]);
  const warehouseId = await resolveWarehouse(db, companyId, body.warehouse_id);

  const value = Math.round(body.qty * body.unit_cost);
  if (value <= 0) throw new ApiError("VALIDATION_ERROR", 422, "Giá trị nhập phải > 0.");

  const voucher = await postSimpleJV(
    db, companyId, user.id, body.posting_date, item.inventory_account_id, body.source_account_id, value,
    body.party_id ? "supplier" : null, body.party_id ?? null, `Nhập kho: ${item.name}`,
  );

  // Balance theo KHO (nguồn BQGQ per kho) + tổng trên item (= Σ các kho).
  const wh = await getWhStock(db, companyId, item.id, warehouseId);
  const whQtyAfter = wh.qty_on_hand + body.qty;
  const whValueAfter = wh.value_on_hand + value;
  const qtyAfter = item.qty_on_hand + body.qty;
  const valueAfter = item.value_on_hand + value;
  const now = nowIso();
  await db.batch([
    db.prepare(
      `INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'in', ?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(genId("smv"), companyId, item.id, body.posting_date, body.qty, body.unit_cost, value, whQtyAfter, whValueAfter, voucher.id, warehouseId, body.party_id ? "supplier" : null, body.party_id ?? null, body.description ?? null, user.id, now),
    upsertWhStockStmt(db, companyId, item.id, warehouseId, whQtyAfter, whValueAfter, now, wh.id),
    db.prepare("UPDATE inventory_items SET qty_on_hand = ?, value_on_hand = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(qtyAfter, valueAfter, now, item.id, companyId),
  ]);

  const updated = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ?`, item.id);
  await writeAudit(c.env.PLATFORM_DB, { action: "stock.receipt", actor_user_id: user.id, target_type: "InventoryItem", target_id: item.id, company_id: companyId, after: { qty: body.qty, value, warehouse_id: warehouseId }, ip: ipOf(c) });
  return ok(c, { item: updated, move: { move_type: "in", qty: body.qty, value, qty_after: whQtyAfter, value_after: whValueAfter, warehouse_id: warehouseId }, voucher });
});

// ===========================================================================
// POST /issue — xuất kho: Nợ 632 / Có 156 = SL × giá BQ. Tồn −= (xuất hết → 0).
// ===========================================================================
const issueSchema = z.object({
  item_id: z.string().min(1),
  posting_date: z.string().regex(DATE_RE),
  qty: z.number().positive(),
  warehouse_id: z.string().trim().max(64).nullable().optional(),
  party_id: z.string().trim().max(128).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
});

inventoryRoutes.post("/issue", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, issueSchema);

  const item = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, body.item_id, companyId);
  if (!item) throw new ApiError("ITEM_NOT_FOUND", 404);
  await assertAccountsPostable(db, companyId, [item.inventory_account_id, item.cogs_account_id]);
  const warehouseId = await resolveWarehouse(db, companyId, body.warehouse_id);

  // Giá xuất = BQGQ liên hoàn THEO KHO xuất (không phải tổng toàn hàng).
  const wh = await getWhStock(db, companyId, item.id, warehouseId);
  if (body.qty > wh.qty_on_hand + EPS) throw new ApiError("INSUFFICIENT_STOCK", 422, `Tồn kho không đủ (kho này còn ${wh.qty_on_hand}).`);
  const issueAll = Math.abs(body.qty - wh.qty_on_hand) < EPS;
  const value = issueAll ? wh.value_on_hand : Math.round((wh.value_on_hand * body.qty) / wh.qty_on_hand);
  if (value <= 0) throw new ApiError("VALIDATION_ERROR", 422, "Giá trị xuất phải > 0 (tồn giá trị kho này bằng 0).");
  const unitCost = Math.round(value / body.qty);

  const voucher = await postSimpleJV(
    db, companyId, user.id, body.posting_date, item.cogs_account_id, item.inventory_account_id, value,
    body.party_id ? "customer" : null, body.party_id ?? null, `Xuất kho: ${item.name}`,
  );

  const whQtyAfter = wh.qty_on_hand - body.qty;
  const whValueAfter = wh.value_on_hand - value;
  const qtyAfter = item.qty_on_hand - body.qty;
  const valueAfter = item.value_on_hand - value;
  const now = nowIso();
  await db.batch([
    db.prepare(
      `INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'out', ?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(genId("smv"), companyId, item.id, body.posting_date, body.qty, unitCost, value, whQtyAfter, whValueAfter, voucher.id, warehouseId, body.party_id ? "customer" : null, body.party_id ?? null, body.description ?? null, user.id, now),
    upsertWhStockStmt(db, companyId, item.id, warehouseId, whQtyAfter, whValueAfter, now, wh.id),
    db.prepare("UPDATE inventory_items SET qty_on_hand = ?, value_on_hand = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(qtyAfter, valueAfter, now, item.id, companyId),
  ]);

  const updated = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ?`, item.id);
  await writeAudit(c.env.PLATFORM_DB, { action: "stock.issue", actor_user_id: user.id, target_type: "InventoryItem", target_id: item.id, company_id: companyId, after: { qty: body.qty, value, unit_cost: unitCost, warehouse_id: warehouseId }, ip: ipOf(c) });
  return ok(c, { item: updated, move: { move_type: "out", qty: body.qty, unit_cost: unitCost, value, qty_after: whQtyAfter, value_after: whValueAfter, warehouse_id: warehouseId }, voucher });
});

/** TK kho của 1 kho = warehouses.gl_account_id, fallback item.inventory_account_id. */
async function warehouseGlAccount(db: D1Database, companyId: string, warehouseId: string, fallback: string): Promise<string> {
  const w = await one<{ gl_account_id: string | null }>(db, "SELECT gl_account_id FROM warehouses WHERE id = ? AND company_id = ?", warehouseId, companyId);
  return w?.gl_account_id || fallback;
}

// ===========================================================================
// POST /transfer — CHUYỂN KHO (doc 49 §5): dời SL + giá trị BQGQ từ kho A → kho B.
// Tổng tồn item KHÔNG đổi. GL chỉ sinh khi TK kho A ≠ TK kho B (Nợ B / Có A);
// cùng TK → không hạch toán (thuần dời vật lý). 2 dòng stock_moves (out A, in B).
// ===========================================================================
const transferSchema = z.object({
  item_id: z.string().min(1),
  from_warehouse_id: z.string().min(1),
  to_warehouse_id: z.string().min(1),
  posting_date: z.string().regex(DATE_RE),
  qty: z.number().positive(),
  description: z.string().trim().max(500).nullable().optional(),
});

inventoryRoutes.post("/transfer", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, transferSchema);

  const fromId = await resolveWarehouse(db, companyId, body.from_warehouse_id);
  const toId = await resolveWarehouse(db, companyId, body.to_warehouse_id);
  if (fromId === toId) throw new ApiError("VALIDATION_ERROR", 422, "Kho nguồn và kho đích phải khác nhau.");

  const item = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, body.item_id, companyId);
  if (!item) throw new ApiError("ITEM_NOT_FOUND", 404);

  const fromWh = await getWhStock(db, companyId, item.id, fromId);
  if (body.qty > fromWh.qty_on_hand + EPS) throw new ApiError("INSUFFICIENT_STOCK", 422, `Tồn kho nguồn không đủ (còn ${fromWh.qty_on_hand}).`);
  const moveAll = Math.abs(body.qty - fromWh.qty_on_hand) < EPS;
  const value = moveAll ? fromWh.value_on_hand : Math.round((fromWh.value_on_hand * body.qty) / fromWh.qty_on_hand);
  const toWh = await getWhStock(db, companyId, item.id, toId);

  // GL nếu 2 kho khác TK kho.
  const fromAcc = await warehouseGlAccount(db, companyId, fromId, item.inventory_account_id);
  const toAcc = await warehouseGlAccount(db, companyId, toId, item.inventory_account_id);
  let voucher: { id: string; voucher_no: string | null } | null = null;
  if (fromAcc !== toAcc && value > 0) {
    await assertAccountsPostable(db, companyId, [toAcc, fromAcc]);
    voucher = await postSimpleJV(db, companyId, user.id, body.posting_date, toAcc, fromAcc, value, null, null, `Chuyển kho: ${item.name}`);
  }
  const vid = voucher?.id ?? null;

  const fromQtyAfter = fromWh.qty_on_hand - body.qty;
  const fromValueAfter = fromWh.value_on_hand - value;
  const toQtyAfter = toWh.qty_on_hand + body.qty;
  const toValueAfter = toWh.value_on_hand + value;
  const unitCost = Math.round(value / body.qty);
  const now = nowIso();
  const desc = body.description ?? `Chuyển kho ${item.name}`;
  await db.batch([
    db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'out', ?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(genId("smv"), companyId, item.id, body.posting_date, body.qty, unitCost, value, fromQtyAfter, fromValueAfter, vid, fromId, null, null, desc, user.id, now),
    upsertWhStockStmt(db, companyId, item.id, fromId, fromQtyAfter, fromValueAfter, now, fromWh.id),
    db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'in', ?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(genId("smv"), companyId, item.id, body.posting_date, body.qty, unitCost, value, toQtyAfter, toValueAfter, vid, toId, null, null, desc, user.id, now),
    upsertWhStockStmt(db, companyId, item.id, toId, toQtyAfter, toValueAfter, now, toWh.id),
  ]);

  await writeAudit(c.env.PLATFORM_DB, { action: "stock.transfer", actor_user_id: user.id, target_type: "InventoryItem", target_id: item.id, company_id: companyId, after: { qty: body.qty, value, from: fromId, to: toId, posted: !!voucher }, ip: ipOf(c) });
  return ok(c, { qty: body.qty, value, unit_cost: unitCost, from_warehouse_id: fromId, to_warehouse_id: toId, posted: !!voucher, voucher });
});

// ===========================================================================
// POST /stocktake — KIỂM KÊ KHO (doc 49 §5): đếm thực tế → điều chỉnh thừa/thiếu.
// Thừa (đếm > sổ): Nợ TK kho / Có 3381 (phải trả thừa). Thiếu: Nợ 1381 (thiếu chờ
// xử lý) / Có TK kho. Mỗi dòng lệch sinh 1 JV + 1 stock_move; dòng không lệch bỏ qua.
// ===========================================================================
const stocktakeSchema = z.object({
  warehouse_id: z.string().trim().max(64).nullable().optional(),
  posting_date: z.string().regex(DATE_RE),
  description: z.string().trim().max(500).nullable().optional(),
  lines: z.array(z.object({
    item_id: z.string().min(1),
    counted_qty: z.number().min(0),
  })).min(1).max(500),
});

inventoryRoutes.post("/stocktake", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, stocktakeSchema);
  const warehouseId = await resolveWarehouse(db, companyId, body.warehouse_id);

  const surplusAcc = await pickTarget(db, companyId, ["3381", "338"]);
  const shortageAcc = await pickTarget(db, companyId, ["1381", "138"]);

  const now = nowIso();
  const adjusted: Array<{ item_id: string; diff: number; value: number; kind: "surplus" | "shortage" }> = [];
  let surplusTotal = 0, shortageTotal = 0;

  for (const line of body.lines) {
    const item = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, line.item_id, companyId);
    if (!item) continue;
    const wh = await getWhStock(db, companyId, item.id, warehouseId);
    const diff = line.counted_qty - wh.qty_on_hand;
    if (Math.abs(diff) < EPS) continue;

    // Đơn giá điều chỉnh = BQGQ kho (nếu có tồn), else BQGQ tổng item, else 0.
    const unitCost = wh.qty_on_hand > EPS ? Math.round(wh.value_on_hand / wh.qty_on_hand)
      : item.qty_on_hand > EPS ? Math.round(item.value_on_hand / item.qty_on_hand) : 0;
    const isSurplus = diff > 0;
    // Thiếu (xuất bớt): nếu đếm về 0 → xuất ĐÚNG giá trị tồn còn lại (như /issue issueAll) để
    // tránh làm tròn để lại "qty=0 nhưng value≠0"; luôn CLAMP value ≤ giá trị tồn hiện có để
    // không đẩy TK 156 / value_on_hand xuống ÂM. Thừa (nhập thêm) thì tính theo đơn giá thường.
    let value: number;
    if (isSurplus) {
      value = Math.round(Math.abs(diff) * unitCost);
    } else {
      const countToZero = line.counted_qty <= EPS; // whQtyAfter == 0
      const raw = Math.round(Math.abs(diff) * unitCost);
      value = countToZero ? Math.max(0, wh.value_on_hand) : Math.min(raw, Math.max(0, wh.value_on_hand));
    }

    // GL (chỉ khi value > 0 & có TK đối ứng).
    let voucher: { id: string } | null = null;
    if (value > 0) {
      const counter = isSurplus ? surplusAcc : shortageAcc;
      if (!counter) throw new ApiError("TARGET_ACCOUNT_NOT_FOUND", 422, `Thiếu TK ${isSurplus ? "3381" : "1381"} để hạch toán kiểm kê.`);
      await assertAccountsPostable(db, companyId, [item.inventory_account_id, counter.id]);
      voucher = isSurplus
        ? await postSimpleJV(db, companyId, user.id, body.posting_date, item.inventory_account_id, counter.id, value, null, null, `Kiểm kê thừa: ${item.name}`)
        : await postSimpleJV(db, companyId, user.id, body.posting_date, counter.id, item.inventory_account_id, value, null, null, `Kiểm kê thiếu: ${item.name}`);
    }

    const whQtyAfter = wh.qty_on_hand + diff;
    const whValueAfter = wh.value_on_hand + (isSurplus ? value : -value);
    const itemQtyAfter = item.qty_on_hand + diff;
    const itemValueAfter = item.value_on_hand + (isSurplus ? value : -value);
    await db.batch([
      db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(genId("smv"), companyId, item.id, isSurplus ? "in" : "out", body.posting_date, Math.abs(diff), unitCost, value, whQtyAfter, whValueAfter, voucher?.id ?? null, warehouseId, null, null, `Kiểm kê ${isSurplus ? "thừa" : "thiếu"}: ${item.name}`, user.id, now),
      upsertWhStockStmt(db, companyId, item.id, warehouseId, whQtyAfter, whValueAfter, now, wh.id),
      db.prepare("UPDATE inventory_items SET qty_on_hand = ?, value_on_hand = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(itemQtyAfter, itemValueAfter, now, item.id, companyId),
    ]);
    adjusted.push({ item_id: item.id, diff, value, kind: isSurplus ? "surplus" : "shortage" });
    if (isSurplus) surplusTotal += value; else shortageTotal += value;
  }

  await writeAudit(c.env.PLATFORM_DB, { action: "stock.stocktake", actor_user_id: user.id, target_type: "Warehouse", target_id: warehouseId, company_id: companyId, after: { adjusted: adjusted.length, surplusTotal, shortageTotal }, ip: ipOf(c) });
  return ok(c, { warehouse_id: warehouseId, adjusted, surplus_total: surplusTotal, shortage_total: shortageTotal });
});

/** Ghi sổ JV nhiều dòng (Nợ/Có tự do, phải cân) qua engine; lỗi → xóa mồ côi. */
async function postMultiJV(db: D1Database, companyId: string, userId: string, postingDate: string, lines: Array<{ account_id: string; debit: number; credit: number }>, remark: string) {
  const totalD = lines.reduce((a, l) => a + l.debit, 0);
  const totalC = lines.reduce((a, l) => a + l.credit, 0);
  const voucherId = genId("vch");
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [
    db.prepare(`INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, total_debit, total_credit, remarks, created_by, created_at, updated_at)
       VALUES (?,?, 'JV', NULL, ?, 'draft', ?, ?, ?, ?, ?, ?)`).bind(voucherId, companyId, postingDate, totalD, totalC, remark, userId, now, now),
  ];
  lines.forEach((l, i) => stmts.push(
    db.prepare(`INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no) VALUES (?,?,?,?,?,NULL,NULL,?,?)`)
      .bind(genId("vln"), voucherId, l.account_id, l.debit, l.credit, remark, i + 1)));
  await db.batch(stmts);
  try { return (await postVoucher(db, companyId, voucherId, userId)).voucher; }
  catch (e) { await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run(); throw e; }
}

// ===========================================================================
// POST /assemble — LẮP RÁP (doc 53 §5): xuất linh kiện (BQGQ) → nhập thành phẩm =
// tổng giá trị linh kiện. GL: Nợ TK kho TP / Có TK kho từng linh kiện. BOM inline.
// ===========================================================================
const bomLineSchema = z.object({ item_id: z.string().min(1), qty_per_unit: z.number().positive() });
const assembleSchema = z.object({
  product_item_id: z.string().min(1),
  qty: z.number().positive(),
  warehouse_id: z.string().trim().max(64).nullable().optional(),
  posting_date: z.string().regex(DATE_RE),
  components: z.array(bomLineSchema).min(1).max(100),
});

inventoryRoutes.post("/assemble", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, assembleSchema);
  const warehouseId = await resolveWarehouse(db, companyId, body.warehouse_id);

  const product = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, body.product_item_id, companyId);
  if (!product) throw new ApiError("ITEM_NOT_FOUND", 404, "Thành phẩm không tồn tại.");

  // Tính xuất từng linh kiện (BQGQ kho) + pre-check tồn.
  const issues: Array<{ item: ItemRow; whId: string; qty: number; value: number }> = [];
  const accSet = new Set<string>([product.inventory_account_id]);
  for (const comp of body.components) {
    const item = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, comp.item_id, companyId);
    if (!item) throw new ApiError("ITEM_NOT_FOUND", 404, `Linh kiện ${comp.item_id} không tồn tại.`);
    const needQty = comp.qty_per_unit * body.qty;
    const wh = await getWhStock(db, companyId, item.id, warehouseId);
    if (needQty > wh.qty_on_hand + EPS) throw new ApiError("INSUFFICIENT_STOCK", 422, `Linh kiện ${item.name} không đủ tồn (cần ${needQty}, còn ${wh.qty_on_hand}).`);
    const issueAll = Math.abs(needQty - wh.qty_on_hand) < EPS;
    const value = issueAll ? wh.value_on_hand : Math.round((wh.value_on_hand * needQty) / wh.qty_on_hand);
    issues.push({ item, whId: warehouseId, qty: needQty, value });
    accSet.add(item.inventory_account_id);
  }
  const totalValue = issues.reduce((a, x) => a + x.value, 0);
  if (totalValue <= 0) throw new ApiError("VALIDATION_ERROR", 422, "Tổng giá trị linh kiện = 0 (kiểm tra tồn/giá).");
  await assertAccountsPostable(db, companyId, [...accSet]);

  // GL: Nợ TK kho TP (tổng) / Có TK kho từng linh kiện.
  const glLines = [{ account_id: product.inventory_account_id, debit: totalValue, credit: 0 },
    ...issues.map((x) => ({ account_id: x.item.inventory_account_id, debit: 0, credit: x.value }))];
  const voucher = await postMultiJV(db, companyId, user.id, body.posting_date, glLines, `Lắp ráp: ${product.name}`);

  const now = nowIso();
  const stmts: D1PreparedStatement[] = [];
  for (const x of issues) {
    const wh = await getWhStock(db, companyId, x.item.id, warehouseId);
    const qa = wh.qty_on_hand - x.qty, va = wh.value_on_hand - x.value;
    stmts.push(
      db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
         VALUES (?,?,?, 'out', ?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(genId("smv"), companyId, x.item.id, body.posting_date, x.qty, x.qty > 0 ? Math.round(x.value / x.qty) : 0, x.value, qa, va, voucher.id, warehouseId, null, null, `Xuất lắp ráp: ${product.name}`, user.id, now),
      upsertWhStockStmt(db, companyId, x.item.id, warehouseId, qa, va, now, wh.id),
      db.prepare("UPDATE inventory_items SET qty_on_hand = qty_on_hand - ?, value_on_hand = value_on_hand - ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(x.qty, x.value, now, x.item.id, companyId),
    );
  }
  const pwh = await getWhStock(db, companyId, product.id, warehouseId);
  const pqa = pwh.qty_on_hand + body.qty, pva = pwh.value_on_hand + totalValue;
  stmts.push(
    db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'in', ?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(genId("smv"), companyId, product.id, body.posting_date, body.qty, Math.round(totalValue / body.qty), totalValue, pqa, pva, voucher.id, warehouseId, null, null, `Nhập lắp ráp: ${product.name}`, user.id, now),
    upsertWhStockStmt(db, companyId, product.id, warehouseId, pqa, pva, now, pwh.id),
    db.prepare("UPDATE inventory_items SET qty_on_hand = qty_on_hand + ?, value_on_hand = value_on_hand + ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(body.qty, totalValue, now, product.id, companyId),
  );
  await db.batch(stmts);

  await writeAudit(c.env.PLATFORM_DB, { action: "stock.assemble", actor_user_id: user.id, target_type: "InventoryItem", target_id: product.id, company_id: companyId, after: { qty: body.qty, total_value: totalValue }, ip: ipOf(c) });
  return ok(c, { product_item_id: product.id, qty: body.qty, total_value: totalValue, unit_cost: Math.round(totalValue / body.qty), voucher });
});

// ===========================================================================
// POST /disassemble — THÁO DỠ (doc 53 §5): xuất 1 thành phẩm (BQGQ) → nhập nhiều linh
// kiện, phân bổ giá trị TP theo tỷ trọng qty_per_unit. GL: Nợ TK kho linh kiện / Có TK kho TP.
// ===========================================================================
const disassembleSchema = z.object({
  product_item_id: z.string().min(1),
  qty: z.number().positive(),
  warehouse_id: z.string().trim().max(64).nullable().optional(),
  posting_date: z.string().regex(DATE_RE),
  components: z.array(bomLineSchema).min(1).max(100),
});

inventoryRoutes.post("/disassemble", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, disassembleSchema);
  const warehouseId = await resolveWarehouse(db, companyId, body.warehouse_id);

  const product = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, body.product_item_id, companyId);
  if (!product) throw new ApiError("ITEM_NOT_FOUND", 404, "Thành phẩm không tồn tại.");
  const pwh = await getWhStock(db, companyId, product.id, warehouseId);
  if (body.qty > pwh.qty_on_hand + EPS) throw new ApiError("INSUFFICIENT_STOCK", 422, `Thành phẩm không đủ tồn (còn ${pwh.qty_on_hand}).`);
  const issueAll = Math.abs(body.qty - pwh.qty_on_hand) < EPS;
  const totalValue = issueAll ? pwh.value_on_hand : Math.round((pwh.value_on_hand * body.qty) / pwh.qty_on_hand);
  if (totalValue <= 0) throw new ApiError("VALIDATION_ERROR", 422, "Giá trị thành phẩm tháo = 0.");

  // Phân bổ totalValue cho linh kiện theo tỷ trọng qty_per_unit (dòng cuối gom phần dư).
  const items: Array<{ item: ItemRow; qty: number }> = [];
  const accSet = new Set<string>([product.inventory_account_id]);
  let weightSum = 0;
  for (const comp of body.components) {
    const item = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, comp.item_id, companyId);
    if (!item) throw new ApiError("ITEM_NOT_FOUND", 404, `Linh kiện ${comp.item_id} không tồn tại.`);
    items.push({ item, qty: comp.qty_per_unit * body.qty });
    accSet.add(item.inventory_account_id);
    weightSum += comp.qty_per_unit * body.qty;
  }
  await assertAccountsPostable(db, companyId, [...accSet]);
  const values: number[] = [];
  let acc = 0;
  items.forEach((x, i) => { const v = i === items.length - 1 ? totalValue - acc : Math.round((totalValue * x.qty) / weightSum); values.push(v); acc += v; });

  const glLines = [{ account_id: product.inventory_account_id, debit: 0, credit: totalValue },
    ...items.map((x, i) => ({ account_id: x.item.inventory_account_id, debit: values[i], credit: 0 }))];
  const voucher = await postMultiJV(db, companyId, user.id, body.posting_date, glLines, `Tháo dỡ: ${product.name}`);

  const now = nowIso();
  const pqa = pwh.qty_on_hand - body.qty, pva = pwh.value_on_hand - totalValue;
  const stmts: D1PreparedStatement[] = [
    db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'out', ?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(genId("smv"), companyId, product.id, body.posting_date, body.qty, Math.round(totalValue / body.qty), totalValue, pqa, pva, voucher.id, warehouseId, null, null, `Xuất tháo dỡ: ${product.name}`, user.id, now),
    upsertWhStockStmt(db, companyId, product.id, warehouseId, pqa, pva, now, pwh.id),
    db.prepare("UPDATE inventory_items SET qty_on_hand = qty_on_hand - ?, value_on_hand = value_on_hand - ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(body.qty, totalValue, now, product.id, companyId),
  ];
  for (let i = 0; i < items.length; i++) {
    const x = items[i]; const v = values[i];
    const wh = await getWhStock(db, companyId, x.item.id, warehouseId);
    const qa = wh.qty_on_hand + x.qty, va = wh.value_on_hand + v;
    stmts.push(
      db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
         VALUES (?,?,?, 'in', ?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(genId("smv"), companyId, x.item.id, body.posting_date, x.qty, x.qty > 0 ? Math.round(v / x.qty) : 0, v, qa, va, voucher.id, warehouseId, null, null, `Nhập tháo dỡ: ${product.name}`, user.id, now),
      upsertWhStockStmt(db, companyId, x.item.id, warehouseId, qa, va, now, wh.id),
      db.prepare("UPDATE inventory_items SET qty_on_hand = qty_on_hand + ?, value_on_hand = value_on_hand + ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(x.qty, v, now, x.item.id, companyId),
    );
  }
  await db.batch(stmts);

  await writeAudit(c.env.PLATFORM_DB, { action: "stock.disassemble", actor_user_id: user.id, target_type: "InventoryItem", target_id: product.id, company_id: companyId, after: { qty: body.qty, total_value: totalValue }, ip: ipOf(c) });
  return ok(c, { product_item_id: product.id, qty: body.qty, total_value: totalValue, voucher });
});
