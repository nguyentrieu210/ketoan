-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0011_costing.sql
-- GIÁ THÀNH SẢN PHẨM — lệnh sản xuất tập hợp chi phí vào TK 154 (dở dang).
--
--   Tập hợp chi phí : Nợ 154 / Có <nguồn 152/334/214/331/111> = giá trị (từng khoản).
--   Hoàn thành      : giá thành đơn vị = tổng CP 154 / SL; nhập kho thành phẩm
--                     Nợ <TK kho SP của item> / Có 154 = tổng CP → 154 về 0.
--                     Đồng thời tăng tồn item (SL + giá trị) qua stock_moves.
--   TK 154 tự tạo nếu COA chưa có (route). Ghi sổ qua postVoucher().
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS production_costs;
DROP TABLE IF EXISTS production_orders;

-- ---------------------------------------------------------------------
-- production_orders — lệnh sản xuất.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS production_orders (
  id                 TEXT PRIMARY KEY,
  company_id         TEXT NOT NULL,
  code               TEXT,
  product_item_id    TEXT NOT NULL REFERENCES inventory_items(id),  -- thành phẩm (là 1 hàng hóa/vật tư)
  qty                REAL NOT NULL,                                  -- sản lượng
  start_date         TEXT NOT NULL,
  wip_account_id     TEXT NOT NULL REFERENCES accounts(id),          -- 154

  total_cost         INTEGER NOT NULL DEFAULT 0,                     -- CP đã tập hợp (đồng)
  unit_cost          INTEGER NOT NULL DEFAULT 0,                     -- giá thành đơn vị (khi hoàn thành)
  status             TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','completed','cancelled')),
  completion_date    TEXT,
  receipt_voucher_id TEXT REFERENCES accounting_vouchers(id),        -- chứng từ nhập kho thành phẩm

  created_by         TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at         TEXT,
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_prodord_company ON production_orders(company_id, status);

-- ---------------------------------------------------------------------
-- production_costs — khoản chi phí tập hợp cho 1 lệnh (Nợ 154/Có nguồn).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS production_costs (
  id                TEXT PRIMARY KEY,
  company_id        TEXT NOT NULL,
  order_id          TEXT NOT NULL REFERENCES production_orders(id) ON DELETE CASCADE,
  cost_date         TEXT NOT NULL,
  cost_type         TEXT NOT NULL CHECK(cost_type IN ('material','labor','overhead','other')),
  amount            INTEGER NOT NULL,
  source_account_id TEXT NOT NULL REFERENCES accounts(id),           -- 152/334/214/331/111...
  voucher_id        TEXT REFERENCES accounting_vouchers(id),
  description       TEXT,
  created_by        TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_prodcost_order ON production_costs(order_id, created_at);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0011_costing.sql (CUSTOMER_DB) — 2 bảng: production_orders + production_costs
-- =====================================================================
