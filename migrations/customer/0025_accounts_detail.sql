-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0025_accounts_detail.sql
-- Modal "Thêm Tài khoản" 1:1 MISA (doc 47 khối 3) — Tính chất (Dư Nợ/Dư Có/Lưỡng
-- tính), Diễn giải, Tên đa ngôn ngữ (Anh/Trung/Hàn), hạch toán ngoại tệ, và
-- "Theo dõi chi tiết theo" (11 chiều). CHỈ ADD COLUMN nullable → NON-DESTRUCTIVE.
-- =====================================================================

ALTER TABLE accounts ADD COLUMN description          TEXT;              -- diễn giải
ALTER TABLE accounts ADD COLUMN english_name         TEXT;              -- tên tiếng Anh
ALTER TABLE accounts ADD COLUMN chinese_name         TEXT;              -- tên tiếng Trung
ALTER TABLE accounts ADD COLUMN korean_name          TEXT;              -- tên tiếng Hàn
ALTER TABLE accounts ADD COLUMN nature               TEXT;              -- debit/credit/dual (Dư Nợ/Dư Có/Lưỡng tính)
ALTER TABLE accounts ADD COLUMN is_foreign_currency  INTEGER DEFAULT 0; -- có hạch toán ngoại tệ

-- "Theo dõi chi tiết theo" — 11 chiều (dimension).
ALTER TABLE accounts ADD COLUMN track_party           INTEGER DEFAULT 0; -- Đối tượng
ALTER TABLE accounts ADD COLUMN track_cost_center     INTEGER DEFAULT 0; -- Đối tượng THCP
ALTER TABLE accounts ADD COLUMN track_sales_order     INTEGER DEFAULT 0; -- Đơn đặt hàng
ALTER TABLE accounts ADD COLUMN track_purchase_contract INTEGER DEFAULT 0; -- Hợp đồng mua
ALTER TABLE accounts ADD COLUMN track_dept            INTEGER DEFAULT 0; -- Đơn vị
ALTER TABLE accounts ADD COLUMN track_cashflow        INTEGER DEFAULT 0; -- Mục thu/chi
ALTER TABLE accounts ADD COLUMN track_bank_account    INTEGER DEFAULT 0; -- Tài khoản ngân hàng
ALTER TABLE accounts ADD COLUMN track_project         INTEGER DEFAULT 0; -- Công trình
ALTER TABLE accounts ADD COLUMN track_sales_contract  INTEGER DEFAULT 0; -- Hợp đồng bán
ALTER TABLE accounts ADD COLUMN track_expense_item    INTEGER DEFAULT 0; -- Khoản mục CP
ALTER TABLE accounts ADD COLUMN track_stat_code       INTEGER DEFAULT 0; -- Mã thống kê
-- =====================================================================
-- Hết 0025_accounts_detail.sql — 17 ADD COLUMN nullable.
-- =====================================================================
