-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0012_budgets.sql
-- NGÂN SÁCH — dự toán theo tài khoản/năm; đối chiếu với thực tế (GL).
--   Không sinh bút toán. Báo cáo: ngân sách vs thực tế phát sinh trong năm vs chênh lệch.
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS budgets;

CREATE TABLE IF NOT EXISTS budgets (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL,
  year        INTEGER NOT NULL,
  account_id  TEXT NOT NULL REFERENCES accounts(id),
  amount      INTEGER NOT NULL DEFAULT 0,           -- ngân sách năm (đồng)
  note        TEXT,
  created_by  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, year, account_id),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_budgets_company ON budgets(company_id, year);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0012_budgets.sql (CUSTOMER_DB) — 1 bảng: budgets
-- =====================================================================
