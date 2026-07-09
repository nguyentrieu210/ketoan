-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0014_lookups2.sql
-- DANH MỤC ĐỢT 2 — 4 bảng danh mục "đụng module cũ" nhưng làm NON-DESTRUCTIVE:
--   units (Đơn vị tính), expense_items (Khoản mục chi phí),
--   currencies (Loại tiền), bank_accounts (Tài khoản ngân hàng).
-- KHÔNG ALTER/DROP bảng cũ (inventory_items/production_costs/companies/accounts/banks).
-- Wiring vào module cũ (nếu có) chỉ ở tầng FE, vẫn lưu field text cũ.
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS units;
DROP TABLE IF EXISTS expense_items;
DROP TABLE IF EXISTS currencies;
DROP TABLE IF EXISTS bank_accounts;

-- Đơn vị tính (cái, kg, hộp, m2…) — danh sách phẳng; hệ số quy đổi khai trên từng hàng hóa, không ở đây.
CREATE TABLE units (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note        TEXT,
  deleted_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code)
);
CREATE INDEX idx_units_company ON units(company_id);

-- Khoản mục chi phí (dimension quản trị lên báo cáo CP theo khoản mục) — độc lập, KHÁC cost_type Giá thành + cashflow_categories.
CREATE TABLE expense_items (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note        TEXT,
  deleted_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code)
);
CREATE INDEX idx_expense_items_company ON expense_items(company_id);

-- Loại tiền / ngoại tệ — tỷ giá = số VND cho 1 đơn vị (INTEGER đồng nguyên, VND=1; tránh sai số REAL).
CREATE TABLE currencies (
  id             TEXT PRIMARY KEY,
  company_id     TEXT NOT NULL REFERENCES companies(id),
  code           TEXT NOT NULL,
  name           TEXT NOT NULL,
  symbol         TEXT,
  exchange_rate  INTEGER NOT NULL DEFAULT 1,
  status         TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note           TEXT,
  deleted_at     TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code)
);
CREATE INDEX idx_currencies_company ON currencies(company_id);

-- Tài khoản ngân hàng (STK + ngân hàng + chi nhánh + chủ TK + loại tiền + TK 112x). code = STK.
-- bank_id → banks (0013), gl_account_id → accounts (0001, TK 112x) — đều nullable, không FK cứng ở factory.
CREATE TABLE bank_accounts (
  id              TEXT PRIMARY KEY,
  company_id      TEXT NOT NULL REFERENCES companies(id),
  code            TEXT NOT NULL,
  name            TEXT NOT NULL,
  bank_id         TEXT REFERENCES banks(id),
  branch          TEXT,
  account_holder  TEXT,
  currency        TEXT NOT NULL DEFAULT 'VND',
  gl_account_id   TEXT REFERENCES accounts(id),
  status          TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note            TEXT,
  deleted_at      TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code)
);
CREATE INDEX idx_bank_accounts_company ON bank_accounts(company_id);
CREATE INDEX idx_bank_accounts_bank ON bank_accounts(company_id, bank_id);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0014_lookups2.sql (CUSTOMER_DB) — 4 bảng: units, expense_items, currencies, bank_accounts
-- =====================================================================
