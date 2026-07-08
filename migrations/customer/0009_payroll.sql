-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0009_payroll.sql
-- BẢNG LƯƠNG + BẢO HIỂM (BHXH/BHYT/BHTN) + THUẾ TNCN.
--
-- Tỷ lệ (chuẩn VN): NLĐ trừ 10.5% (BHXH 8 + BHYT 1.5 + BHTN 1);
--   DN chịu 21.5% (BHXH 17.5 + BHYT 3 + BHTN 1) — tính trên lương đóng BH (base_salary).
-- Bút toán khi ghi sổ 1 kỳ (gộp toàn bảng, qua postVoucher):
--   Nợ 642 (gross)            / Có 334 (gross)                      — tiền lương phải trả
--   Nợ 642 (ins_er)           / Có 3383/3384/3385 (phần DN)         — BH doanh nghiệp chịu
--   Nợ 334 (ins_emp + pit)    / Có 3383/3384/3385 (phần NLĐ) + 3335 — trích lương + TNCN
--   ⇒ dư 334 = net (còn phải trả NLĐ); chi lương Nợ 334/Có 111 (thao tác sau).
-- TK con 3383/3384/3385/3335 KHÔNG có trong COA seed → route tự tạo khi tạo kỳ.
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS payroll_lines;
DROP TABLE IF EXISTS payroll_periods;

-- ---------------------------------------------------------------------
-- payroll_periods — kỳ lương (1 tháng).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payroll_periods (
  id                 TEXT PRIMARY KEY,
  company_id         TEXT NOT NULL,
  code               TEXT NOT NULL,                          -- vd "Lương 03/2026"
  month              INTEGER NOT NULL,
  year               INTEGER NOT NULL,
  posting_date       TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','posted','cancelled')),

  expense_account_id TEXT NOT NULL REFERENCES accounts(id),  -- 642 (chi phí lương)
  payable_account_id TEXT NOT NULL REFERENCES accounts(id),  -- 334 (phải trả NLĐ)
  bhxh_account_id    TEXT NOT NULL REFERENCES accounts(id),  -- 3383
  bhyt_account_id    TEXT NOT NULL REFERENCES accounts(id),  -- 3384
  bhtn_account_id    TEXT NOT NULL REFERENCES accounts(id),  -- 3385
  pit_account_id     TEXT NOT NULL REFERENCES accounts(id),  -- 3335 (thuế TNCN)

  total_gross        INTEGER NOT NULL DEFAULT 0,
  total_ins_emp      INTEGER NOT NULL DEFAULT 0,             -- BH trừ lương NLĐ
  total_ins_er       INTEGER NOT NULL DEFAULT 0,             -- BH DN chịu
  total_pit          INTEGER NOT NULL DEFAULT 0,
  total_net          INTEGER NOT NULL DEFAULT 0,
  voucher_id         TEXT REFERENCES accounting_vouchers(id),

  created_by         TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at         TEXT,
  UNIQUE(company_id, year, month),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_payroll_company ON payroll_periods(company_id, status);

-- ---------------------------------------------------------------------
-- payroll_lines — dòng lương từng nhân viên.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payroll_lines (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL,
  period_id     TEXT NOT NULL REFERENCES payroll_periods(id) ON DELETE CASCADE,
  employee_id   TEXT NOT NULL,                        -- parties.id (employee)
  employee_name TEXT,
  base_salary   INTEGER NOT NULL DEFAULT 0,           -- lương đóng BH
  allowance     INTEGER NOT NULL DEFAULT 0,           -- phụ cấp (không đóng BH)
  gross         INTEGER NOT NULL DEFAULT 0,           -- tổng thu nhập = base + allowance
  ins_emp       INTEGER NOT NULL DEFAULT 0,           -- BH trừ lương (10.5% base)
  ins_er        INTEGER NOT NULL DEFAULT 0,           -- BH DN chịu (21.5% base)
  pit           INTEGER NOT NULL DEFAULT 0,           -- thuế TNCN
  net           INTEGER NOT NULL DEFAULT 0,           -- thực nhận = gross − ins_emp − pit
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(period_id, employee_id),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_payline_period ON payroll_lines(period_id);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0009_payroll.sql (CUSTOMER_DB) — 2 bảng: payroll_periods + payroll_lines
-- =====================================================================
