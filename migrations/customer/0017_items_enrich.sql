-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0017_items_enrich.sql
-- CẢI TIẾN DANH MỤC VẬT TƯ HÀNG HÓA theo MISA (Phase 3).
-- CHỈ ADD COLUMN nullable vào inventory_items (0007) → NON-DESTRUCTIVE.
-- Bảng đang dùng bởi Kho + Giá thành (stock_moves) — GIỮ nguyên logic BQGQ liên hoàn,
-- inventory_account_id/cogs_account_id đã có sẵn (không hardcode). Chỉ thêm metadata.
-- =====================================================================

ALTER TABLE inventory_items ADD COLUMN group_id            TEXT;      -- FK item_groups (nhóm VTHH cây)
ALTER TABLE inventory_items ADD COLUMN item_type           TEXT;      -- goods/material/tool/finished/service/combo
ALTER TABLE inventory_items ADD COLUMN unit_id             TEXT;      -- FK units (vẫn giữ cột unit text để tương thích)
ALTER TABLE inventory_items ADD COLUMN sale_price          INTEGER;   -- đơn giá bán mặc định (VND)
ALTER TABLE inventory_items ADD COLUMN vat_rate            TEXT;      -- thuế suất GTGT mặc định: 0/5/8/10/kct
ALTER TABLE inventory_items ADD COLUMN min_stock           REAL;      -- tồn kho tối thiểu (cảnh báo)
ALTER TABLE inventory_items ADD COLUMN revenue_account_id  TEXT;      -- TK doanh thu ngầm định (511) khi bán
ALTER TABLE inventory_items ADD COLUMN track_inventory     INTEGER;   -- 1=theo dõi tồn (mặc định), 0=dịch vụ
ALTER TABLE inventory_items ADD COLUMN specification       TEXT;      -- quy cách / mô tả
ALTER TABLE inventory_items ADD COLUMN default_supplier_id TEXT;      -- NCC mặc định (FK parties)
-- =====================================================================
-- Hết 0017_items_enrich.sql — 10 ADD COLUMN nullable, non-destructive.
-- =====================================================================
