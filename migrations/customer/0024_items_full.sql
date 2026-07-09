-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0024_items_full.sql
-- Form "Vật tư hàng hóa" 1:1 MISA (khối lớn nhất doc 47). Mở rộng inventory_items
-- (Thông tin ngầm định TK + đơn giá/thuế + top fields) + 4 bảng con (chiết khấu
-- bậc SL, đơn vị chuyển đổi, combo, multi-nhóm). NON-DESTRUCTIVE (ADD COLUMN + bảng mới).
-- inventory_account_id (kho 156) / cogs_account_id (632) / revenue_account_id (511) ĐÃ CÓ.
-- =====================================================================

-- Thông tin ngầm định — tài khoản mặc định (ngoài kho/giá vốn/doanh thu đã có).
ALTER TABLE inventory_items ADD COLUMN default_warehouse_id      TEXT;     -- kho ngầm định (FK warehouses)
ALTER TABLE inventory_items ADD COLUMN discount_account_id       TEXT;     -- TK giảm giá hàng bán (5213)
ALTER TABLE inventory_items ADD COLUMN sale_return_account_id    TEXT;     -- TK hàng bán bị trả lại (5212)
ALTER TABLE inventory_items ADD COLUMN sales_discount_account_id TEXT;     -- TK chiết khấu thương mại (5211)

-- Đơn giá + thuế suất.
ALTER TABLE inventory_items ADD COLUMN fixed_purchase_price      INTEGER;  -- đơn giá mua cố định (VND)
ALTER TABLE inventory_items ADD COLUMN last_purchase_price       INTEGER;  -- đơn giá mua gần nhất (tự cập nhật khi nhập)
ALTER TABLE inventory_items ADD COLUMN import_tax_rate           TEXT;     -- thuế suất thuế nhập khẩu (%)
ALTER TABLE inventory_items ADD COLUMN export_tax_rate           TEXT;     -- thuế suất thuế xuất khẩu (%)
ALTER TABLE inventory_items ADD COLUMN ckmh_rate                 TEXT;     -- tỷ lệ chiết khấu mua hàng (%)
ALTER TABLE inventory_items ADD COLUMN ttdb_group                TEXT;     -- nhóm HHDV chịu thuế TTĐB

-- Top fields.
ALTER TABLE inventory_items ADD COLUMN warranty_months           INTEGER;  -- thời hạn bảo hành (tháng)
ALTER TABLE inventory_items ADD COLUMN origin                    TEXT;     -- nguồn gốc
ALTER TABLE inventory_items ADD COLUMN purchase_desc             TEXT;     -- diễn giải khi mua
ALTER TABLE inventory_items ADD COLUMN sale_desc                 TEXT;     -- diễn giải khi bán
ALTER TABLE inventory_items ADD COLUMN special_type              TEXT;     -- loại hàng hóa đặc trưng
ALTER TABLE inventory_items ADD COLUMN tax_reduction             TEXT;     -- giảm thuế theo quy định

-- Chiết khấu bán hàng theo bậc số lượng.
CREATE TABLE IF NOT EXISTS item_discount_tiers (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id),
  item_id      TEXT NOT NULL REFERENCES inventory_items(id),
  qty_from     REAL,
  qty_to       REAL,
  discount_pct REAL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_item_disc_tiers ON item_discount_tiers(company_id, item_id);

-- Đơn vị chuyển đổi (ĐVT phụ + hệ số so với ĐVT chính).
CREATE TABLE IF NOT EXISTS item_uom_conversions (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  item_id     TEXT NOT NULL REFERENCES inventory_items(id),
  unit        TEXT,
  ratio       REAL,             -- 1 ĐVT phụ = ratio × ĐVT chính
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_item_uom_conv ON item_uom_conversions(company_id, item_id);

-- Combo — mặt hàng chi tiết trong combo.
CREATE TABLE IF NOT EXISTS combo_details (
  id                TEXT PRIMARY KEY,
  company_id        TEXT NOT NULL REFERENCES companies(id),
  combo_item_id     TEXT NOT NULL REFERENCES inventory_items(id),
  component_item_id TEXT NOT NULL REFERENCES inventory_items(id),
  qty               REAL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_combo_details ON combo_details(company_id, combo_item_id);

-- Nhóm VTHH nhiều-nhiều (MISA cho gắn nhiều nhóm; group_id đơn vẫn giữ = nhóm chính).
CREATE TABLE IF NOT EXISTS item_group_links (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  item_id     TEXT NOT NULL REFERENCES inventory_items(id),
  group_id    TEXT NOT NULL REFERENCES item_groups(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_item_group_links ON item_group_links(company_id, item_id);
-- =====================================================================
-- Hết 0024_items_full.sql — 16 ADD COLUMN nullable + 4 bảng con.
-- =====================================================================
