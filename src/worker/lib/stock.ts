import { one } from "./db";
import { genId } from "./id";
import { nowIso } from "./time";
import { ApiError } from "./errors";
import { getWhStock, upsertWhStockStmt } from "./warehouse";
import { postVoucher, cancelVoucher } from "./posting";

/* ============================================================================
 * Giá vốn tự động khi bán hàng (doc 50): xuất kho BQGQ liên hoàn theo kho
 * (Nợ 632 / Có 156) gắn liền chứng từ bán hàng — "1 chứng từ = doanh thu + giá vốn".
 * issueStockCogs: post giá vốn + trừ tồn. reverseStockCogs: đảo khi hủy hóa đơn.
 * ========================================================================== */

const EPS = 1e-9;

export type CogsItem = { id: string; name: string; inventory_account_id: string; cogs_account_id: string; qty_on_hand: number; value_on_hand: number };
export type CogsResult = { voucher_id: string | null; value: number; qty: number; warehouse_id: string; unit_cost: number };

/** Kiểm tra tồn đủ để xuất giá vốn (pre-check trước khi ghi sổ doanh thu). */
export async function assertCogsStock(db: D1Database, companyId: string, itemId: string, warehouseId: string, qty: number): Promise<void> {
  const wh = await getWhStock(db, companyId, itemId, warehouseId);
  if (qty > wh.qty_on_hand + EPS) throw new ApiError("INSUFFICIENT_STOCK", 422, `Tồn kho không đủ để xuất giá vốn (kho còn ${wh.qty_on_hand}).`);
}

/** Xuất kho giá vốn BQGQ cho 1 dòng bán: Nợ 632 / Có 156 + trừ tồn + stock_move.
 *  value = 0 (tồn giá trị 0) → không sinh chứng từ, chỉ trừ số lượng. */
export async function issueStockCogs(
  db: D1Database, companyId: string, userId: string, item: CogsItem,
  warehouseId: string, qty: number, postingDate: string, partyId: string | null,
): Promise<CogsResult> {
  const wh = await getWhStock(db, companyId, item.id, warehouseId);
  if (qty > wh.qty_on_hand + EPS) throw new ApiError("INSUFFICIENT_STOCK", 422, `Tồn kho không đủ (kho còn ${wh.qty_on_hand}).`);
  const issueAll = Math.abs(qty - wh.qty_on_hand) < EPS;
  const value = issueAll ? wh.value_on_hand : Math.round((wh.value_on_hand * qty) / wh.qty_on_hand);
  const unitCost = value > 0 ? Math.round(value / qty) : 0;

  let voucherId: string | null = null;
  if (value > 0) {
    voucherId = genId("vch");
    const now = nowIso();
    await db.batch([
      db.prepare(`INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, party_type, party_id, total_debit, total_credit, remarks, created_by, created_at, updated_at)
         VALUES (?,?, 'JV', NULL, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`).bind(voucherId, companyId, postingDate, partyId ? "customer" : null, partyId, value, value, `Giá vốn bán hàng: ${item.name}`, userId, now, now),
      db.prepare(`INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no) VALUES (?,?,?,?,0,NULL,NULL,?,1)`).bind(genId("vln"), voucherId, item.cogs_account_id, value, `Giá vốn ${item.name}`),
      db.prepare(`INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no) VALUES (?,?,?,0,?,NULL,NULL,?,2)`).bind(genId("vln"), voucherId, item.inventory_account_id, value, `Xuất kho ${item.name}`),
    ]);
    try { await postVoucher(db, companyId, voucherId, userId); }
    catch (e) { await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run(); throw e; }
  }

  const now = nowIso();
  const whQtyAfter = wh.qty_on_hand - qty;
  const whValueAfter = wh.value_on_hand - value;
  await db.batch([
    db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'out', ?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(genId("smv"), companyId, item.id, postingDate, qty, unitCost, value, whQtyAfter, whValueAfter, voucherId, warehouseId, partyId ? "customer" : null, partyId, `Giá vốn bán hàng: ${item.name}`, userId, now),
    upsertWhStockStmt(db, companyId, item.id, warehouseId, whQtyAfter, whValueAfter, now, wh.id),
    db.prepare("UPDATE inventory_items SET qty_on_hand = qty_on_hand - ?, value_on_hand = value_on_hand - ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(qty, value, now, item.id, companyId),
  ]);
  return { voucher_id: voucherId, value, qty, warehouse_id: warehouseId, unit_cost: unitCost };
}

/** Đảo giá vốn khi hủy hóa đơn: hủy chứng từ 632/156 (đảo GL) + nhập lại tồn qty+value. */
export async function reverseStockCogs(
  db: D1Database, companyId: string, userId: string, roles: string[],
  link: { id: string; item_id: string; warehouse_id: string; qty: number; value: number; voucher_id: string | null },
  reason: string,
): Promise<void> {
  if (link.voucher_id) await cancelVoucher(db, companyId, link.voucher_id, reason, userId, roles);
  const wh = await getWhStock(db, companyId, link.item_id, link.warehouse_id);
  const now = nowIso();
  const whQtyAfter = wh.qty_on_hand + link.qty;
  const whValueAfter = wh.value_on_hand + link.value;
  const unitCost = link.qty > 0 ? Math.round(link.value / link.qty) : 0;
  await db.batch([
    db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'in', ?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(genId("smv"), companyId, link.item_id, now.slice(0, 10), link.qty, unitCost, link.value, whQtyAfter, whValueAfter, null, link.warehouse_id, null, null, "Nhập lại kho do hủy hóa đơn bán", userId, now),
    upsertWhStockStmt(db, companyId, link.item_id, link.warehouse_id, whQtyAfter, whValueAfter, now, wh.id),
    db.prepare("UPDATE inventory_items SET qty_on_hand = qty_on_hand + ?, value_on_hand = value_on_hand + ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(link.qty, link.value, now, link.item_id, companyId),
    db.prepare("UPDATE invoice_cogs SET reversed = 1 WHERE id = ?").bind(link.id),
  ]);
}

/** NHẬP KHO khi mua hàng (doc 51): tăng tồn theo giá mua. Hóa đơn mua ĐÃ hạch toán
 *  Nợ 15x/Có 331 (dòng account_id = TK kho) → KHÔNG sinh voucher phụ, chỉ cập nhật tồn
 *  + stock_move (voucher_id = chứng từ mua) + đơn giá mua gần nhất. */
export async function receiveStockPurchase(
  db: D1Database, companyId: string, userId: string, item: CogsItem,
  warehouseId: string, qty: number, value: number, postingDate: string, voucherId: string | null, partyId: string | null,
): Promise<{ value: number; qty: number; warehouse_id: string; unit_cost: number; voucher_id: string | null }> {
  const wh = await getWhStock(db, companyId, item.id, warehouseId);
  const unitCost = qty > 0 ? Math.round(value / qty) : 0;
  const now = nowIso();
  const whQtyAfter = wh.qty_on_hand + qty;
  const whValueAfter = wh.value_on_hand + value;
  await db.batch([
    db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'in', ?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(genId("smv"), companyId, item.id, postingDate, qty, unitCost, value, whQtyAfter, whValueAfter, voucherId, warehouseId, partyId ? "supplier" : null, partyId, `Nhập kho mua hàng: ${item.name}`, userId, now),
    upsertWhStockStmt(db, companyId, item.id, warehouseId, whQtyAfter, whValueAfter, now, wh.id),
    db.prepare("UPDATE inventory_items SET qty_on_hand = qty_on_hand + ?, value_on_hand = value_on_hand + ?, last_purchase_price = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(qty, value, unitCost, now, item.id, companyId),
  ]);
  return { value, qty, warehouse_id: warehouseId, unit_cost: unitCost, voucher_id: voucherId };
}

/** Đảo NHẬP KHO khi hủy hóa đơn mua: giảm tồn qty+value. Chứng từ mua (Nợ15x/Có331)
 *  đã được cancelVoucher ở luồng hủy hóa đơn nên ở đây KHÔNG đụng GL. */
export async function reverseStockReceipt(
  db: D1Database, companyId: string, userId: string,
  link: { id: string; item_id: string; warehouse_id: string; qty: number; value: number },
): Promise<void> {
  const wh = await getWhStock(db, companyId, link.item_id, link.warehouse_id);
  const now = nowIso();
  const whQtyAfter = wh.qty_on_hand - link.qty;
  const whValueAfter = wh.value_on_hand - link.value;
  const unitCost = link.qty > 0 ? Math.round(link.value / link.qty) : 0;
  await db.batch([
    db.prepare(`INSERT INTO stock_moves (id, company_id, item_id, move_type, posting_date, qty, unit_cost, value, qty_after, value_after, voucher_id, warehouse_id, party_type, party_id, description, created_by, created_at)
       VALUES (?,?,?, 'out', ?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(genId("smv"), companyId, link.item_id, now.slice(0, 10), link.qty, unitCost, link.value, whQtyAfter, whValueAfter, null, link.warehouse_id, null, null, "Xuất kho do hủy hóa đơn mua", userId, now),
    upsertWhStockStmt(db, companyId, link.item_id, link.warehouse_id, whQtyAfter, whValueAfter, now, wh.id),
    db.prepare("UPDATE inventory_items SET qty_on_hand = qty_on_hand - ?, value_on_hand = value_on_hand - ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(link.qty, link.value, now, link.item_id, companyId),
    db.prepare("UPDATE invoice_cogs SET reversed = 1 WHERE id = ?").bind(link.id),
  ]);
}

/** Item cho giá vốn (đủ trường TK + tồn) — dùng khi post hóa đơn bán. */
export async function loadCogsItem(db: D1Database, companyId: string, itemId: string): Promise<(CogsItem & { track_inventory: number | null }) | null> {
  return one<CogsItem & { track_inventory: number | null }>(
    db,
    "SELECT id, name, inventory_account_id, cogs_account_id, qty_on_hand, value_on_hand, track_inventory FROM inventory_items WHERE id = ? AND company_id = ? AND deleted_at IS NULL",
    itemId, companyId,
  );
}
