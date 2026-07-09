-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0015_danhmuc_enrich.sql
-- CẢI TIẾN DANH MỤC theo MISA (Phase 1 — quick wins). CHỈ ADD COLUMN nullable
-- vào các bảng danh mục factory (0013) → NON-DESTRUCTIVE, không đụng data cũ.
--   * parent_id: cây phân cấp cha-con (MISA: nhóm KH/VT/kho/khoản mục... đều là cây)
--   * payment_terms: số ngày nợ + chiết khấu thanh toán sớm → tự tính hạn công nợ
--   * bank_accounts: cờ mặc định (auto-fill chứng từ) + tỉnh/thành
--   * banks: tên viết tắt; currencies: đọc-số + số thập phân; cashflow: định kỳ
-- SQLite: mỗi ADD COLUMN là 1 statement độc lập; nullable nên an toàn với data cũ.
-- =====================================================================

-- Cây phân cấp cha-con (self-ref, nullable). Không FK cứng để ALTER an toàn.
ALTER TABLE party_groups   ADD COLUMN parent_id TEXT;
ALTER TABLE item_groups    ADD COLUMN parent_id TEXT;
ALTER TABLE warehouses     ADD COLUMN parent_id TEXT;
ALTER TABLE expense_items  ADD COLUMN parent_id TEXT;
ALTER TABLE cost_centers   ADD COLUMN parent_id TEXT;

-- (warehouses.address đã có sẵn ở 0013 — không thêm lại.)

-- Đối tượng tập hợp CP: loại đối tượng (phân xưởng/sản phẩm/công đoạn/quy trình).
ALTER TABLE cost_centers   ADD COLUMN object_type TEXT;

-- Khoản mục CP: tính chất (trực tiếp/gián tiếp) + loại CP sản xuất (621/622/627).
ALTER TABLE expense_items  ADD COLUMN cost_nature TEXT;
ALTER TABLE expense_items  ADD COLUMN production_cost_type TEXT;

-- Điều khoản thanh toán: đã có net_days (số ngày nợ) ở 0013 → thêm chiết khấu thanh
-- toán sớm (discount_rate lưu basis point = %×100 để giữ INTEGER, tránh sai số).
ALTER TABLE payment_terms  ADD COLUMN discount_days INTEGER;
ALTER TABLE payment_terms  ADD COLUMN discount_rate INTEGER;

-- Tài khoản ngân hàng: cờ mặc định + tỉnh/thành mở TK.
ALTER TABLE bank_accounts  ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bank_accounts  ADD COLUMN province TEXT;

-- Ngân hàng: tên viết tắt (VCB, TCB…).
ALTER TABLE banks          ADD COLUMN short_name TEXT;

-- Loại tiền: đọc số thành chữ (VI/EN) + số chữ số thập phân khi in.
ALTER TABLE currencies     ADD COLUMN read_as_vi TEXT;
ALTER TABLE currencies     ADD COLUMN read_as_en TEXT;
ALTER TABLE currencies     ADD COLUMN decimal_places INTEGER;

-- Mục thu/chi: khoản phát sinh định kỳ (dự báo dòng tiền).
ALTER TABLE cashflow_categories ADD COLUMN is_recurring INTEGER NOT NULL DEFAULT 0;
-- =====================================================================
-- Hết 0015_danhmuc_enrich.sql — ADD COLUMN nullable, non-destructive.
-- =====================================================================
