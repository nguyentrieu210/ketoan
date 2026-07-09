-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0018_voucher_line_dimensions.sql
-- WIRE DIMENSION QUẢN TRỊ lên dòng chứng từ (Phase 4).
-- accounting_voucher_lines ĐÃ có cost_center_id (0001, nullable, chưa dùng) →
-- thêm expense_item_id để gắn Khoản mục chi phí lên từng dòng hạch toán.
-- CHỈ ADD COLUMN nullable → NON-DESTRUCTIVE. Dimension chỉ là metadata trên
-- dòng chứng từ, KHÔNG ảnh hưởng bút toán kép / general_ledger_entries.
-- =====================================================================

ALTER TABLE accounting_voucher_lines ADD COLUMN expense_item_id TEXT;   -- FK expense_items (khoản mục CP)

-- Index phục vụ báo cáo nhóm theo dimension.
CREATE INDEX IF NOT EXISTS idx_lines_expense_item ON accounting_voucher_lines(expense_item_id);
CREATE INDEX IF NOT EXISTS idx_lines_cost_center  ON accounting_voucher_lines(cost_center_id);
-- =====================================================================
-- Hết 0018_voucher_line_dimensions.sql — 1 ADD COLUMN + 2 index, non-destructive.
-- =====================================================================
