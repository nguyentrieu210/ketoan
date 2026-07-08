-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0010_invoice_payments.sql
-- ĐỐI TRỪ HÓA ĐƠN ↔ THU/CHI TIỀN — thanh toán từng phần cho hóa đơn đã ghi sổ.
--
--   Bán (sales) : Thu tiền  → Nợ <111/112> / Có 131 (party) = số thu.
--   Mua (purchase): Trả tiền → Nợ 331 (party) / Có <111/112> = số trả.
--   invoices.paid_amount cộng dồn; còn lại = total_amount − paid_amount.
--   Ghi sổ qua postVoucher(). Không sửa/DROP bảng invoices (chỉ ADD COLUMN).
--
-- LƯU Ý: ALTER ADD COLUMN KHÔNG idempotent — chạy 0010 remote ĐÚNG 1 LẦN
-- (trong chuỗi full migrate thì 0004 tạo lại invoices mỗi lần nên vẫn an toàn).
-- =====================================================================
PRAGMA foreign_keys = OFF;

-- Cột lũy kế đã thanh toán (mặc định 0 cho hóa đơn cũ).
ALTER TABLE invoices ADD COLUMN paid_amount INTEGER NOT NULL DEFAULT 0;

DROP TABLE IF EXISTS invoice_payments;

-- ---------------------------------------------------------------------
-- invoice_payments — nhật ký thu/chi tiền theo hóa đơn.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoice_payments (
  id              TEXT PRIMARY KEY,
  company_id      TEXT NOT NULL,
  invoice_id      TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  payment_date    TEXT NOT NULL,
  amount          INTEGER NOT NULL,                    -- số thu/chi (đồng)
  cash_account_id TEXT NOT NULL REFERENCES accounts(id),  -- 111/112
  voucher_id      TEXT REFERENCES accounting_vouchers(id),
  description     TEXT,
  created_by      TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_invpay_invoice ON invoice_payments(invoice_id, created_at);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0010_invoice_payments.sql (CUSTOMER_DB) — +cột paid_amount, +bảng invoice_payments
-- =====================================================================
