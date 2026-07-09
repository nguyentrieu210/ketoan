-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0019_multi_warehouse.sql
-- ĐA KHO THẬT (Phase kho): tồn kho + giá xuất BQGQ theo TỪNG KHO.
-- NON-DESTRUCTIVE: ADD COLUMN nullable + bảng mới + BACKFILL tồn cũ vào "Kho mặc
-- định" (không mất dữ liệu, không đổi cột cũ). inventory_items.qty/value_on_hand
-- GIỮ nguyên = TỔNG tồn mọi kho (KhoPage/báo cáo cũ đọc total vẫn đúng).
-- =====================================================================

-- 1) Mỗi lần nhập/xuất gắn kho (moves cũ = NULL → coi như kho mặc định).
ALTER TABLE stock_moves ADD COLUMN warehouse_id TEXT;

-- 2) Balance tồn kho theo (hàng, kho) — nguồn tính BQGQ liên hoàn PER KHO.
CREATE TABLE IF NOT EXISTS item_warehouse_stock (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL,
  item_id       TEXT NOT NULL REFERENCES inventory_items(id),
  warehouse_id  TEXT NOT NULL REFERENCES warehouses(id),
  qty_on_hand   REAL NOT NULL DEFAULT 0,
  value_on_hand INTEGER NOT NULL DEFAULT 0,          -- đồng VND
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(item_id, warehouse_id)
);
CREATE INDEX IF NOT EXISTS idx_iws_company ON item_warehouse_stock(company_id, warehouse_id);
CREATE INDEX IF NOT EXISTS idx_iws_item ON item_warehouse_stock(item_id);

-- 3) "Kho mặc định" cho mỗi company đang có hàng hóa (id tất định, code dành riêng).
--    INSERT OR IGNORE: nếu company đã có kho code 'KHO-MD' hoặc id trùng thì bỏ qua.
INSERT OR IGNORE INTO warehouses (id, company_id, code, name, status, created_at, updated_at)
  SELECT 'whs_def_' || company_id, company_id, 'KHO-MD', 'Kho mặc định', 'active',
         strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
    FROM (SELECT DISTINCT company_id FROM inventory_items WHERE deleted_at IS NULL);

-- 4) Backfill: tồn hiện tại của từng hàng → dồn vào Kho mặc định (KHO-MD) THỰC TẾ của
--    company đó (subquery — tránh trỏ orphan nếu company đã có sẵn kho code 'KHO-MD').
--    EXISTS guard: chỉ backfill khi company có kho KHO-MD (warehouse_id NOT NULL).
INSERT OR IGNORE INTO item_warehouse_stock (id, company_id, item_id, warehouse_id, qty_on_hand, value_on_hand, updated_at)
  SELECT 'iws_' || i.id, i.company_id, i.id,
         (SELECT w.id FROM warehouses w WHERE w.company_id = i.company_id AND w.code = 'KHO-MD' AND w.deleted_at IS NULL LIMIT 1),
         i.qty_on_hand, i.value_on_hand, strftime('%Y-%m-%dT%H:%M:%fZ','now')
    FROM inventory_items i
   WHERE i.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM warehouses w WHERE w.company_id = i.company_id AND w.code = 'KHO-MD' AND w.deleted_at IS NULL);
-- =====================================================================
-- Hết 0019_multi_warehouse.sql — 1 ADD COLUMN + 1 bảng + seed kho mặc định + backfill.
-- =====================================================================
