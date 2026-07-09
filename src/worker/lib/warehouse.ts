import { one } from "./db";
import { genId } from "./id";
import { nowIso } from "./time";
import { ApiError } from "./errors";

/* ============================================================================
 * Đa kho (0019) — helper dùng chung cho MỌI đường nhập/xuất kho (inventory.ts
 * receipt/issue, costing.ts nhập kho thành phẩm) để giữ BẤT BIẾN:
 *   inventory_items.qty/value_on_hand (TỔNG) = Σ item_warehouse_stock (theo kho).
 * BQGQ liên hoàn tính trên balance TỪNG KHO.
 * ========================================================================== */

export type WhStock = { id: string; qty_on_hand: number; value_on_hand: number };

/** Kho mặc định của company (id tất định 'whs_def_<company>', tạo nếu thiếu). Chỉ nhận kho CHƯA xóa. */
export async function ensureDefaultWarehouse(db: D1Database, companyId: string): Promise<string> {
  const id = `whs_def_${companyId}`;
  const ex = await one<{ id: string }>(db, "SELECT id FROM warehouses WHERE id = ? AND company_id = ? AND deleted_at IS NULL", id, companyId);
  if (ex) return ex.id;
  // Company có thể đã có kho code 'KHO-MD' (backfill migration) — ưu tiên dùng lại (chưa xóa).
  const byCode = await one<{ id: string }>(db, "SELECT id FROM warehouses WHERE company_id = ? AND code = ? AND deleted_at IS NULL", companyId, "KHO-MD");
  if (byCode) return byCode.id;
  const now = nowIso();
  await db.prepare(
    "INSERT INTO warehouses (id, company_id, code, name, status, created_at, updated_at) VALUES (?,?,?,?, 'active', ?, ?)",
  ).bind(id, companyId, "KHO-MD", "Kho mặc định", now, now).run();
  return id;
}

/** Resolve kho: warehouseId (kiểm thuộc company, chưa xóa) hoặc kho mặc định. */
export async function resolveWarehouse(db: D1Database, companyId: string, warehouseId: string | null | undefined): Promise<string> {
  if (warehouseId) {
    const wh = await one<{ id: string }>(db, "SELECT id FROM warehouses WHERE id = ? AND company_id = ? AND deleted_at IS NULL", warehouseId, companyId);
    if (!wh) throw new ApiError("WAREHOUSE_NOT_FOUND", 422, "Kho không tồn tại.");
    return wh.id;
  }
  return ensureDefaultWarehouse(db, companyId);
}

/** Balance tồn (SL + giá trị) của 1 hàng tại 1 kho (0/0 nếu chưa có dòng). */
export async function getWhStock(db: D1Database, companyId: string, itemId: string, warehouseId: string): Promise<WhStock> {
  const row = await one<WhStock>(
    db, "SELECT id, qty_on_hand, value_on_hand FROM item_warehouse_stock WHERE company_id = ? AND item_id = ? AND warehouse_id = ?",
    companyId, itemId, warehouseId,
  );
  return row ?? { id: "", qty_on_hand: 0, value_on_hand: 0 };
}

/** Statement upsert balance kho (INSERT nếu existingId rỗng, else UPDATE) — đưa vào db.batch. */
export function upsertWhStockStmt(db: D1Database, companyId: string, itemId: string, warehouseId: string, qty: number, value: number, now: string, existingId: string) {
  if (existingId) {
    return db.prepare("UPDATE item_warehouse_stock SET qty_on_hand = ?, value_on_hand = ?, updated_at = ? WHERE id = ?").bind(qty, value, now, existingId);
  }
  return db.prepare(
    "INSERT INTO item_warehouse_stock (id, company_id, item_id, warehouse_id, qty_on_hand, value_on_hand, updated_at) VALUES (?,?,?,?,?,?,?)",
  ).bind(genId("iws"), companyId, itemId, warehouseId, qty, value, now);
}
