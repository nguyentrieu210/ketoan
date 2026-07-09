-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0021_dependent_fields.sql
-- Form "Thêm thông tin người phụ thuộc" 1:1 MISA — mở rộng employee_dependents
-- với thông tin giấy tờ + khai sinh. CHỈ ADD COLUMN nullable → NON-DESTRUCTIVE.
-- =====================================================================

-- Thông tin người phụ thuộc (bổ sung)
ALTER TABLE employee_dependents ADD COLUMN nationality      TEXT;   -- quốc tịch
ALTER TABLE employee_dependents ADD COLUMN document_type    TEXT;   -- loại giấy tờ (CMND/CCCD/HC/GKS)
ALTER TABLE employee_dependents ADD COLUMN document_number  TEXT;   -- số giấy tờ

-- Thông tin khai sinh
ALTER TABLE employee_dependents ADD COLUMN birth_book_no    TEXT;   -- quyển số
ALTER TABLE employee_dependents ADD COLUMN birth_country    TEXT;   -- quốc gia
ALTER TABLE employee_dependents ADD COLUMN birth_province   TEXT;   -- tỉnh/thành phố
ALTER TABLE employee_dependents ADD COLUMN birth_district   TEXT;   -- quận/huyện
ALTER TABLE employee_dependents ADD COLUMN birth_ward       TEXT;   -- xã/phường
-- =====================================================================
-- Hết 0021_dependent_fields.sql — 8 ADD COLUMN nullable.
-- =====================================================================
