-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0023_employee_bank_accounts.sql
-- Tab "Tài khoản ngân hàng" của Nhân viên 1:1 MISA — LƯỚI NHIỀU DÒNG.
-- Bảng con thay 1 TK đơn (parties.bank_account/bank_id/bank_branch GIỮ nguyên
-- cho backward-compat: dòng đầu vẫn sync lên parties). NON-DESTRUCTIVE (bảng mới).
-- =====================================================================

CREATE TABLE IF NOT EXISTS employee_bank_accounts (
  id              TEXT PRIMARY KEY,
  company_id      TEXT NOT NULL REFERENCES companies(id),
  employee_id     TEXT NOT NULL REFERENCES parties(id),
  account_number  TEXT,                 -- số tài khoản
  bank_id         TEXT,                 -- FK banks (Tên ngân hàng)
  branch          TEXT,                 -- chi nhánh
  province        TEXT,                 -- tỉnh/TP của ngân hàng
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_emp_bank_acc ON employee_bank_accounts(company_id, employee_id);
-- =====================================================================
-- Hết 0023_employee_bank_accounts.sql — 1 bảng con + 1 index.
-- =====================================================================
