-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0029_config_accounts.sql
-- Cấu hình định khoản (doc 48 §4C.1) — biến logic HARDCODE thành CẤU HÌNH ĐƯỢC:
--   · default_accounts   = Tài khoản ngầm định (loại chứng từ → TK Nợ/Có gợi ý)
--   · transfer_rules     = Tài khoản kết chuyển (5/7→911, 6/8→911, 911→4212)
-- Cả 2 theo khuôn createLookupRoutes (id/company_id/code/name/status/note/deleted_at
-- + cột extra). NON-DESTRUCTIVE (bảng mới). ENGINE allocation.ts đọc transfer_rules
-- nếu có cấu hình hợp lệ, KHÔNG có thì FALLBACK về hardcode cũ → an toàn 100%.
-- =====================================================================

-- Tài khoản ngầm định theo loại chứng từ.
CREATE TABLE IF NOT EXISTS default_accounts (
  id                TEXT PRIMARY KEY,
  company_id        TEXT NOT NULL REFERENCES companies(id),
  code              TEXT NOT NULL,
  name              TEXT,
  voucher_type      TEXT,             -- loại chứng từ (RV/PV/BR/BP/JV/SA/PU/...)
  debit_account_id  TEXT,             -- TK Nợ ngầm định (FK accounts)
  credit_account_id TEXT,             -- TK Có ngầm định (FK accounts)
  status            TEXT NOT NULL DEFAULT 'active',
  note              TEXT,
  deleted_at        TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_default_accounts ON default_accounts(company_id, voucher_type);

-- Quy tắc kết chuyển cuối kỳ.
CREATE TABLE IF NOT EXISTS transfer_rules (
  id                TEXT PRIMARY KEY,
  company_id        TEXT NOT NULL REFERENCES companies(id),
  code              TEXT NOT NULL,
  name              TEXT,
  seq               INTEGER,          -- thứ tự thực hiện kết chuyển
  rule_type         TEXT,             -- income | expense | result
  source_prefixes   TEXT,             -- tiền tố TK nguồn, phẩy: "5,7" / "6,8" / "911"
  target_account_id TEXT,             -- TK đích (911 cho income/expense; 4212 cho result)
  status            TEXT NOT NULL DEFAULT 'active',
  note              TEXT,
  deleted_at        TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_transfer_rules ON transfer_rules(company_id, seq);
-- =====================================================================
-- Hết 0029_config_accounts.sql — 2 bảng danh mục cấu hình + 2 index.
-- =====================================================================
