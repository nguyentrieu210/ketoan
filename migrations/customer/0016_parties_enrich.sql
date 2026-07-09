-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0016_parties_enrich.sql
-- CẢI TIẾN DANH MỤC ĐỐI TƯỢNG (KH/NCC/NV) theo MISA (Phase 2).
-- CHỈ ADD COLUMN nullable vào bảng parties (0002) → NON-DESTRUCTIVE.
-- Bảng parties đang dùng bởi Hóa đơn/Công nợ/Payroll/Tạm ứng — không đổi cột cũ,
-- không đổi party_type (giữ nguyên nghiệp vụ lọc 131/331/334).
-- =====================================================================

-- Phân loại + nhóm (MISA: tổ chức/cá nhân + nhóm KH/NCC dạng cây).
ALTER TABLE parties ADD COLUMN is_organization INTEGER;         -- 1=tổ chức, 0=cá nhân
ALTER TABLE parties ADD COLUMN group_id        TEXT;            -- FK party_groups
ALTER TABLE parties ADD COLUMN salesperson_id  TEXT;            -- FK parties (employee) phụ trách

-- Công nợ (MISA: hạn mức nợ + số ngày nợ để cảnh báo/tính hạn thanh toán).
ALTER TABLE parties ADD COLUMN credit_limit    INTEGER;         -- hạn mức công nợ (VND)
ALTER TABLE parties ADD COLUMN payment_days    INTEGER;         -- số ngày được nợ mặc định
ALTER TABLE parties ADD COLUMN payment_term_id TEXT;            -- FK payment_terms
ALTER TABLE parties ADD COLUMN ar_account_id   TEXT;            -- TK phải thu ngầm định (131) — KH
ALTER TABLE parties ADD COLUMN ap_account_id   TEXT;            -- TK phải trả ngầm định (331) — NCC

-- Thông tin mở rộng (MISA tabs: liên hệ, tên khác, hóa đơn điện tử, cá nhân).
ALTER TABLE parties ADD COLUMN foreign_name    TEXT;            -- tên nước ngoài / viết tắt
ALTER TABLE parties ADD COLUMN contact_person  TEXT;            -- người liên hệ chính
ALTER TABLE parties ADD COLUMN website         TEXT;
ALTER TABLE parties ADD COLUMN invoice_email   TEXT;            -- email nhận hóa đơn điện tử
ALTER TABLE parties ADD COLUMN bank_account    TEXT;            -- số TK ngân hàng chính (text)
ALTER TABLE parties ADD COLUMN id_number       TEXT;            -- CMND/CCCD (cá nhân/nhân viên)
ALTER TABLE parties ADD COLUMN is_internal     INTEGER;         -- đối tượng nội bộ (hợp nhất/loại trừ)
-- =====================================================================
-- Hết 0016_parties_enrich.sql — 16 ADD COLUMN nullable, non-destructive.
-- =====================================================================
