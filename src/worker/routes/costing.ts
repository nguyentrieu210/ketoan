import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { writeAudit } from "../lib/audit";
import { parseBody } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { postVoucher, assertAccountsPostable } from "../lib/posting";
import { ensureDefaultWarehouse, getWhStock, upsertWhStockStmt } from "../lib/warehouse";

/* ============================================================================
 * GIÁ THÀNH SẢN PHẨM — lệnh sản xuất tập hợp chi phí vào 154.
 *   Tập hợp : Nợ 154 / Có <nguồn 152/334/214/331> = giá trị.
 *   Hoàn thành: giá thành đơn vị = tổng CP/SL; Nợ <kho SP>/Có 154 = tổng CP;
 *              tăng tồn thành phẩm (SL+giá trị) qua stock_moves. 154 về 0.
 * TK 154 tự tạo (tài sản) nếu COA thiếu. Ghi sổ qua postVoucher().
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const money = z.number().int().min(1);

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

/** Tìm/ tạo TK 154 (tài sản). */
async function ensureWip(db: D1Database, companyId: string): Promise<string> {
  const ex = await one<{ id: string }>(db, "SELECT id FROM accounts WHERE company_id = ? AND account_number = '154' AND deleted_at IS NULL", companyId);
  if (ex) return ex.id;
  const id = genId("acc");
  const now = nowIso();
  await db.prepare(
    `INSERT INTO accounts (id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, created_at, updated_at)
     VALUES (?,?, '154','154','Chi phí sản xuất, kinh doanh dở dang', 'asset','Asset', NULL, 0, 'VND', 'active', ?, ?)`,
  ).bind(id, companyId, now, now).run();
  return id;
}

async function postSimpleJV(db: D1Database, companyId: string, userId: string, postingDate: string, debitAccId: string, creditAccId: string, amount: number, remark: string) {
  const voucherId = genId("vch");
  const now = nowIso();
  await db.batch([
    db.prepare(`INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, total_debit, total_credit, remarks, created_by, created_at, updated_at) VALUES (?,?, 'JV', NULL, ?, 'draft', ?, ?, ?, ?, ?, ?)`).bind(voucherId, companyId, postingDate, amount, amount, remark, userId, now, now),
    db.prepare(`INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no) VALUES (?,?,?,?,0,NULL,NULL,?,1)`).bind(genId("vln"), voucherId, debitAccId, amount, remark),
    db.prepare(`INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no) VALUES (?,?,?,0,?,NULL,NULL,?,2)`).bind(genId("vln"), voucherId, creditAccId, amount, remark),
  ]);
  try { return (await postVoucher(db, companyId, voucherId, userId)).voucher; }
  catch (e) { await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run(); throw e; }
}

type OrderRow = {
  id: string; company_id: string; code: string | null; product_item_id: string; qty: number; start_date: string;
  wip_account_id: string; total_cost: number; unit_cost: number; status: string; completion_date: string | null; receipt_voucher_id: string | null;
  created_at: string; updated_at: string; deleted_at: string | null;
};
const O_COLS = "id, company_id, code, product_item_id, qty, start_date, wip_account_id, total_cost, unit_cost, status, completion_date, receipt_voucher_id, created_at, updated_at, deleted_at";

export const costingRoutes = new Hono<AppEnv>();
costingRoutes.use("*", authMiddleware);
costingRoutes.use("*", resolveCompany);

// GET /orders — danh sách lệnh SX (kèm tên thành phẩm).
costingRoutes.get("/orders", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const items = await all(
    db,
    `SELECT o.${"id, code, product_item_id, qty, start_date, total_cost, unit_cost, status, completion_date".split(", ").join(", o.")},
            it.name AS product_name, it.unit AS product_unit
       FROM production_orders o JOIN inventory_items it ON it.id = o.product_item_id
      WHERE o.company_id = ? AND o.deleted_at IS NULL ORDER BY o.start_date DESC, o.created_at DESC`,
    companyId,
  );
  return ok(c, { items });
});

// GET /orders/:id — chi tiết + các khoản chi phí.
costingRoutes.get("/orders/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const item = await one<OrderRow & { product_name: string; product_unit: string | null }>(
    db, `SELECT ${O_COLS.split(", ").map((x) => "o." + x).join(", ")}, it.name AS product_name, it.unit AS product_unit FROM production_orders o JOIN inventory_items it ON it.id = o.product_item_id WHERE o.id = ? AND o.company_id = ? AND o.deleted_at IS NULL`,
    c.req.param("id"), companyId,
  );
  if (!item) throw new ApiError("ORDER_NOT_FOUND", 404);
  const costs = await all(db, "SELECT id, cost_date, cost_type, amount, source_account_id, voucher_id, description FROM production_costs WHERE order_id = ? ORDER BY created_at ASC", item.id);
  return ok(c, { item, costs, unit_cost_est: item.qty > 0 ? Math.round(item.total_cost / item.qty) : 0 });
});

// POST /orders — tạo lệnh sản xuất.
const createSchema = z.object({
  code: z.string().trim().max(64).nullable().optional(),
  product_item_id: z.string().min(1),
  qty: z.number().positive(),
  start_date: z.string().regex(DATE_RE),
});
costingRoutes.post("/orders", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);
  const product = await one<{ id: string }>(db, "SELECT id FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL", body.product_item_id, companyId);
  if (!product) throw new ApiError("ITEM_NOT_FOUND", 422, "Thành phẩm phải là 1 hàng hóa trong kho.");
  const wip = await ensureWip(db, companyId);
  const id = genId("po");
  const now = nowIso();
  await db.prepare(
    `INSERT INTO production_orders (id, company_id, code, product_item_id, qty, start_date, wip_account_id, status, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?, 'open', ?, ?, ?)`,
  ).bind(id, companyId, body.code ?? null, body.product_item_id, body.qty, body.start_date, wip, user.id, now, now).run();
  const created = await one<OrderRow>(db, `SELECT ${O_COLS} FROM production_orders WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "prodorder.create", actor_user_id: user.id, target_type: "ProductionOrder", target_id: id, company_id: companyId, after: created, ip: ipOf(c) });
  return ok(c, { item: created }, 201);
});

// POST /orders/:id/cost — tập hợp 1 khoản chi phí: Nợ 154 / Có nguồn.
const costSchema = z.object({
  cost_date: z.string().regex(DATE_RE),
  cost_type: z.enum(["material", "labor", "overhead", "other"]),
  amount: money,
  source_account_id: z.string().min(1),
  description: z.string().trim().max(500).nullable().optional(),
});
costingRoutes.post("/orders/:id/cost", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, costSchema);
  const o = await one<OrderRow>(db, `SELECT ${O_COLS} FROM production_orders WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
  if (!o) throw new ApiError("ORDER_NOT_FOUND", 404);
  if (o.status !== "open") throw new ApiError("ORDER_NOT_OPEN", 409, "Lệnh đã hoàn thành hoặc đã hủy.");
  await assertAccountsPostable(db, companyId, [o.wip_account_id, body.source_account_id]);

  const CT: Record<string, string> = { material: "NVL trực tiếp", labor: "Nhân công trực tiếp", overhead: "Chi phí SXC", other: "Chi phí khác" };
  const voucher = await postSimpleJV(db, companyId, user.id, body.cost_date, o.wip_account_id, body.source_account_id, body.amount, `Tập hợp CP (${CT[body.cost_type]}): ${o.code ?? o.id}`);

  const now = nowIso();
  await db.batch([
    db.prepare(`INSERT INTO production_costs (id, company_id, order_id, cost_date, cost_type, amount, source_account_id, voucher_id, description, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(genId("pc"), companyId, id, body.cost_date, body.cost_type, body.amount, body.source_account_id, voucher.id, body.description ?? null, user.id, now),
    db.prepare("UPDATE production_orders SET total_cost = total_cost + ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(body.amount, now, id, companyId),
  ]);
  const updated = await one<OrderRow>(db, `SELECT ${O_COLS} FROM production_orders WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "prodorder.cost", actor_user_id: user.id, target_type: "ProductionOrder", target_id: id, company_id: companyId, after: { type: body.cost_type, amount: body.amount }, ip: ipOf(c) });
  return ok(c, { item: updated, voucher });
});

// POST /orders/:id/complete — hoàn thành: nhập kho thành phẩm Nợ <kho SP>/Có 154.
costingRoutes.post("/orders/:id/complete", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, z.object({ completion_date: z.string().regex(DATE_RE) }));
  const o = await one<OrderRow>(db, `SELECT ${O_COLS} FROM production_orders WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
  if (!o) throw new ApiError("ORDER_NOT_FOUND", 404);
  if (o.status !== "open") throw new ApiError("ORDER_NOT_OPEN", 409);
  if (o.total_cost <= 0) throw new ApiError("ORDER_NO_COST", 422, "Lệnh chưa tập hợp chi phí nào.");

  const item = await one<{ id: string; inventory_account_id: string; qty_on_hand: number; value_on_hand: number; name: string }>(
    db, "SELECT id, inventory_account_id, qty_on_hand, value_on_hand, name FROM inventory_items WHERE id = ? AND company_id = ?", o.product_item_id, companyId,
  );
  if (!item) throw new ApiError("ITEM_NOT_FOUND", 404);
  await assertAccountsPostable(db, companyId, [item.inventory_account_id, o.wip_account_id]);

  const unitCost = Math.round(o.total_cost / o.qty);
  // Nhập kho thành phẩm: Nợ <kho SP> / Có 154 = tổng CP.
  const voucher = await postSimpleJV(db, companyId, user.id, body.completion_date, item.inventory_account_id, o.wip_account_id, o.total_cost, `Nhập kho thành phẩm: ${item.name}`);

  // Đa kho (0019): nhập kho TP vào Kho mặc định + cập nhật balance kho (giữ bất biến total=Σ kho).
  const warehouseId = await ensureDefaultWarehouse(db, companyId);
  const wh = await getWhStock(db, companyId, item.id, warehouseId);
  const whQtyAfter = wh.qty_on_hand + o.qty;
  const whValueAfter = wh.value_on_hand + o.total_cost;
  const qtyAfter = item.qty_on_hand + o.qty;
  const valueAfter = item.value_on_hand + o.total_cost;
  const now = nowIso();
  await db.batch([
    db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at) VALUES (?,?,?, 'in', ?,?,?,?,?,?,?,?,NULL,NULL,?,?,?)`).bind(genId("smv"), companyId, item.id, body.completion_date, o.qty, unitCost, o.total_cost, whQtyAfter, whValueAfter, voucher.id, warehouseId, `Nhập kho thành phẩm từ lệnh ${o.code ?? o.id}`, user.id, now),
    upsertWhStockStmt(db, companyId, item.id, warehouseId, whQtyAfter, whValueAfter, now, wh.id),
    db.prepare("UPDATE inventory_items SET qty_on_hand = ?, value_on_hand = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(qtyAfter, valueAfter, now, item.id, companyId),
    db.prepare("UPDATE production_orders SET status='completed', unit_cost=?, completion_date=?, receipt_voucher_id=?, updated_at=? WHERE id=? AND company_id=? AND status='open'").bind(unitCost, body.completion_date, voucher.id, now, id, companyId),
  ]);
  const updated = await one<OrderRow>(db, `SELECT ${O_COLS} FROM production_orders WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "prodorder.complete", actor_user_id: user.id, target_type: "ProductionOrder", target_id: id, company_id: companyId, after: { total_cost: o.total_cost, unit_cost: unitCost }, ip: ipOf(c) });
  return ok(c, { item: updated, unit_cost: unitCost, voucher });
});
