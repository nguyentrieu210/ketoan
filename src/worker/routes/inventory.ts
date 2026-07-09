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
  status: string; created_at: string; updated_at: string; deleted_at: string | null;
};
// Cột metadata Phase 3 — dùng chung SELECT + INSERT + UPDATE (không gồm 2 TK bắt buộc).
const ITEM_EXTRA = [
  "group_id", "item_type", "unit_id", "sale_price", "vat_rate", "min_stock",
  "revenue_account_id", "track_inventory", "specification", "default_supplier_id",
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

const createItemSchema = z.object({
  code: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(255),
  unit: z.string().trim().max(32).nullable().optional(),
  inventory_account_id: z.string().optional(),   // mặc định 156
  cogs_account_id: z.string().optional(),        // mặc định 632
  // Phase 3 metadata (đều optional)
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
});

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
  const extraVals = ITEM_EXTRA.map((k) => bodyRec[k] ?? null);
  await db.prepare(
    `INSERT INTO inventory_items (id, company_id, code, name, unit, inventory_account_id, cogs_account_id, ${ITEM_EXTRA.join(", ")}, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,${ITEM_EXTRA.map(() => "?").join(",")},?,?,?)`,
  ).bind(id, companyId, body.code ?? null, body.name, body.unit ?? null, invAcc, cogsAcc, ...extraVals, user.id, now, now).run();
  const created = await one<ItemRow>(db, `SELECT ${ITEM_COLS} FROM inventory_items WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "item.create", actor_user_id: user.id, target_type: "InventoryItem", target_id: id, company_id: companyId, after: created, ip: ipOf(c) });
  return ok(c, { item: created }, 201);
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
