-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0027_parties_customer_enrich.sql
-- ĐÀO SÂU DANH MỤC KHÁCH HÀNG / NHÀ CUNG CẤP theo MISA (doc 48 §6/§7).
-- KH & NCC chung bảng parties → 1 migration phủ cả hai vai. NON-DESTRUCTIVE:
-- CHỈ ADD COLUMN nullable + 1 bảng con mới. Không đổi cột/nghiệp vụ cũ.
-- (id_issue_date/id_issue_place/is_customer/is_supplier đã có ở 0020;
--  party_groups.parent_id đã có ở 0015; TK ngân hàng lưới DÙNG LẠI
--  employee_bank_accounts 0023 — key theo party_id, không cần bảng mới.)
-- =====================================================================

-- Định danh mở rộng (MISA form KH/NCC — khối field trên).
ALTER TABLE parties ADD COLUMN budget_unit_code TEXT;   -- Mã số ĐVQHNS (đơn vị quan hệ ngân sách, khối HCSN)
ALTER TABLE parties ADD COLUMN legal_rep        TEXT;   -- Đại diện theo pháp luật (tab liên hệ)
ALTER TABLE parties ADD COLUMN parent_party_id  TEXT;   -- Tổng công ty/Chi nhánh (cây KH) — FK parties

-- Người liên hệ có cấu trúc (MISA tab "Thông tin liên hệ") — thay contact_person text đơn.
ALTER TABLE parties ADD COLUMN contact_title TEXT;      -- xưng hô (Ông/Bà/...)
ALTER TABLE parties ADD COLUMN contact_email TEXT;      -- email người liên hệ
ALTER TABLE parties ADD COLUMN contact_phone TEXT;      -- SĐT người liên hệ
ALTER TABLE parties ADD COLUMN note          TEXT;      -- Ghi chú (MISA tab "Ghi chú")

-- 5 trường mở rộng (MISA tab "Thông tin bổ sung") — nhãn đổi tên được + giá trị.
ALTER TABLE parties ADD COLUMN ext_label_1 TEXT;
ALTER TABLE parties ADD COLUMN ext_value_1 TEXT;
ALTER TABLE parties ADD COLUMN ext_label_2 TEXT;
ALTER TABLE parties ADD COLUMN ext_value_2 TEXT;
ALTER TABLE parties ADD COLUMN ext_label_3 TEXT;
ALTER TABLE parties ADD COLUMN ext_value_3 TEXT;
ALTER TABLE parties ADD COLUMN ext_label_4 TEXT;
ALTER TABLE parties ADD COLUMN ext_value_4 TEXT;
ALTER TABLE parties ADD COLUMN ext_label_5 TEXT;
ALTER TABLE parties ADD COLUMN ext_value_5 TEXT;

-- Địa chỉ giao hàng nhiều dòng (MISA tab "Địa chỉ khác") — bảng con replace-all,
-- khuôn giống employee_bank_accounts (0023). Dùng cho cả KH & NCC.
CREATE TABLE IF NOT EXISTS party_shipping_addresses (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id),
  party_id     TEXT NOT NULL REFERENCES parties(id),
  recipient    TEXT,                -- người nhận
  phone        TEXT,                -- điện thoại người nhận
  address      TEXT,                -- địa chỉ giao hàng
  province     TEXT,                -- Tỉnh/TP
  district     TEXT,                -- Quận/Huyện
  ward         TEXT,                -- Xã/Phường
  is_default   INTEGER,             -- 1 = địa chỉ giao mặc định
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_party_ship_addr ON party_shipping_addresses(company_id, party_id);
-- =====================================================================
-- Hết 0027_parties_customer_enrich.sql — 20 ADD COLUMN + 1 bảng con + 1 index.
-- =====================================================================
