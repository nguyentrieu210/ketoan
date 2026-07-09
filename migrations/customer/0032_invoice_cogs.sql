-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0032_invoice_cogs.sql
-- BÁN HÀNG ĐA CHỨNG TỪ (doc 50): 1 chứng từ bán = doanh thu (131/511/3331) +
-- GIÁ VỐN TỰ ĐỘNG (632/156, BQGQ) + trừ kho. Gắn hàng hóa vào dòng hóa đơn + bảng
-- liên kết chứng từ giá vốn (để ĐẢO khi hủy). NON-DESTRUCTIVE (ADD COLUMN + bảng mới).
-- =====================================================================

-- Dòng hóa đơn gắn hàng hóa + kho (để sinh giá vốn/xuất kho tự động khi ghi sổ bán).
ALTER TABLE invoice_lines ADD COLUMN item_id      TEXT;   -- FK inventory_items (NULL = dòng dịch vụ/không kho)
ALTER TABLE invoice_lines ADD COLUMN warehouse_id TEXT;   -- kho xuất (NULL = kho mặc định)

-- Liên kết hóa đơn → chứng từ giá vốn tự động (mỗi dòng hàng 1 chứng từ 632/156).
CREATE TABLE IF NOT EXISTS invoice_cogs (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id),
  invoice_id   TEXT NOT NULL REFERENCES invoices(id),
  item_id      TEXT NOT NULL REFERENCES inventory_items(id),
  warehouse_id TEXT NOT NULL,
  qty          REAL NOT NULL,
  value        INTEGER NOT NULL,        -- giá vốn (đồng) đã xuất
  voucher_id   TEXT,                    -- chứng từ Nợ 632 / Có 156
  reversed     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_invoice_cogs ON invoice_cogs(company_id, invoice_id);
-- =====================================================================
-- Hết 0032_invoice_cogs.sql — 2 ADD COLUMN + 1 bảng liên kết + 1 index.
-- =====================================================================
