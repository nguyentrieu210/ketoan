-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0022_warehouse_account.sql
-- Modal "Thêm Kho" 1:1 MISA — thêm Tài khoản kho ngầm định (thường 152/155/156).
-- CHỈ ADD COLUMN nullable → NON-DESTRUCTIVE (khớp warehouses factory simpleLookup).
-- =====================================================================

ALTER TABLE warehouses ADD COLUMN gl_account_id TEXT;  -- FK accounts (TK kho ngầm định 15x)
-- =====================================================================
-- Hết 0022_warehouse_account.sql — 1 ADD COLUMN nullable.
-- =====================================================================
