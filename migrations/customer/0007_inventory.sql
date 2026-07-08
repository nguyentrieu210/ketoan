-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0007_inventory.sql
-- KHO (156/152) + TÍNH GIÁ XUẤT KHO — bình quân gia quyền LIÊN HOÀN (moving average).
--
-- Engine (tự viết, phần "lõi ERPNext" theo roadmap 41):
--   * Nhập kho : Nợ 156 / Có <nguồn 331/111/112> = SL × đơn giá nhập.
--       → qty_on_hand += SL; value_on_hand += giá trị.
--   * Xuất kho : Nợ 632 / Có 156 = SL × ĐƠN GIÁ BÌNH QUÂN hiện hành.
--       đơn giá BQ = value_on_hand / qty_on_hand tại thời điểm xuất.
--       Xuất HẾT (SL = tồn) → lấy trọn value_on_hand (đảm bảo tồn=0 thì giá trị=0).
--   * Bất biến: value_on_hand = Σ(giá trị nhập − giá trị xuất) ; Σ item.value_on_hand
--     = số dư GL các TK kho (đối chiếu được).
--   * SL = REAL (đvt lẻ kg/m). Tiền = INTEGER (đồng). Ghi sổ qua postVoucher().
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS stock_moves;
DROP TABLE IF EXISTS inventory_items;

-- ---------------------------------------------------------------------
-- inventory_items — hàng hóa / vật tư. Tồn (SL + giá trị) cập nhật liên hoàn.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_items (
  id                   TEXT PRIMARY KEY,
  company_id           TEXT NOT NULL,
  code                 TEXT,
  name                 TEXT NOT NULL,
  unit                 TEXT,                                    -- đơn vị tính (cái, kg, m...)
  inventory_account_id TEXT NOT NULL REFERENCES accounts(id),   -- 156/152 (TK kho)
  cogs_account_id      TEXT NOT NULL REFERENCES accounts(id),   -- 632 (giá vốn hàng bán)
  qty_on_hand          REAL NOT NULL DEFAULT 0,                 -- tồn số lượng
  value_on_hand        INTEGER NOT NULL DEFAULT 0,              -- tồn giá trị (đồng)
  status               TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  created_by           TEXT,
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at           TEXT,
  UNIQUE(company_id, code),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_items_company ON inventory_items(company_id, status);

-- ---------------------------------------------------------------------
-- stock_moves — thẻ kho (nhập/xuất), kèm SNAPSHOT tồn sau mỗi lần (qty/value_after).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_moves (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL,
  item_id      TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  move_type    TEXT NOT NULL CHECK(move_type IN ('in','out')),
  posting_date TEXT NOT NULL,
  qty          REAL NOT NULL,                        -- số lượng (dương)
  unit_cost    INTEGER NOT NULL,                     -- đơn giá (nhập: giá nhập; xuất: giá BQ)
  value        INTEGER NOT NULL,                     -- giá trị (đồng)
  qty_after    REAL NOT NULL,                        -- tồn SL sau bút toán
  value_after  INTEGER NOT NULL,                     -- tồn giá trị sau bút toán
  voucher_id   TEXT REFERENCES accounting_vouchers(id),
  party_type   TEXT,
  party_id     TEXT,                                 -- NCC (nhập) / KH (xuất)
  description  TEXT,
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_moves_item ON stock_moves(item_id, posting_date, created_at);
CREATE INDEX IF NOT EXISTS idx_moves_company ON stock_moves(company_id, posting_date);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0007_inventory.sql (CUSTOMER_DB) — 2 bảng: inventory_items + stock_moves
-- =====================================================================
