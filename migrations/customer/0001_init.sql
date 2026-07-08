-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0001_init.sql
-- ACCOUNTING CORE (chuẩn TT99/2025) — ledger + kỳ + duyệt + khóa sổ.
-- Nguồn thiết kế: docs/design/43 (canonical) + 45 (SQL đầy đủ) + 42 (BRD).
--
-- ADAPT sang AppWeb SINGLE-TENANT (1 instance = 1 khách):
--   * ĐÃ BỎ HẾT cột tenant_id (không đa tenant). GIỮ company_id (đa pháp nhân).
--   * KHÔNG FK xuyên DB: các cột trỏ user (created_by, posted_by, closed_by,
--     approver_user_id, executed_by...) là TEXT trỏ mềm sang PLATFORM_DB.users,
--     KHÔNG đặt FK vật lý (D1 cấm FK xuyên database).
--   * Tiền = INTEGER (đồng VND). id = TEXT (uuid). thời gian = TEXT ISO-8601 UTC.
--   * Mọi UNIQUE gồm company_id nơi cần (account_code, voucher_no, sequence...).
-- =====================================================================
PRAGMA foreign_keys = OFF;   -- an toàn khi migration không chạy trong 1 transaction

-- --- DROP (con -> cha) để migration re-runnable trên môi trường greenfield ---
DROP TABLE IF EXISTS books_closing_log;
DROP TABLE IF EXISTS books_closing;
DROP TABLE IF EXISTS voucher_approvals;
DROP TABLE IF EXISTS approval_rules;
DROP TABLE IF EXISTS accounting_sequences;
DROP TABLE IF EXISTS general_ledger_entries;
DROP TABLE IF EXISTS accounting_voucher_lines;
DROP TABLE IF EXISTS accounting_vouchers;
DROP TABLE IF EXISTS accounting_periods;
DROP TABLE IF EXISTS fiscal_years;
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS companies;

-- ---------------------------------------------------------------------
-- companies — pháp nhân trong instance (đa pháp nhân, Q1). UNIQUE(code).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS companies (
  id                TEXT PRIMARY KEY,
  code              TEXT NOT NULL,                       -- mã công ty
  name              TEXT NOT NULL,
  tax_code          TEXT,                                -- mã số thuế
  accounting_regime TEXT NOT NULL DEFAULT 'TT99'
                     CHECK(accounting_regime IN ('TT99','TT200','TT133')),
  base_currency     TEXT NOT NULL DEFAULT 'VND',
  status            TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at        TEXT,                                -- soft-delete
  UNIQUE(code)
);

-- ---------------------------------------------------------------------
-- accounts — hệ thống tài khoản (COA TT99) theo từng company.
-- account_number = số hiệu TT99 (tiền tố 1-9); is_group=1 cấm hạch toán.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounts (
  id                TEXT PRIMARY KEY,
  company_id        TEXT NOT NULL,                       -- pháp nhân sở hữu COA
  account_code      TEXT NOT NULL,                       -- mã nội bộ
  account_number    TEXT,                                -- số hiệu TT99
  account_name      TEXT NOT NULL,
  account_type      TEXT CHECK(account_type IN
                     ('asset','liability','equity','income','expense')),
  root_type         TEXT CHECK(root_type IN
                     ('Asset','Liability','Equity','Income','Expense')),
  parent_account_id TEXT REFERENCES accounts(id),        -- cây COA (tự tham chiếu)
  is_group          INTEGER NOT NULL DEFAULT 0 CHECK(is_group IN (0,1)),  -- 1 = TK tổng hợp
  currency          TEXT NOT NULL DEFAULT 'VND',
  status            TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  deleted_at        TEXT,                                -- soft-delete
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, account_code),                      -- UNIQUE theo company (Q1)
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_accounts_company ON accounts(company_id);
CREATE INDEX IF NOT EXISTS idx_accounts_number  ON accounts(company_id, account_number);
CREATE INDEX IF NOT EXISTS idx_accounts_parent  ON accounts(parent_account_id);

-- ---------------------------------------------------------------------
-- fiscal_years — niên độ kế toán theo company (bảng cứng, thay doctype).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fiscal_years (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL,
  code        TEXT NOT NULL,                             -- vd 'FY2026'
  start_date  TEXT NOT NULL,                             -- ISO YYYY-MM-DD
  end_date    TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  closed_at   TEXT,
  closed_by   TEXT,                                      -- users.id (PLATFORM_DB, không FK)
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_fiscal_years_company ON fiscal_years(company_id);

-- ---------------------------------------------------------------------
-- accounting_periods — kỳ tháng/quý theo company + niên độ (Q2).
-- Kỳ 'closed' chặn POST/sửa/hủy chứng từ rơi vào kỳ.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounting_periods (
  id             TEXT PRIMARY KEY,
  company_id     TEXT NOT NULL,
  fiscal_year_id TEXT NOT NULL,
  period_type    TEXT NOT NULL CHECK(period_type IN ('month','quarter')),
  period_no      INTEGER NOT NULL,                       -- 1..12 (month) hoặc 1..4 (quarter)
  start_date     TEXT NOT NULL,
  end_date       TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  closed_at      TEXT,
  closed_by      TEXT,                                   -- users.id (PLATFORM_DB, không FK)
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, fiscal_year_id, period_type, period_no),
  FOREIGN KEY (company_id)     REFERENCES companies(id),
  FOREIGN KEY (fiscal_year_id) REFERENCES fiscal_years(id)
);
CREATE INDEX IF NOT EXISTS idx_periods_company_fy ON accounting_periods(company_id, fiscal_year_id);

-- ---------------------------------------------------------------------
-- accounting_vouchers — header chứng từ. Tiền INTEGER. voucher_no NULL khi
-- draft (cấp lúc POST). status: draft->pending_approval->approved->posted->cancelled.
-- reversed_voucher_id = chứng từ gốc mà phiếu này đảo; is_reversal=1 nếu là phiếu đảo.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounting_vouchers (
  id                  TEXT PRIMARY KEY,
  company_id          TEXT NOT NULL,
  voucher_type        TEXT NOT NULL CHECK(voucher_type IN
                       ('JV','RV','PV','SI','PI','PA','REV')),  -- PA=kết chuyển, REV=đảo
  voucher_no          TEXT,                              -- NULL khi draft, cấp {TYPE}-{YYYY}-{NNNN} lúc POST
  posting_date        TEXT NOT NULL,
  fiscal_year_id      TEXT,                              -- set = fy.id lúc POST
  period_id           TEXT,                              -- set = accounting_periods.id lúc POST
  status              TEXT NOT NULL DEFAULT 'draft' CHECK(status IN
                       ('draft','pending_approval','approved','posted','cancelled')),
  party_type          TEXT,
  party_id            TEXT,
  total_debit         INTEGER NOT NULL DEFAULT 0,        -- đồng VND
  total_credit        INTEGER NOT NULL DEFAULT 0,        -- đồng VND
  amount_in_words     TEXT,                              -- sinh lúc POST
  is_reversal         INTEGER NOT NULL DEFAULT 0 CHECK(is_reversal IN (0,1)),  -- 1 = phiếu đảo
  is_opening          INTEGER NOT NULL DEFAULT 0 CHECK(is_opening IN (0,1)),   -- 1 = bút toán số dư đầu kỳ
  reversed_voucher_id TEXT REFERENCES accounting_vouchers(id),  -- phiếu gốc bị đảo (tự tham chiếu)
  cancel_reason       TEXT,                              -- bắt buộc khi cancel
  remarks             TEXT,
  created_by          TEXT,                              -- users.id (PLATFORM_DB, không FK)
  posted_by           TEXT,
  posted_at           TEXT,
  cancelled_by        TEXT,
  cancelled_at        TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, voucher_type, voucher_no),          -- draft voucher_no=NULL => NULL phân biệt
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (period_id)  REFERENCES accounting_periods(id)
);
CREATE INDEX IF NOT EXISTS idx_vouchers_company_no     ON accounting_vouchers(company_id, voucher_no);
CREATE INDEX IF NOT EXISTS idx_vouchers_company_status ON accounting_vouchers(company_id, status, posting_date);
CREATE INDEX IF NOT EXISTS idx_vouchers_company_period ON accounting_vouchers(company_id, period_id);
CREATE INDEX IF NOT EXISTS idx_vouchers_company_party  ON accounting_vouchers(company_id, party_type, party_id);

-- ---------------------------------------------------------------------
-- accounting_voucher_lines — dòng hạch toán Nợ/Có (con của voucher, CASCADE).
-- Kế thừa company qua voucher. Tiền INTEGER. cost_center_id nullable (chưa dùng MVP).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounting_voucher_lines (
  id             TEXT PRIMARY KEY,
  voucher_id     TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
  account_id     TEXT NOT NULL REFERENCES accounts(id),
  debit          INTEGER NOT NULL DEFAULT 0,             -- đồng VND
  credit         INTEGER NOT NULL DEFAULT 0,             -- đồng VND
  party_type     TEXT,
  party_id       TEXT,                                   -- đối tượng công nợ 131/331 (nullable)
  cost_center_id TEXT,                                   -- dimension (nullable, chưa dùng MVP)
  description    TEXT,
  line_no        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lines_voucher ON accounting_voucher_lines(voucher_id);
CREATE INDEX IF NOT EXISTS idx_lines_account ON accounting_voucher_lines(account_id);

-- ---------------------------------------------------------------------
-- general_ledger_entries — sổ cái, chỉ sinh khi POST. Tiền INTEGER.
-- period_id NOT NULL (suy từ company + posting_date). Cancel = sinh dòng đảo
-- (is_reversal=1), KHÔNG hard-delete (Nợ 3).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS general_ledger_entries (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL,
  voucher_id   TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
  voucher_type TEXT NOT NULL,
  voucher_no   TEXT NOT NULL,
  posting_date TEXT NOT NULL,
  period_id    TEXT NOT NULL,                            -- kỳ suy từ (company, posting_date)
  account_id   TEXT NOT NULL REFERENCES accounts(id),
  party_type   TEXT,
  party_id     TEXT,
  debit        INTEGER NOT NULL DEFAULT 0,               -- đồng VND
  credit       INTEGER NOT NULL DEFAULT 0,               -- đồng VND
  is_reversal  INTEGER NOT NULL DEFAULT 0 CHECK(is_reversal IN (0,1)),  -- 1 = bút toán đảo
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (period_id)  REFERENCES accounting_periods(id)
);
CREATE INDEX IF NOT EXISTS idx_gl_company_account ON general_ledger_entries(company_id, account_id, posting_date);
CREATE INDEX IF NOT EXISTS idx_gl_company_period  ON general_ledger_entries(company_id, period_id);
CREATE INDEX IF NOT EXISTS idx_gl_company_party   ON general_ledger_entries(company_id, party_type, party_id);
CREATE INDEX IF NOT EXISTS idx_gl_voucher         ON general_ledger_entries(voucher_id);

-- ---------------------------------------------------------------------
-- accounting_sequences — cấp số chứng từ ATOMIC, reset theo NĂM (Q3).
-- Key (company_id, voucher_type, year). last_no = số cuối đã cấp.
-- POST: UPDATE ... SET last_no = last_no + 1 ... RETURNING last_no.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounting_sequences (
  company_id   TEXT NOT NULL,
  voucher_type TEXT NOT NULL,
  year         TEXT NOT NULL,                            -- 'YYYY' — reset theo năm
  last_no      INTEGER NOT NULL DEFAULT 0,               -- số cuối cùng đã cấp trong (company,type,year)
  PRIMARY KEY (company_id, voucher_type, year),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);

-- ---------------------------------------------------------------------
-- approval_rules — bậc thang duyệt chi theo hạn mức (Q4).
-- required_role = role_code (PLATFORM_DB.roles.code) phải duyệt cấp này.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS approval_rules (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL,
  voucher_type  TEXT NOT NULL,                           -- loại chứng từ áp dụng
  level         INTEGER NOT NULL,                        -- cấp duyệt (1,2,3...)
  min_amount    INTEGER NOT NULL DEFAULT 0,              -- ngưỡng dưới (đồng VND)
  max_amount    INTEGER,                                 -- ngưỡng trên (NULL = không giới hạn)
  required_role TEXT NOT NULL,                           -- role_code phải duyệt cấp này
  sort_order    INTEGER NOT NULL DEFAULT 0,              -- thứ tự áp dụng chuỗi cấp
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_approval_rules_company ON approval_rules(company_id, voucher_type, sort_order);

-- ---------------------------------------------------------------------
-- voucher_approvals — vết duyệt từng cấp, APPEND-ONLY (Q4).
-- approver_user_id trỏ PLATFORM_DB.users (không FK).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS voucher_approvals (
  id               TEXT PRIMARY KEY,
  company_id       TEXT NOT NULL,
  voucher_id       TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
  level            INTEGER NOT NULL,
  approver_role    TEXT NOT NULL,                        -- required_role của cấp
  approver_user_id TEXT NOT NULL,                        -- users.id (PLATFORM_DB, không FK)
  action           TEXT NOT NULL CHECK(action IN ('approve','reject')),
  acted_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  note             TEXT,                                 -- bắt buộc khi reject
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_voucher_approvals_voucher ON voucher_approvals(voucher_id, level);

-- ---------------------------------------------------------------------
-- books_closing — khóa sổ rolling-date, 1 hàng / company.
-- closed_until_date = ngày khóa hiện hành; chứng từ có posting_date <= ngày này bị chặn.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS books_closing (
  company_id             TEXT PRIMARY KEY,               -- 1 hàng / company
  closed_until_date      TEXT,                            -- ngày khóa sổ rolling-date hiện hành
  auto_close_enabled     INTEGER NOT NULL DEFAULT 0 CHECK(auto_close_enabled IN (0,1)),
  auto_close_offset_days INTEGER NOT NULL DEFAULT 0,
  updated_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);

-- ---------------------------------------------------------------------
-- books_closing_log — audit khóa/mở sổ + đóng/mở kỳ, APPEND-ONLY.
-- executed_by trỏ PLATFORM_DB.users (không FK).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS books_closing_log (
  id                TEXT PRIMARY KEY,
  company_id        TEXT NOT NULL,
  action            TEXT NOT NULL CHECK(action IN
                     ('close','unlock','auto_close','close_period','open_period')),
  closing_date      TEXT NOT NULL,                       -- ngày khóa / end_date kỳ với close_period
  period_id         TEXT,                                -- kỳ bị đóng/mở (close_period/open_period)
  prev_closing_date TEXT,                                -- before/after cho audit
  reason            TEXT,                                -- bắt buộc khi unlock/open_period
  executed_by       TEXT NOT NULL,                       -- users.id (PLATFORM_DB, không FK)
  executed_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_closing_log_company ON books_closing_log(company_id, executed_at);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0001_init.sql (CUSTOMER_DB) — 12 bảng Accounting Core
-- =====================================================================
