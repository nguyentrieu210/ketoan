-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0026_account_track_modes.sql
-- Chiều sâu form Tài khoản 1:1 MISA — mỗi chiều "Theo dõi chi tiết theo" có
-- MỨC KIỂM TRA riêng (Chỉ cảnh báo / Bắt buộc). Lưu JSON {dim: 'warn'|'required'}
-- ở 1 cột (track_* boolean giữ nguyên = on/off). Tính chất "Không có số dư" = giá
-- trị nature mới ở tầng app (không cần đổi schema). CHỈ ADD COLUMN → NON-DESTRUCTIVE.
-- =====================================================================

ALTER TABLE accounts ADD COLUMN track_config TEXT;  -- JSON {party:'warn'|'required', ...} — mức kiểm tra từng chiều
-- =====================================================================
-- Hết 0026_account_track_modes.sql — 1 ADD COLUMN nullable.
-- =====================================================================
