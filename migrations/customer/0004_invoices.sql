-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0004_invoices.sql
-- HÓA ĐƠN BÁN/MUA + THUẾ GTGT (Pha 3, module nghiệp vụ trên GL).
--
-- Thiết kế:
--   * invoices = header hợp nhất 2 chiều (direction='sales'|'purchase') — 1 bảng,
--     1 route, 1 engine báo cáo thuế. Bán → voucher SI, Mua → voucher PI.
--   * Khi POST: sinh accounting_voucher (SI/PI) + lines rồi gọi postVoucher()
--     → TÁI DÙNG toàn bộ engine bút toán kép (cân Nợ=Có, cấp số, kỳ/khóa sổ,
--     chống double-post). invoices.voucher_id trỏ chứng từ đã ghi sổ.
--   * Hủy = cancelVoucher() (bút toán đảo) + set invoice cancelled.
--   * Tiền = INTEGER (đồng VND). tax_rate = INTEGER %; NULL = không chịu thuế (KCT).
--   * Cột snapshot party_tax_code/party_name + invoice_symbol/number/date phục vụ
--     BẢNG KÊ hóa đơn (tờ khai 01/GTGT) — giữ nguyên kể cả khi master data đổi.
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS invoice_lines;
DROP TABLE IF EXISTS invoices;

-- ---------------------------------------------------------------------
-- invoices — header hóa đơn bán ra / mua vào. voucher_no cấp lúc POST (= voucher).
-- control_account_id = 131 (bán) / 331 (mua); tax_account_id = 3331 (bán) / 133 (mua).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoices (
  id                 TEXT PRIMARY KEY,
  company_id         TEXT NOT NULL,
  direction          TEXT NOT NULL CHECK(direction IN ('sales','purchase')),
  invoice_no         TEXT,                               -- NULL khi draft; cấp {SI|PI}-{YYYY}-{NNNN} lúc POST (= voucher_no)
  posting_date       TEXT NOT NULL,                      -- ngày hạch toán (ghi sổ)

  -- Đối tượng (KH khi bán / NCC khi mua) + snapshot cho bảng kê thuế.
  party_type         TEXT NOT NULL CHECK(party_type IN ('customer','supplier')),
  party_id           TEXT NOT NULL,                      -- parties.id
  party_tax_code     TEXT,                               -- MST đối tác (snapshot)
  party_name         TEXT,                               -- tên đối tác (snapshot)

  -- Thông tin hóa đơn GTGT thật (bảng kê 01/GTGT).
  invoice_symbol     TEXT,                               -- ký hiệu hóa đơn (vd 1C22TAA)
  invoice_number     TEXT,                               -- số hóa đơn (vd 00001234)
  invoice_date       TEXT,                               -- ngày trên hóa đơn (có thể khác posting_date)

  -- Tài khoản điều khiển (resolve theo số hiệu lúc tạo, cho phép override).
  control_account_id TEXT NOT NULL REFERENCES accounts(id),   -- 131 (bán) / 331 (mua)
  tax_account_id     TEXT REFERENCES accounts(id),            -- 3331 (bán) / 133 (mua); NULL khi hóa đơn 0 thuế

  -- Tiền (đồng VND, INTEGER). total = net + tax.
  net_amount         INTEGER NOT NULL DEFAULT 0,          -- cộng tiền hàng trước thuế
  tax_amount         INTEGER NOT NULL DEFAULT 0,          -- cộng thuế GTGT
  total_amount       INTEGER NOT NULL DEFAULT 0,          -- tổng thanh toán

  status             TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','posted','cancelled')),
  voucher_id         TEXT REFERENCES accounting_vouchers(id),  -- chứng từ SI/PI sinh ra lúc POST
  description        TEXT,

  created_by         TEXT,                                -- users.id (PLATFORM_DB, không FK)
  posted_by          TEXT,
  posted_at          TEXT,
  cancelled_by       TEXT,
  cancelled_at       TEXT,
  cancel_reason      TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at         TEXT,
  UNIQUE(company_id, direction, invoice_no),             -- draft invoice_no=NULL => NULL phân biệt
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_invoices_company_dir    ON invoices(company_id, direction, status, posting_date);
CREATE INDEX IF NOT EXISTS idx_invoices_company_party  ON invoices(company_id, party_type, party_id);
CREATE INDEX IF NOT EXISTS idx_invoices_company_date   ON invoices(company_id, posting_date);
CREATE INDEX IF NOT EXISTS idx_invoices_voucher        ON invoices(voucher_id);

-- ---------------------------------------------------------------------
-- invoice_lines — dòng hàng hóa/dịch vụ (con của invoice, CASCADE).
-- account_id = TK doanh thu (bán: 511/515/711) / TK chi phí-tài sản (mua: 156/152/641/642/211...).
-- amount = tiền hàng trước thuế (nguồn chân lý). tax_amount = round(amount*rate/100) tính server-side.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoice_lines (
  id           TEXT PRIMARY KEY,
  invoice_id   TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  line_no      INTEGER NOT NULL,
  description  TEXT,                                     -- tên hàng hóa/dịch vụ
  quantity     REAL,                                     -- số lượng (hiển thị; không áp cho tiền)
  unit_price   INTEGER,                                  -- đơn giá (đồng, hiển thị)
  account_id   TEXT NOT NULL REFERENCES accounts(id),    -- TK doanh thu (bán) / chi phí-tài sản (mua)
  amount       INTEGER NOT NULL DEFAULT 0,               -- tiền hàng trước thuế (đồng)
  tax_rate     INTEGER,                                  -- % thuế GTGT (0,5,8,10); NULL = không chịu thuế
  tax_amount   INTEGER NOT NULL DEFAULT 0                -- thuế dòng = round(amount*rate/100)
);
CREATE INDEX IF NOT EXISTS idx_invoice_lines_invoice ON invoice_lines(invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_lines_account ON invoice_lines(account_id);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0004_invoices.sql (CUSTOMER_DB) — 2 bảng: invoices + invoice_lines
-- =====================================================================
