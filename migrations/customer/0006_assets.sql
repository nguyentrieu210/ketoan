-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0006_assets.sql
-- TÀI SẢN CỐ ĐỊNH (TK 211) + KHẤU HAO LŨY KẾ (TK 214) — khấu hao đường thẳng.
--
-- Mô hình:
--   * Ghi tăng (register): Nợ 211 (nguyên giá) / Có <nguồn 111/112/331> = nguyên giá.
--   * Khấu hao từng kỳ (depreciate): Nợ <chi phí 6274/6414/6424> / Có 214 = mức kỳ.
--     211 GIỮ NGUYÊN nguyên giá; hao mòn cộng dồn vào 214 (TK điều chỉnh giảm).
--     Kỳ cuối lấy phần dư → tổng khấu hao = đúng nguyên giá (không lệch làm tròn).
--   * Giá trị còn lại = nguyên giá − khấu hao lũy kế (= dư Nợ 211 − dư Có 214).
--   * Cả 2 bước ghi sổ qua postVoucher(). Tiền INTEGER (đồng).
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS depreciation_entries;
DROP TABLE IF EXISTS fixed_assets;

-- ---------------------------------------------------------------------
-- fixed_assets — thẻ tài sản cố định.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fixed_assets (
  id                     TEXT PRIMARY KEY,
  company_id             TEXT NOT NULL,
  code                   TEXT,                                              -- mã TSCĐ (tùy chọn)
  name                   TEXT NOT NULL,
  cost                   INTEGER NOT NULL,                                  -- nguyên giá (đồng)
  useful_life_months     INTEGER NOT NULL,                                  -- thời gian khấu hao (tháng), >= 1
  start_date             TEXT NOT NULL,                                     -- kỳ bắt đầu khấu hao (YYYY-MM-DD)

  asset_account_id       TEXT NOT NULL REFERENCES accounts(id),             -- 211 (nguyên giá)
  accumulated_account_id TEXT NOT NULL REFERENCES accounts(id),             -- 214 (hao mòn lũy kế)
  expense_account_id     TEXT NOT NULL REFERENCES accounts(id),             -- 6274/6414/6424 (chi phí khấu hao)
  source_account_id      TEXT NOT NULL REFERENCES accounts(id),             -- nguồn khi ghi tăng (111/112/331)
  recognition_voucher_id TEXT REFERENCES accounting_vouchers(id),           -- chứng từ Nợ 211/Có nguồn

  depreciated_amount     INTEGER NOT NULL DEFAULT 0,                        -- khấu hao lũy kế
  depreciated_periods    INTEGER NOT NULL DEFAULT 0,                        -- số kỳ đã khấu hao
  status                 TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','disposed')),

  description            TEXT,
  created_by             TEXT,                                              -- users.id (PLATFORM_DB, không FK)
  created_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at             TEXT,
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_assets_company ON fixed_assets(company_id, status);

-- ---------------------------------------------------------------------
-- depreciation_entries — nhật ký khấu hao từng kỳ (idempotent theo period_no).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS depreciation_entries (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL,
  asset_id     TEXT NOT NULL REFERENCES fixed_assets(id) ON DELETE CASCADE,
  period_no    INTEGER NOT NULL,                    -- kỳ thứ 1..useful_life_months
  posting_date TEXT NOT NULL,
  amount       INTEGER NOT NULL,                    -- mức khấu hao kỳ (đồng)
  voucher_id   TEXT REFERENCES accounting_vouchers(id),
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(asset_id, period_no),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_depr_asset ON depreciation_entries(asset_id, period_no);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0006_assets.sql (CUSTOMER_DB) — 2 bảng: fixed_assets + depreciation_entries
-- =====================================================================
