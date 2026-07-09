-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0028_items_uom_ext.sql
-- Đào sâu VTHH doc 48 §4D (bắt phần doc 47 bỏ sót từ ảnh live):
--   (a) Đơn vị chuyển đổi thêm cột "Phép tính" nhân/chia (không chỉ ratio):
--       VD "1 tạ = 100 kg" (nhân) vs "1 kg = 1/100 tạ" (chia).
--   (c) 5 trường mở rộng cho inventory_items (nhãn đổi tên được + giá trị).
-- NON-DESTRUCTIVE: ADD COLUMN nullable.
-- =====================================================================

-- (a) Phép tính quy đổi: 'multiply' (mặc định, ĐVT phụ = ratio × ĐVT chính)
--     hoặc 'divide' (ĐVT phụ = ĐVT chính / ratio). NULL = multiply (backward-compat).
ALTER TABLE item_uom_conversions ADD COLUMN operation TEXT;

-- (c) 5 trường mở rộng item.
ALTER TABLE inventory_items ADD COLUMN ext_label_1 TEXT;
ALTER TABLE inventory_items ADD COLUMN ext_value_1 TEXT;
ALTER TABLE inventory_items ADD COLUMN ext_label_2 TEXT;
ALTER TABLE inventory_items ADD COLUMN ext_value_2 TEXT;
ALTER TABLE inventory_items ADD COLUMN ext_label_3 TEXT;
ALTER TABLE inventory_items ADD COLUMN ext_value_3 TEXT;
ALTER TABLE inventory_items ADD COLUMN ext_label_4 TEXT;
ALTER TABLE inventory_items ADD COLUMN ext_value_4 TEXT;
ALTER TABLE inventory_items ADD COLUMN ext_label_5 TEXT;
ALTER TABLE inventory_items ADD COLUMN ext_value_5 TEXT;
-- =====================================================================
-- Hết 0028_items_uom_ext.sql — 11 ADD COLUMN nullable.
-- =====================================================================
