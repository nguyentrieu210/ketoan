-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0008_advances.sql
-- TẠM ỨNG NHÂN VIÊN (TK 141) — subledger theo nhân viên.
--
-- Mô hình:
--   * Chi tạm ứng (create) : Nợ 141 / Có <nguồn 111/112> = số tạm ứng (party=employee).
--   * Quyết toán chi phí    : Nợ <6xx/152/...> / Có 141 = số đã dùng.
--   * Hoàn ứng thừa         : Nợ <111/112> / Có 141 = số trả lại.
--   Cả 2 kiểu quyết toán đều GIẢM dư 141 của phiếu. Hết dư → status 'settled'.
--   * Ghi sổ qua postVoucher(). Tiền INTEGER (đồng).
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS advance_settlements;
DROP TABLE IF EXISTS employee_advances;

-- ---------------------------------------------------------------------
-- employee_advances — phiếu tạm ứng.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS employee_advances (
  id                 TEXT PRIMARY KEY,
  company_id         TEXT NOT NULL,
  code               TEXT,
  employee_id        TEXT NOT NULL,                          -- parties.id (party_type='employee')
  employee_name      TEXT,                                   -- snapshot
  advance_date       TEXT NOT NULL,
  amount             INTEGER NOT NULL,                       -- số tạm ứng (đồng)
  reason             TEXT,

  advance_account_id TEXT NOT NULL REFERENCES accounts(id),  -- 141
  cash_account_id    TEXT NOT NULL REFERENCES accounts(id),  -- 111/112 (nguồn chi tạm ứng)
  advance_voucher_id TEXT REFERENCES accounting_vouchers(id),-- chứng từ Nợ 141/Có nguồn

  settled_amount     INTEGER NOT NULL DEFAULT 0,             -- lũy kế đã quyết toán/hoàn
  status             TEXT NOT NULL DEFAULT 'outstanding' CHECK(status IN ('outstanding','settled','cancelled')),
  created_by         TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at         TEXT,
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_adv_company ON employee_advances(company_id, status);
CREATE INDEX IF NOT EXISTS idx_adv_employee ON employee_advances(company_id, employee_id);

-- ---------------------------------------------------------------------
-- advance_settlements — nhật ký quyết toán / hoàn ứng.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS advance_settlements (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL,
  advance_id    TEXT NOT NULL REFERENCES employee_advances(id) ON DELETE CASCADE,
  settle_date   TEXT NOT NULL,
  settle_type   TEXT NOT NULL CHECK(settle_type IN ('expense','return')),  -- quyết toán chi phí / hoàn ứng thừa
  amount        INTEGER NOT NULL,
  account_id    TEXT NOT NULL REFERENCES accounts(id),        -- TK Nợ đối ứng (chi phí khi 'expense' / tiền khi 'return')
  voucher_id    TEXT REFERENCES accounting_vouchers(id),
  description   TEXT,
  created_by    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_advset_advance ON advance_settlements(advance_id, created_at);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0008_advances.sql (CUSTOMER_DB) — 2 bảng: employee_advances + advance_settlements
-- =====================================================================
