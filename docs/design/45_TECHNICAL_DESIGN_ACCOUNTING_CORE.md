# 45 — Thiết kế kỹ thuật Accounting Core

> Ngày: 2026-07-08. Ghép từ 3 phần thiết kế (migration SQL / REST API / service-engine), đều bám canonical [43_ACCOUNTING_CORE_DATA_MODEL.md](43_ACCOUNTING_CORE_DATA_MODEL.md). BRD gốc: [42](42_BRD_ACCOUNTING_CORE.md) · màn hình: [44](44_SCREEN_BLUEPRINT_FROM_MISA.md).
> (Bước ghép do agent merge dính giới hạn session nên được ghép cơ học + rà nhất quán thủ công — xem Mục 4.)

## Mục lục
1. Migration D1 `0008_accounting_core.sql`
2. Hợp đồng REST API (Hono `/api/accounting/*`)
3. Thiết kế Service / Engine
4. Ghi chú & điểm treo tổng hợp (từ 3 phần)


---

# Migration D1 `0008_accounting_core.sql` â€” Schema Ä‘áº§y Ä‘á»§ Accounting Core

> Nguá»“n canonical: `C:/Hello world/docs/program/43_ACCOUNTING_CORE_DATA_MODEL.md`.
> Ná»n táº£ng Ä‘ang cÃ³: `C:/Hello world/saas-core-api/migrations/0007_accounting_lite.sql` (4 báº£ng: `accounts`, `accounting_vouchers`, `accounting_voucher_lines`, `general_ledger_entries` â€” tiá»n REAL, chÆ°a cÃ³ `company_id`/`period_id`).
> File má»›i Ä‘á» xuáº¥t: `C:/Hello world/saas-core-api/migrations/0008_accounting_core.sql`.

## 1. Má»¥c tiÃªu & pháº¡m vi

Migration `0008` gá»™p toÃ n bá»™ thay Ä‘á»•i theo 4 quyáº¿t Ä‘á»‹nh chá»‘t 2026-07-07:

- **Q1 (Ä‘a phÃ¡p nhÃ¢n):** táº¡o má»›i `companies` + `user_companies`; thÃªm `company_id NOT NULL` vÃ o `accounts`, `accounting_periods`, `accounting_vouchers`, `general_ledger_entries`, `accounting_sequences`, `books_closing`, `books_closing_log`, `approval_rules`, `voucher_approvals`. Má»i `UNIQUE` gá»“m `company_id`.
- **Q2 (ká»³ káº¿ toÃ¡n):** táº¡o má»›i `accounting_periods` (báº£ng cá»©ng); thÃªm `period_id` vÃ o `accounting_vouchers` (nullable, set lÃºc POST) vÃ  `general_ledger_entries` (NOT NULL).
- **Q3 (reset sá»‘ theo nÄƒm):** táº¡o má»›i `accounting_sequences` key `(company_id, voucher_type, year)`.
- **Q4 (duyá»‡t Ä‘a cáº¥p):** táº¡o má»›i `approval_rules` + `voucher_approvals`; má»Ÿ rá»™ng enum `status` voucher thÃªm `pending_approval`, `approved`.
- **VÃ¡ 5 ná»£ ká»¹ thuáº­t** á»Ÿ táº§ng schema (chi tiáº¿t Má»¥c 5): tiá»n REALâ†’INTEGER, `is_reversal` (thay hard-delete GL), `fiscal_year_id`/`period_id` set lÃºc post, `accounting_sequences` cáº¥p sá»‘ atomic, cá»™t sá»­a draft.

## 2. RÃ ng buá»™c D1/SQLite & vÃ¬ sao dÃ¹ng DROP â†’ CREATE

SQLite/D1 chá»‰ cho `ALTER TABLE ... ADD COLUMN`; **khÃ´ng** Ä‘á»•i kiá»ƒu cá»™t (REALâ†’INTEGER), **khÃ´ng** Ä‘á»•i/thÃªm `UNIQUE`/`CHECK` cá»™t cÅ©, **khÃ´ng** thÃªm cá»™t `NOT NULL` khÃ´ng default. Ba báº£ng `accounts`/`accounting_vouchers`/`general_ledger_entries` cáº§n Ä‘Ãºng nhá»¯ng thá»© cáº¥m Ä‘Ã³ (tiá»n INTEGER, `UNIQUE` gá»“m `company_id`, `company_id NOT NULL`, `period_id NOT NULL`) â†’ báº¯t buá»™c **tÃ¡i táº¡o báº£ng**.

Pattern chuáº©n Ä‘á»ƒ giá»¯ dá»¯ liá»‡u lÃ  `RENAME â†’ CREATE báº£ng má»›i â†’ INSERTâ€¦SELECT (CAST tiá»n, backfill company) â†’ DROP`. **NhÆ°ng** sáº£n pháº©m cÃ²n má»›i (chá»‰ data test), vÃ  dá»¯ liá»‡u ledger 0007 **khÃ´ng backfill há»£p lá»‡ Ä‘Æ°á»£c**: `general_ledger_entries.period_id` lÃ  `NOT NULL` cÃ²n `accounting_periods.fiscal_year_id` cÅ©ng `NOT NULL` â€” ká»³ chá»‰ sinh ra khi cÃ³ FiscalYear (doctype) + re-post qua service. Do Ä‘Ã³ migration nÃ y chá»n **DROP + CREATE má»›i** (deterministic, re-runnable), rá»“i seed/re-post láº¡i data test.

> Náº¿u vá» sau cÃ³ data tháº­t cáº§n giá»¯: xem **biáº¿n thá»ƒ data-preserving** á»Ÿ Má»¥c 6 (rename + `CAST(ROUND(x) AS INTEGER)` + seed 1 cÃ´ng ty máº·c Ä‘á»‹nh/tenant).

Thá»© tá»± DROP theo chiá»u conâ†’cha Ä‘á»ƒ cháº¡y Ä‘Æ°á»£c ká»ƒ cáº£ khi `foreign_keys=ON`; thá»© tá»± CREATE theo chiá»u chaâ†’con.

## 3. SQL migration Ä‘áº§y Ä‘á»§

```sql
-- =====================================================================
-- Migration 0008_accounting_core.sql
-- Accounting Core: multi-company (Q1) + accounting_periods (Q2)
--                 + sequences reset theo nÄƒm (Q3) + duyá»‡t Ä‘a cáº¥p (Q4)
--                 + vÃ¡ 5 ná»£ ká»¹ thuáº­t (tiá»n INTEGER, is_reversal, ...).
-- Chiáº¿n lÆ°á»£c: DROP + CREATE (greenfield, chá»‰ data test) â€” seed/re-post láº¡i.
-- Quy Æ°á»›c: id TEXT PK; tenant_id/user_id/*_by = TEXT KHÃ”NG FK váº­t lÃ½
--          (trá» PLATFORM_DB, D1 cáº¥m FK xuyÃªn DB); tiá»n INTEGER Ä‘á»“ng VND;
--          thá»i gian TEXT ISO-8601 UTC.
-- =====================================================================
PRAGMA foreign_keys = OFF;   -- an toÃ n khi migration KHÃ”NG cháº¡y trong 1 transaction

-- ---------------------------------------------------------------------
-- 3.1  DROP (con -> cha) â€” idempotent, gá»“m cáº£ báº£ng 0007 láº«n báº£ng 0008 (náº¿u cháº¡y láº¡i)
-- ---------------------------------------------------------------------
DROP TABLE IF EXISTS books_closing_log;
DROP TABLE IF EXISTS voucher_approvals;
DROP TABLE IF EXISTS general_ledger_entries;
DROP TABLE IF EXISTS accounting_voucher_lines;
DROP TABLE IF EXISTS approval_rules;
DROP TABLE IF EXISTS accounting_sequences;
DROP TABLE IF EXISTS books_closing;
DROP TABLE IF EXISTS accounting_vouchers;
DROP TABLE IF EXISTS accounting_periods;
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS user_companies;
DROP TABLE IF EXISTS companies;

-- ---------------------------------------------------------------------
-- 3.2  companies (Má»šI, Q1) â€” phÃ¡p nhÃ¢n trong tenant
-- ---------------------------------------------------------------------
CREATE TABLE companies (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL,                       -- trá» PLATFORM_DB.tenants (khÃ´ng FK váº­t lÃ½)
  code              TEXT NOT NULL,                       -- mÃ£ cÃ´ng ty trong tenant
  name              TEXT NOT NULL,
  tax_code          TEXT,                                -- mÃ£ sá»‘ thuáº¿
  accounting_regime TEXT NOT NULL DEFAULT 'TT99'
                     CHECK(accounting_regime IN ('TT99','TT200','TT133')),
  base_currency     TEXT NOT NULL DEFAULT 'VND',
  status            TEXT NOT NULL DEFAULT 'active',       -- active|inactive
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at        TEXT,                                -- soft-delete
  UNIQUE(tenant_id, code)
);
CREATE INDEX idx_companies_tenant ON companies(tenant_id);

-- ---------------------------------------------------------------------
-- 3.3  user_companies (Má»šI, Q1) â€” gÃ¡n user <-> company
--      company_id='*' = táº¥t cáº£ cÃ´ng ty trong tenant => KHÃ”NG Ä‘áº·t FK companies
-- ---------------------------------------------------------------------
CREATE TABLE user_companies (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  user_id     TEXT NOT NULL,                            -- trá» PLATFORM_DB.users (khÃ´ng FK váº­t lÃ½)
  company_id  TEXT NOT NULL,                            -- companies.id hoáº·c '*'
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id, user_id, company_id)
);
CREATE INDEX idx_user_companies ON user_companies(tenant_id, user_id);

-- ---------------------------------------------------------------------
-- 3.4  accounts (TÃI Dá»°NG tá»« 0007) â€” +company_id, +account_number, +root_type,
--      +deleted_at; tiá»n khÃ´ng Ã¡p dá»¥ng; UNIQUE theo company (Q1)
-- ---------------------------------------------------------------------
CREATE TABLE accounts (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL,
  company_id        TEXT NOT NULL,                       -- [Má»šI Q1] phÃ¡p nhÃ¢n sá»Ÿ há»¯u COA
  account_code      TEXT NOT NULL,                       -- mÃ£ ná»™i bá»™ (base)
  account_number    TEXT,                                -- [Má»šI] sá»‘ hiá»‡u TT99 (tiá»n tá»‘ 1-9)
  account_name      TEXT NOT NULL,
  account_type      TEXT CHECK(account_type IN
                     ('asset','liability','equity','income','expense')),
  root_type         TEXT CHECK(root_type IN
                     ('Asset','Liability','Equity','Income','Expense')),  -- [Má»šI]
  parent_account_id TEXT REFERENCES accounts(id),
  is_group          INTEGER NOT NULL DEFAULT 0,          -- 1 = TK tá»•ng há»£p, cáº¥m háº¡ch toÃ¡n
  currency          TEXT NOT NULL DEFAULT 'VND',
  status            TEXT NOT NULL DEFAULT 'active',       -- active|inactive
  deleted_at        TEXT,                                -- [Má»šI] soft-delete
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, account_code),                      -- [Äá»”I] UNIQUE theo company (Q1)
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX idx_accounts_company ON accounts(company_id);
CREATE INDEX idx_accounts_number  ON accounts(company_id, account_number);

-- ---------------------------------------------------------------------
-- 3.5  accounting_periods (Má»šI, Q2) â€” ká»³ thÃ¡ng/quÃ½ theo company + niÃªn Ä‘á»™
-- ---------------------------------------------------------------------
CREATE TABLE accounting_periods (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL,
  company_id     TEXT NOT NULL,                          -- [Q1]
  fiscal_year_id TEXT NOT NULL,                          -- FiscalYear.id (doctype, khÃ´ng FK váº­t lÃ½)
  period_type    TEXT NOT NULL CHECK(period_type IN ('month','quarter')),
  period_no      INTEGER NOT NULL,                       -- 1..12 (month) hoáº·c 1..4 (quarter)
  start_date     TEXT NOT NULL,
  end_date       TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  closed_at      TEXT,
  closed_by      TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, fiscal_year_id, period_type, period_no),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX idx_periods_company_fy ON accounting_periods(company_id, fiscal_year_id);

-- ---------------------------------------------------------------------
-- 3.6  accounting_sequences (Má»šI, Ná»¢ 5 / Q3) â€” cáº¥p sá»‘ atomic, reset theo NÄ‚M
-- ---------------------------------------------------------------------
CREATE TABLE accounting_sequences (
  tenant_id    TEXT NOT NULL,
  company_id   TEXT NOT NULL,                            -- [Q1]
  voucher_type TEXT NOT NULL,
  year         TEXT NOT NULL,                            -- 'YYYY' â€” reset theo nÄƒm (Q3)
  next_no      INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (company_id, voucher_type, year),          -- key gá»“m company + nÄƒm
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
-- Cáº¥p sá»‘ trong transaction POST:
--   UPDATE accounting_sequences SET next_no = next_no + 1
--     WHERE company_id=? AND voucher_type=? AND year=? RETURNING next_no;
-- format {TYPE}-{YYYY}-{seq:04}  (vd JV-2026-0001); sang nÄƒm má»›i next_no khá»Ÿi láº¡i 1.

-- ---------------------------------------------------------------------
-- 3.7  accounting_vouchers (TÃI Dá»°NG tá»« 0007) â€” +company_id, +period_id,
--      +status duyá»‡t, tiá»n REAL->INTEGER, +cá»™t vÃ¡ ná»£; UNIQUE theo company
-- ---------------------------------------------------------------------
CREATE TABLE accounting_vouchers (
  id              TEXT PRIMARY KEY,
  tenant_id       TEXT NOT NULL,
  company_id      TEXT NOT NULL,                         -- [Má»šI Q1]
  voucher_type    TEXT NOT NULL CHECK(voucher_type IN
                   ('JV','RV','PV','SI','PI','PA','REV')),  -- PA=káº¿t chuyá»ƒn, REV=Ä‘áº£o
  voucher_no      TEXT,                                  -- NULL khi draft, cáº¥p lÃºc POST
  posting_date    TEXT NOT NULL,
  fiscal_year_id  TEXT,                                  -- [FIX Ná»¢ 4] set = fy.id lÃºc post
  period_id       TEXT,                                  -- [Má»šI Q2] set = accounting_periods.id lÃºc post
  status          TEXT NOT NULL DEFAULT 'draft' CHECK(status IN
                   ('draft','pending_approval','approved','posted','cancelled')),  -- [Äá»”I Q4]
  party_type      TEXT,
  party_id        TEXT,
  total_debit     INTEGER NOT NULL DEFAULT 0,            -- [Äá»”I REAL->INTEGER] Ná»¢ 1
  total_credit    INTEGER NOT NULL DEFAULT 0,            -- [Äá»”I REAL->INTEGER]
  amount_in_words TEXT,                                  -- [Má»šI] sinh lÃºc POST
  reversal_of     TEXT REFERENCES accounting_vouchers(id),  -- [Má»šI]
  cancel_reason   TEXT,                                  -- [Má»šI] báº¯t buá»™c khi cancel
  remarks         TEXT,
  created_by      TEXT,
  posted_by       TEXT,
  posted_at       TEXT,
  cancelled_by    TEXT,
  cancelled_at    TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, voucher_type, voucher_no),          -- [Äá»”I Q1/Q3] draft voucher_no=NULL => NULL phÃ¢n biá»‡t
  FOREIGN KEY (company_id) REFERENCES companies(id),
  FOREIGN KEY (period_id)  REFERENCES accounting_periods(id)
);
CREATE INDEX idx_vouchers_company_no     ON accounting_vouchers(company_id, voucher_no);
CREATE INDEX idx_vouchers_company_status ON accounting_vouchers(company_id, status, posting_date);
CREATE INDEX idx_vouchers_company_period ON accounting_vouchers(company_id, period_id);
CREATE INDEX idx_vouchers_company_party  ON accounting_vouchers(company_id, party_type, party_id);  -- cÃ´ng ná»£ 131/331

-- ---------------------------------------------------------------------
-- 3.8  accounting_voucher_lines (TÃI Dá»°NG tá»« 0007) â€” tiá»n REAL->INTEGER, +cost_center_id
--      company káº¿ thá»«a qua voucher (CASCADE)
-- ---------------------------------------------------------------------
CREATE TABLE accounting_voucher_lines (
  id             TEXT PRIMARY KEY,
  voucher_id     TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
  tenant_id      TEXT NOT NULL,
  account_id     TEXT NOT NULL REFERENCES accounts(id),
  debit          INTEGER NOT NULL DEFAULT 0,             -- [Äá»”I REAL->INTEGER]
  credit         INTEGER NOT NULL DEFAULT 0,             -- [Äá»”I REAL->INTEGER]
  party_type     TEXT,
  party_id       TEXT,
  cost_center_id TEXT,                                   -- [Má»šI, nullable, chÆ°a dÃ¹ng á»Ÿ MVP]
  description    TEXT,
  line_no        INTEGER NOT NULL
);
CREATE INDEX idx_lines_voucher ON accounting_voucher_lines(voucher_id);

-- ---------------------------------------------------------------------
-- 3.9  general_ledger_entries (TÃI Dá»°NG tá»« 0007) â€” +company_id, +period_id(NOT NULL),
--      +is_reversal, tiá»n REAL->INTEGER
-- ---------------------------------------------------------------------
CREATE TABLE general_ledger_entries (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL,
  company_id   TEXT NOT NULL,                            -- [Má»šI Q1]
  voucher_id   TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
  voucher_type TEXT NOT NULL,
  voucher_no   TEXT NOT NULL,
  posting_date TEXT NOT NULL,
  period_id    TEXT NOT NULL,                            -- [Má»šI Q2] ká»³ suy tá»« (company, posting_date)
  account_id   TEXT NOT NULL REFERENCES accounts(id),
  party_type   TEXT,
  party_id     TEXT,
  debit        INTEGER NOT NULL DEFAULT 0,               -- [Äá»”I REAL->INTEGER]
  credit       INTEGER NOT NULL DEFAULT 0,               -- [Äá»”I REAL->INTEGER]
  is_reversal  INTEGER NOT NULL DEFAULT 0,               -- [Má»šI] 1 = bÃºt toÃ¡n Ä‘áº£o (thay hard-delete) Ná»¢ 3
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX idx_gl_company_account ON general_ledger_entries(company_id, account_id, posting_date);
CREATE INDEX idx_gl_company_period  ON general_ledger_entries(company_id, period_id);
CREATE INDEX idx_gl_company_party   ON general_ledger_entries(company_id, party_type, party_id);  -- cÃ´ng ná»£ 131/331

-- ---------------------------------------------------------------------
-- 3.10 approval_rules (Má»šI, Q4) â€” báº­c thang duyá»‡t chi theo háº¡n má»©c
-- ---------------------------------------------------------------------
CREATE TABLE approval_rules (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL,
  company_id    TEXT NOT NULL,                           -- [Q1]
  voucher_type  TEXT NOT NULL,                           -- loáº¡i chá»©ng tá»« Ã¡p dá»¥ng (vd PV chi tiá»n)
  level         INTEGER NOT NULL,                        -- cáº¥p duyá»‡t (1,2,3...)
  min_amount    INTEGER NOT NULL DEFAULT 0,              -- ngÆ°á»¡ng dÆ°á»›i (Ä‘á»“ng VND)
  max_amount    INTEGER,                                 -- ngÆ°á»¡ng trÃªn (NULL = khÃ´ng giá»›i háº¡n)
  required_role TEXT NOT NULL,                           -- role_code pháº£i duyá»‡t cáº¥p nÃ y
  sort_order    INTEGER NOT NULL DEFAULT 0,              -- thá»© tá»± Ã¡p dá»¥ng chuá»—i cáº¥p
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX idx_approval_rules_company ON approval_rules(company_id, voucher_type, sort_order);

-- ---------------------------------------------------------------------
-- 3.11 voucher_approvals (Má»šI, Q4) â€” váº¿t duyá»‡t tá»«ng cáº¥p, append-only
-- ---------------------------------------------------------------------
CREATE TABLE voucher_approvals (
  id               TEXT PRIMARY KEY,
  tenant_id        TEXT NOT NULL,
  company_id       TEXT NOT NULL,
  voucher_id       TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
  level            INTEGER NOT NULL,
  approver_role    TEXT NOT NULL,                        -- required_role cá»§a cáº¥p
  approver_user_id TEXT NOT NULL,                        -- user thá»±c hiá»‡n
  action           TEXT NOT NULL CHECK(action IN ('approve','reject')),
  acted_at         TEXT NOT NULL,
  note             TEXT,                                 -- báº¯t buá»™c khi reject
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX idx_voucher_approvals_voucher ON voucher_approvals(voucher_id, level);

-- ---------------------------------------------------------------------
-- 3.12 books_closing (Má»šI) â€” 1 hÃ ng/company
-- ---------------------------------------------------------------------
CREATE TABLE books_closing (
  tenant_id              TEXT NOT NULL,
  company_id             TEXT PRIMARY KEY,               -- [Q1] 1 hÃ ng/company
  closing_date           TEXT,                           -- ngÃ y khÃ³a sá»• rolling-date hiá»‡n hÃ nh
  auto_close_enabled     INTEGER NOT NULL DEFAULT 0,
  auto_close_offset_days INTEGER NOT NULL DEFAULT 0,
  updated_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);

-- ---------------------------------------------------------------------
-- 3.13 books_closing_log (Má»šI, append-only) â€” +company_id, +Ä‘Ã³ng/má»Ÿ ká»³
-- ---------------------------------------------------------------------
CREATE TABLE books_closing_log (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL,
  company_id        TEXT NOT NULL,                       -- [Q1]
  action            TEXT NOT NULL CHECK(action IN
                     ('close','unlock','auto_close','close_period','open_period')),  -- [Äá»”I Q2]
  closing_date      TEXT NOT NULL,                       -- ngÃ y khÃ³a / hoáº·c end_date ká»³ vá»›i close_period
  period_id         TEXT,                                -- [Q2] ká»³ bá»‹ Ä‘Ã³ng/má»Ÿ (close_period/open_period)
  prev_closing_date TEXT,                                -- before/after cho audit
  reason            TEXT,                                -- báº¯t buá»™c khi unlock/open_period
  executed_by       TEXT NOT NULL,
  executed_at       TEXT NOT NULL,
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX idx_closing_log_company ON books_closing_log(company_id, executed_at);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Háº¿t 0008_accounting_core.sql
-- =====================================================================
```

## 4. TÃ³m táº¯t index (theo company_id / period_id / account / party)

| Báº£ng | Index | Phá»¥c vá»¥ |
|---|---|---|
| companies | `idx_companies_tenant(tenant_id)` | liá»‡t kÃª cÃ´ng ty cá»§a tenant |
| user_companies | `idx_user_companies(tenant_id, user_id)` | resolve cÃ´ng ty user Ä‘Æ°á»£c phÃ©p |
| accounts | `idx_accounts_company(company_id)`, `idx_accounts_number(company_id, account_number)` | cÃ¢y COA, tra theo sá»‘ hiá»‡u |
| accounting_periods | `idx_periods_company_fy(company_id, fiscal_year_id)` | sinh/tra ká»³ theo niÃªn Ä‘á»™ |
| accounting_vouchers | `idx_vouchers_company_no`, `idx_vouchers_company_status(...,posting_date)`, `idx_vouchers_company_period`, `idx_vouchers_company_party` | tra phiáº¿u theo sá»‘/tráº¡ng thÃ¡i/ká»³/Ä‘á»‘i tÆ°á»£ng |
| accounting_voucher_lines | `idx_lines_voucher(voucher_id)` | load dÃ²ng theo header |
| general_ledger_entries | `idx_gl_company_account(...,posting_date)`, `idx_gl_company_period`, `idx_gl_company_party` | **sá»• cÃ¡i/sá»‘ dÆ°**, bÃ¡o cÃ¡o theo ká»³, **cÃ´ng ná»£** 131/331 |
| approval_rules | `idx_approval_rules_company(company_id, voucher_type, sort_order)` | tra báº­c duyá»‡t khi submit |
| voucher_approvals | `idx_voucher_approvals_voucher(voucher_id, level)` | váº¿t duyá»‡t theo phiáº¿u |
| books_closing_log | `idx_closing_log_company(company_id, executed_at)` | audit khÃ³a/má»Ÿ sá»• |

## 5. VÃ¡ 5 ná»£ ká»¹ thuáº­t á»Ÿ táº§ng schema

| Ná»£ | Ná»™i dung | CÃ¡ch vÃ¡ trong `0008` |
|---|---|---|
| **Ná»¢ 1 â€” tiá»n REAL** | `debit/credit/total_*` + GL lÃ  REAL â†’ so `===` sai sá»‘ float | ToÃ n bá»™ **INTEGER Ä‘á»“ng VND** á»Ÿ `accounting_vouchers`, `accounting_voucher_lines`, `general_ledger_entries`; cÃ¢n báº±ng `total_debit === total_credit` an toÃ n trÃªn integer. |
| **Ná»¢ 2 â€” POST khÃ´ng transaction** | KhÃ´ng cÃ³ cá»™t nÃ o; vÃ¡ á»Ÿ **service** (D1 batch atomic). Schema há»— trá»£ báº±ng `accounting_sequences` (cáº¥p sá»‘ trong cÃ¹ng batch) + cá»™t set-khi-post (`voucher_no`, `fiscal_year_id`, `period_id`, `posted_at`). | (táº§ng service â€” schema Ä‘Ã£ sáºµn cá»™t & báº£ng sequence) |
| **Ná»¢ 3 â€” Cancel hard-delete GL** | `deleteGLEntriesForVoucher` xÃ³a cá»©ng | ThÃªm `general_ledger_entries.is_reversal INTEGER DEFAULT 0`: cancel = sinh dÃ²ng GL Ä‘áº£o dáº¥u (`is_reversal=1`, hoÃ¡n Ná»£â†”CÃ³, cÃ¹ng `company_id`/`period_id`), giá»¯ báº£n gá»‘c + `accounting_vouchers.cancel_reason` báº¯t buá»™c, `status='cancelled'`. Sá»‘ dÆ° = `SUM(debit-credit)` tá»± triá»‡t tiÃªu. |
| **Ná»¢ 4 â€” Bug `fiscal_year_id`** | `JSON.parse(data_json).id` luÃ´n NULL | Cá»™t `fiscal_year_id` giá»¯ nguyÃªn, service set `= fy.id` lÃºc post (ngoÃ i `data_json`); thÃªm `period_id` set `= accounting_periods.id`. KhÃ´ng FK váº­t lÃ½ tá»›i FiscalYear (doctype á»Ÿ metadata engine). |
| **Ná»¢ 5 â€” Thiáº¿u auto-sá»‘ + sá»­a draft** | `voucher_no` client tá»± nháº­p; khÃ´ng cÃ³ update draft | Báº£ng `accounting_sequences` cáº¥p sá»‘ atomic (`{TYPE}-{YYYY}-{NNNN}`, reset theo nÄƒm); `voucher_no` cho phÃ©p NULL á»Ÿ draft (cáº¥p lÃºc POST); `accounting_voucher_lines` CASCADE Ä‘á»ƒ `updateDraftVoucherService` xoÃ¡/ghi láº¡i dÃ²ng. |

**Cá»™t treo Ä‘Ã£ Ä‘áº·t sáºµn (khÃ´ng dÃ¹ng á»Ÿ MVP):** `accounting_voucher_lines.cost_center_id` (dimension, nullable); `accounts.account_number`/`root_type` (chá» seed COA TT99 do káº¿ toÃ¡n trÆ°á»Ÿng xÃ¡c nháº­n Phá»¥ lá»¥c II).

## 6. Biáº¿n thá»ƒ data-preserving (khi cÃ³ data tháº­t â€” KHÃ”NG dÃ¹ng cho greenfield)

Náº¿u vá» sau cáº§n giá»¯ dá»¯ liá»‡u 0007 thay vÃ¬ DROP, dÃ¹ng pattern renameâ†’copy cho 3 báº£ng Ä‘á»•i rÃ ng buá»™c. Ã chÃ­nh:

```sql
-- 1) Seed 1 cÃ´ng ty máº·c Ä‘á»‹nh / má»—i tenant cÃ³ trong data cÅ©
INSERT INTO companies (id, tenant_id, code, name, accounting_regime, base_currency, status, created_at, updated_at)
SELECT DISTINCT 'company-default-' || tenant_id, tenant_id, 'MAIN', 'CÃ´ng ty máº·c Ä‘á»‹nh',
       'TT99', 'VND', 'active',
       strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM accounts_old_0007;   -- (accounts Ä‘Ã£ RENAME TO accounts_old_0007)

-- 2) Copy accounts + backfill company_id
INSERT INTO accounts (id, tenant_id, company_id, account_code, account_name,
                      account_type, parent_account_id, is_group, currency, status, created_at, updated_at)
SELECT id, tenant_id, 'company-default-' || tenant_id, account_code, account_name,
       account_type, parent_account_id, is_group, currency, status, created_at, updated_at
FROM accounts_old_0007;

-- 3) Copy vouchers + CAST tiá»n REAL->INTEGER
INSERT INTO accounting_vouchers (id, tenant_id, company_id, voucher_type, voucher_no, posting_date,
                                 fiscal_year_id, status, party_type, party_id, total_debit, total_credit,
                                 remarks, created_by, posted_by, posted_at, cancelled_by, cancelled_at,
                                 created_at, updated_at)
SELECT id, tenant_id, 'company-default-' || tenant_id, voucher_type, voucher_no, posting_date,
       fiscal_year_id, status, party_type, party_id,
       CAST(ROUND(total_debit) AS INTEGER), CAST(ROUND(total_credit) AS INTEGER),
       remarks, created_by, posted_by, posted_at, cancelled_by, cancelled_at, created_at, updated_at
FROM accounting_vouchers_old_0007;
-- (tÆ°Æ¡ng tá»± lines: CAST(ROUND(debit/credit)); GL: KHÃ”NG copy Ä‘Æ°á»£c vÃ¬ period_id NOT NULL â€” pháº£i RE-POST qua service.)
```

> **Chá»‘t:** vÃ¬ `general_ledger_entries.period_id NOT NULL` vÃ  `accounting_periods.fiscal_year_id NOT NULL`, GL cÅ© **khÃ´ng** backfill Ä‘Æ°á»£c náº¿u chÆ°a cÃ³ FiscalYear (doctype) + ká»³ â†’ pháº£i **re-post** qua service (service tá»± resolve company + period). ÄÃ¢y lÃ  lÃ½ do migration chÃ­nh chá»n DROP + CREATE cho mÃ´i trÆ°á»ng test.


---

# Há»£p Ä‘á»“ng REST API â€” Accounting Core (Hono `/api/accounting/*`)

> **Nguá»“n canonical schema:** `43_ACCOUNTING_CORE_DATA_MODEL.md` (tÃªn báº£ng/cá»™t/UNIQUE/enum theo ÄÃšNG file nÃ y).
> **Nguá»“n nghiá»‡p vá»¥/phÃ¢n quyá»n:** `42_BRD_ACCOUNTING_CORE.md` Má»¥c 6 + luá»“ng Má»¥c 5; **tháº©m quyá»n cuá»‘i = Má»¥c 12**.
> **Nhu cáº§u dá»¯ liá»‡u mÃ n:** `44_SCREEN_BLUEPRINT_FROM_MISA.md`.
> **Mount thá»±c táº¿:** `app.route('/api/accounting', accountingRoutes)` (xÃ¡c nháº­n á»Ÿ `saas-core-api/src/index.ts:45`). Má»i path dÆ°á»›i Ä‘Ã¢y cÃ³ tiá»n tá»‘ `/api/accounting`.
> **Báº¥t biáº¿n kiáº¿n trÃºc:** tiá»n = **INTEGER Ä‘á»“ng VND**; master data (Party/FiscalYear/FSTemplate) Ä‘i qua **doctype/metadata engine** (`/api/data/*`), cÃ²n **chá»©ng tá»«/sá»•/bÃ¡o cÃ¡o = báº£ng cá»©ng + service tay**; multi-company qua `company_id` + header `X-Company-Id`; sá»‘ chá»©ng tá»« cáº¥p **atomic lÃºc POST**, reset theo **nÄƒm**, format `{TYPE}-{YYYY}-{NNNN}`.

---

## 0. Quy Æ°á»›c chung (Ã¡p cho Má»ŒI endpoint)

### 0.1 Pipeline middleware
Thá»© tá»± (káº¿ thá»«a route hiá»‡n cÃ³ + bá»• sung 2 lá»›p má»›i in Ä‘áº­m):
```
authMiddleware  â†’  tenantContextMiddleware  â†’  requireTenantUserMiddleware
   â†’  resolveCompanyMiddleware (Má»šI: Ä‘á»c & verify X-Company-Id)
   â†’  requirePermission({ doctype, action })  â†’  handler
```
- `resolveCompanyMiddleware`: Ä‘á»c header `X-Company-Id`, kiá»ƒm user cÃ³ company Ä‘Ã³ trong `user_companies` (hoáº·c `company_id='*'`). Fail â†’ `403 COMPANY_FORBIDDEN`; thiáº¿u header trÃªn endpoint báº¯t buá»™c â†’ `400 X_COMPANY_ID_REQUIRED`. Set `c.set('companyId', ...)`. **Bá» qua** cho nhÃ³m `/companies` (list/switch).
- `requirePermission` = `enforcePermission(db, tenantId, tenantUser, doctype, action, ctx)` (Ä‘Ã£ cÃ³ á»Ÿ `security/permission-hook.ts`). **Deny by default.** NgoÃ i RBAC (doctype+can_*), má»™t sá»‘ thao tÃ¡c cÃ²n **role-gate** (chief/gen/viewer/admin) vÃ  **state-gate** enforced trong service.

### 0.2 Header báº¯t buá»™c
| Header | Báº¯t buá»™c | Ã nghÄ©a | Lá»—i náº¿u thiáº¿u/sai |
|---|---|---|---|
| `Authorization: Bearer <session>` (hoáº·c cookie session HttpOnly) | âœ“ má»i request | PhiÃªn Ä‘Äƒng nháº­p | `401 UNAUTHENTICATED` / `401 SESSION_EXPIRED` |
| `X-Tenant-Code: <mÃ£ tenant>` | âœ“ má»i request | Resolve `tenant_id` (tenant isolation) | `400 X_TENANT_CODE_REQUIRED` / `404 TENANT_NOT_FOUND` |
| `X-Company-Id: <companies.id>` | âœ“ má»i endpoint **trá»«** `/companies*` | Company Ä‘ang lÃ m viá»‡c (company isolation) | `400 X_COMPANY_ID_REQUIRED` / `403 COMPANY_FORBIDDEN` |
| `Content-Type: application/json` | âœ“ POST/PATCH | | `400 BAD_REQUEST` |
| `Idempotency-Key: <uuid>` | tÃ¹y chá»n (khuyáº¿n nghá»‹ cho `post`/`cancel`/`submit`/`period-allocation`) | Chá»‘ng double-submit | (idempotent 200 láº§n 2) |

> "Switch company" **khÃ´ng cÃ³ endpoint riÃªng**: client gá»i `GET /companies` láº¥y danh sÃ¡ch Ä‘Æ°á»£c phÃ©p, chá»n 1, rá»“i gáº¯n `X-Company-Id` cho má»i request sau. Server verify á»Ÿ `resolveCompanyMiddleware`.

### 0.3 Envelope pháº£n há»“i (khá»›p `utils/response.ts`)
- **Success:** `{ "ok": true, "data": <payload>, "request_id": "req_..." }`
- **Error:** `{ "ok": false, "error": { "code": "STRING", "message": "vi", "details": {...}? }, "request_id": "req_..." }`

### 0.4 PhÃ¢n trang / lá»c (list endpoints)
Query chuáº©n: `limit` (default 50, max 200), `offset` **hoáº·c** `cursor`; server tráº£ `data` = `{ items: [...], total, limit, offset, has_more }`. Header phá»¥ `X-Total-Count`. Filter giá»¯ trÃªn URL. Tiá»n tráº£ vá» **INTEGER** (client tá»± format nghÃ¬n).

### 0.5 Vai trÃ² & RBAC mapping (deny by default)
| role_code | Quyá»n tÃ³m táº¯t |
|---|---|
| `chief_accountant` | Full COA/voucher/post/cancel + Ä‘Ã³ng-má»Ÿ ká»³ + khÃ³a sá»• + káº¿t chuyá»ƒn + approve má»i cáº¥p; theo cÃ¡c company Ä‘Æ°á»£c gÃ¡n |
| `general_accountant` | COA read/write Â· voucher create/update-draft/submit/**post (khi approved/dÆ°á»›i ngÆ°á»¡ng)**/cancel(â‰¤ háº¡n má»©c) Â· approve cáº¥p `general` Â· xem sá»•/BCTC |
| `accountant_viewer` | Chá»‰ Ä‘á»c COA/voucher/GL/TB/BCTC + export |
| `tenant_admin` | Quáº£n company + `user_companies` + `approval_rules` + cáº¥u hÃ¬nh; **KHÃ”NG** post/cancel chá»©ng tá»« (tÃ¡ch nhiá»‡m vá»¥) |

Ãnh xáº¡ operation â†’ `(doctype, can_* action)` dÃ¹ng cho `enforcePermission`, kÃ¨m role-gate service:

| Operation nghiá»‡p vá»¥ | RBAC (doctype, action) | BRD slug | Role-gate bá»• sung á»Ÿ service |
|---|---|---|---|
| Xem company | `Company` Â· `can_view` | â€” | lá»c theo `user_companies` |
| Táº¡o/sá»­a company, gÃ¡n user | `Company` Â· `can_create`/`can_update` | `company_manage` | chá»‰ `tenant_admin` |
| Xem COA | `Account` Â· `can_view` | â€” | â€” |
| Táº¡o/sá»­a/xÃ³a COA | `Account` Â· `can_create`/`can_update`/`can_delete` | `account_manage` | `chief`/`gen` |
| Xem niÃªn Ä‘á»™/ká»³ | `AccountingPeriod` Â· `can_view` | â€” | â€” |
| ÄÃ³ng/má»Ÿ ká»³ | `AccountingPeriod` Â· `can_update` | `period_close` | chá»‰ `chief` |
| Xem voucher | `Voucher` Â· `can_view` | â€” | â€” |
| Táº¡o/sá»­a nhÃ¡p | `Voucher` Â· `can_create`/`can_update` | `voucher_create`/`voucher_update_draft` | `chief`/`gen` (khÃ´ng admin) |
| Submit | `Voucher` Â· `can_update` | `voucher_create` | `chief`/`gen` |
| Approve/Reject | `Voucher` Â· `can_approve` | `voucher_approve` | role == `required_role` cá»§a cáº¥p hiá»‡n hÃ nh |
| Post | `Voucher` Â· `can_approve` | `voucher_post` | `chief`/`gen`; state âˆˆ {draft dÆ°á»›i ngÆ°á»¡ng, approved} |
| Cancel | `Voucher` Â· `can_delete` | `voucher_cancel` | `chief` (má»i má»©c) / `gen` (â‰¤ háº¡n má»©c) |
| Káº¿t chuyá»ƒn | `Voucher` Â· `can_create` (commit) / `GeneralLedger` Â· `can_view` (preview) | `period_allocate` | chá»‰ `chief` |
| KhÃ³a/bá» khÃ³a sá»• | `BooksClosing` Â· `can_update` | `books_close` | chá»‰ `chief` |
| Cáº¥u hÃ¬nh háº¡n má»©c duyá»‡t | `ApprovalRule` Â· `can_view`/`can_create`/`can_update` | `approval_rule_manage` | ghi: `tenant_admin`; xem: `chief` |
| GL / Trial balance / BCTC / reports | `GeneralLedger` Â· `can_view` (+ `can_export`) | `ledger_view`/`trial_balance_view`/`fs_view` | â€” |
| Sá»‘ dÆ° Ä‘áº§u ká»³ | `Voucher` Â· `can_create` / `can_import` | `voucher_create` | `chief`/`gen` |

> Doctype RBAC má»›i cáº§n seed vÃ o `role_permissions`: **Company, AccountingPeriod, BooksClosing, ApprovalRule** (route hiá»‡n cÃ³ má»›i dÃ¹ng `Account`, `Voucher`, `GeneralLedger`).

---

## 1. Báº£ng tá»•ng há»£p endpoint (master list)

| # | Method | Path (`/api/accountingâ€¦`) | RBAC | chief | gen | viewer | admin | X-Company-Id |
|---|---|---|---|:-:|:-:|:-:|:-:|:-:|
| 1 | GET | `/companies` | CompanyÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | â€” |
| 2 | GET | `/companies/:id` | CompanyÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | â€” |
| 3 | POST | `/companies` | CompanyÂ·create | â€” | â€” | â€” | âœ“ | â€” |
| 4 | PATCH | `/companies/:id` | CompanyÂ·update | â€” | â€” | â€” | âœ“ | â€” |
| 5 | DELETE | `/companies/:id` (soft) | CompanyÂ·delete | â€” | â€” | â€” | âœ“ | â€” |
| 6 | GET | `/companies/:id/users` | CompanyÂ·view | â€” | â€” | â€” | âœ“ | â€” |
| 7 | POST | `/companies/:id/users` | CompanyÂ·update | â€” | â€” | â€” | âœ“ | â€” |
| 8 | DELETE | `/companies/:id/users/:userId` | CompanyÂ·update | â€” | â€” | â€” | âœ“ | â€” |
| 9 | GET | `/accounts` (list/tree) | AccountÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 10 | GET | `/accounts/:id` | AccountÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 11 | POST | `/accounts` | AccountÂ·create | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 12 | PATCH | `/accounts/:id` | AccountÂ·update | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 13 | DELETE | `/accounts/:id` (soft) | AccountÂ·delete | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 14 | GET | `/fiscal-years` | AccountingPeriodÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 15 | POST | `/fiscal-years` | AccountingPeriodÂ·create | âœ“ | â€” | â€” | âœ“ | âœ“ |
| 16 | PATCH | `/fiscal-years/:id` (open/close) | AccountingPeriodÂ·update | âœ“ | â€” | â€” | âœ“ | âœ“ |
| 17 | GET | `/periods` | AccountingPeriodÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 18 | GET | `/periods/:id` | AccountingPeriodÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 19 | POST | `/periods/generate` | AccountingPeriodÂ·create | âœ“ | â€” | â€” | âœ“ | âœ“ |
| 20 | POST | `/periods/:id/close` | AccountingPeriodÂ·update | âœ“ | â€” | â€” | â€” | âœ“ |
| 21 | POST | `/periods/:id/open` | AccountingPeriodÂ·update | âœ“ | â€” | â€” | â€” | âœ“ |
| 22 | GET | `/vouchers` | VoucherÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 23 | GET | `/vouchers/:id` | VoucherÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 24 | GET | `/vouchers/:id/audit` | VoucherÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 25 | POST | `/vouchers` (draft) | VoucherÂ·create | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 26 | PATCH | `/vouchers/:id` (draft) | VoucherÂ·update | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 27 | POST | `/vouchers/:id/submit` | VoucherÂ·update | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 28 | POST | `/vouchers/:id/approve` | VoucherÂ·approve | âœ“ | âœ“(cáº¥p general) | â€” | â€” | âœ“ |
| 29 | POST | `/vouchers/:id/reject` | VoucherÂ·approve | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 30 | POST | `/vouchers/:id/post` | VoucherÂ·approve | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 31 | POST | `/vouchers/:id/cancel` | VoucherÂ·delete | âœ“ | âœ“(â‰¤háº¡n má»©c) | â€” | â€” | âœ“ |
| 32 | GET | `/sequences` (read-only naming) | VoucherÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 33 | GET | `/gl` (alias `/general-ledger`) | GeneralLedgerÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 34 | GET | `/trial-balance` | GeneralLedgerÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 35 | GET | `/period-allocation/preview` | GeneralLedgerÂ·view | âœ“ | â€” | â€” | â€” | âœ“ |
| 36 | POST | `/period-allocation` | VoucherÂ·create | âœ“ | â€” | â€” | â€” | âœ“ |
| 37 | GET | `/books-closing` | BooksClosingÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 38 | POST | `/books-closing` (khÃ³a) | BooksClosingÂ·update | âœ“ | â€” | â€” | â€” | âœ“ |
| 39 | POST | `/books-closing/unlock` | BooksClosingÂ·update | âœ“ | â€” | â€” | â€” | âœ“ |
| 40 | PATCH | `/books-closing/auto` | BooksClosingÂ·update | âœ“ | â€” | â€” | â€” | âœ“ |
| 41 | GET | `/books-closing/log` | BooksClosingÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 42 | GET | `/opening/status` | VoucherÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 43 | POST | `/opening` (nháº­p tay) | VoucherÂ·create | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 44 | POST | `/opening/import` (Excel) | VoucherÂ·import | âœ“ | âœ“ | â€” | â€” | âœ“ |
| 45 | GET | `/approval-rules` | ApprovalRuleÂ·view | âœ“(xem) | â€” | â€” | âœ“ | âœ“ |
| 46 | POST | `/approval-rules` | ApprovalRuleÂ·create | â€” | â€” | â€” | âœ“ | âœ“ |
| 47 | PATCH | `/approval-rules/:id` | ApprovalRuleÂ·update | â€” | â€” | â€” | âœ“ | âœ“ |
| 48 | DELETE | `/approval-rules/:id` | ApprovalRuleÂ·delete | â€” | â€” | â€” | âœ“ | âœ“ |
| 49 | GET | `/reports/:code` (generic run) | GeneralLedgerÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |
| 50 | GET | `/financial-statements` (alias B0x) | GeneralLedgerÂ·view | âœ“ | âœ“ | âœ“ | âœ“ | âœ“ |

> **KHÃ”NG** expose `DELETE` cho voucher/GL (báº¥t biáº¿n). COA/company/master data xÃ³a = **soft-delete** (`deleted_at`) + cháº·n náº¿u Ä‘Ã£ dÃ¹ng.

---

## 2. Companies (Ä‘a phÃ¡p nhÃ¢n + switch context)

### 2.1 `GET /companies` â€” danh sÃ¡ch company user Ä‘Æ°á»£c phÃ©p
- **KhÃ´ng** cáº§n `X-Company-Id` (phá»¥c vá»¥ company switcher). Server lá»c theo `user_companies` (union; náº¿u cÃ³ `company_id='*'` â†’ má»i company trong tenant).
- **Query:** `status?` (`active|inactive`), `q?` (tÃ¬m code/name).
- **Response `data`:** `{ items: Company[] }`, `Company` = `{ id, tenant_id, code, name, tax_code, accounting_regime, base_currency, status, created_at, updated_at }`.
- **Errors:** 401.

### 2.2 `GET /companies/:id`
- 200 Company; `404 COMPANY_NOT_FOUND` (ngoÃ i tenant hoáº·c soft-deleted); `403 COMPANY_FORBIDDEN` náº¿u khÃ´ng thuá»™c `user_companies`.

### 2.3 `POST /companies` *(tenant_admin)*
- **Request:** `{ code, name, tax_code?, accounting_regime? ('TT99'|'TT200'|'TT133', default 'TT99'), base_currency? (default 'VND'), status? }`.
- **Response:** 201 Company (kÃ¨m option seed COA TT99: `?seed_coa=true` â†’ sinh COA theo template chung cho company má»›i).
- **Errors:** `400 VALIDATION_ERROR`; `409 UNIQUE_CONFLICT` (trÃ¹ng `UNIQUE(tenant_id, code)`); `403 PERMISSION_DENIED`.

### 2.4 `PATCH /companies/:id` *(tenant_admin)*
- **Request (partial):** `{ name?, tax_code?, accounting_regime?, status? }`. **KhÃ´ng** cho Ä‘á»•i `code` náº¿u Ä‘Ã£ cÃ³ ledger (409). `409 UNIQUE_CONFLICT` náº¿u Ä‘á»•i trÃ¹ng.

### 2.5 `DELETE /companies/:id` *(tenant_admin, soft)*
- Set `deleted_at`. `409 COMPANY_IN_USE` náº¿u cÃ²n voucher/GL. 

### 2.6 GÃ¡n user â†” company
- `GET /companies/:id/users` â†’ `{ items: [{ user_id, company_id }] }`.
- `POST /companies/:id/users` â€” body `{ user_id, company_id? }` (máº·c Ä‘á»‹nh = `:id`; truyá»n `'*'` Ä‘á»ƒ gÃ¡n all). `409 UNIQUE_CONFLICT` trÃ¹ng `(tenant_id,user_id,company_id)`.
- `DELETE /companies/:id/users/:userId` â€” gá»¡ gÃ¡n.

---

## 3. Accounts / COA (báº£ng cá»©ng `accounts`)

### 3.1 `GET /accounts` â€” list/tree
- **Query:** `root_type?` (`Asset|Liability|Equity|Income|Expense`), `account_type?`, `is_group?` (`0|1`), `status?` (`active|inactive`), `q?` (sá»‘ hiá»‡u/tÃªn), `parent_account_id?`, `include=tree` (server cÃ³ thá»ƒ tráº£ pháº³ng + client tá»± build cÃ¢y theo `parent_account_id`).
- **Response `data`:** `{ items: Account[] }`. `Account` = `{ id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, created_at, updated_at }`. LuÃ´n `WHERE tenant_id=? AND company_id=? AND deleted_at IS NULL`.

### 3.2 `GET /accounts/:id` â€” chi tiáº¿t + cá» `has_gl` (Ä‘Ã£ phÃ¡t sinh GL chÆ°a â†’ FE khÃ³a field sá»‘ hiá»‡u).

### 3.3 `POST /accounts` *(chief/gen)*
- **Request:** `{ account_code, account_number?, account_name, account_type, root_type?, parent_account_id?, is_group? (0), currency? ('VND'), status? ('active') }`.
- **Response:** 201 Account.
- **Errors:** `400 VALIDATION_ERROR`; `409 UNIQUE_CONFLICT` (`UNIQUE(company_id, account_code)`); `422 ACCOUNT_PARENT_NOT_FOUND`.

### 3.4 `PATCH /accounts/:id` *(chief/gen)*
- Partial. **Cháº·n sá»­a `account_number`/`account_code`/`account_type` náº¿u TK Ä‘Ã£ cÃ³ GL** â†’ `409 ACCOUNT_HAS_GL`. Äá»•i `parent_account_id` pháº£i cÃ¹ng company. `404 ACCOUNT_NOT_FOUND`.

### 3.5 `DELETE /accounts/:id` *(chief/gen, soft)*
- Set `deleted_at`. `409 ACCOUNT_IN_USE` náº¿u Ä‘Ã£ cÃ³ GL hoáº·c cÃ³ TK con.

---

## 4. Fiscal years + Accounting periods (báº£ng cá»©ng `accounting_periods`; FiscalYear = doctype +`company_id`)

### 4.1 `GET /fiscal-years`
- FiscalYear lÃ  **doctype** (Ä‘á»c qua metadata) nhÆ°ng expose tiá»‡n Ã­ch scope theo company. **Query:** `status?`. **Response:** `{ items: [{ id, company_id, fiscal_year_code, start_date, end_date, status ('open'|'closed') }] }`.

### 4.2 `POST /fiscal-years` *(chief/admin)* â€” `{ fiscal_year_code, start_date, end_date, status? }`.
### 4.3 `PATCH /fiscal-years/:id` *(chief/admin)* â€” Ä‘á»•i `status` open/closed (Ä‘Ã³ng niÃªn Ä‘á»™ â†’ cháº·n POST voucher rÆ¡i vÃ o FY Ä‘Ã³, `409 FISCAL_YEAR_CLOSED`).

### 4.4 `GET /periods`
- **Query:** `fiscal_year_id?`, `period_type?` (`month|quarter`), `status?` (`open|closed`).
- **Response:** `{ items: AccountingPeriod[] }`, `AccountingPeriod` = `{ id, company_id, fiscal_year_id, period_type, period_no, start_date, end_date, status, closed_at, closed_by }`.

### 4.5 `POST /periods/generate` *(chief/admin)*
- **Request:** `{ fiscal_year_id, period_type ('month'|'quarter') }`. Sinh 12 (month) / 4 (quarter) ká»³ theo `start_date/end_date` niÃªn Ä‘á»™. Idempotent (`409 UNIQUE_CONFLICT` náº¿u Ä‘Ã£ sinh â€” `UNIQUE(company_id, fiscal_year_id, period_type, period_no)`).

### 4.6 `POST /periods/:id/close` *(chief)*
- Body rá»—ng. Set `status='closed'`, `closed_at/closed_by`; ghi `books_closing_log(action='close_period', period_id, end_date)`. Tá»« Ä‘Ã³ POST/sá»­a/há»§y chá»©ng tá»« rÆ¡i vÃ o ká»³ â†’ `409 PERIOD_CLOSED`.
- `409 PERIOD_ALREADY_CLOSED`.

### 4.7 `POST /periods/:id/open` *(chief)*
- **Request:** `{ reason }` (**báº¯t buá»™c**). Set `status='open'`; ghi `books_closing_log(action='open_period', reason)`.
- `422 MISSING_REASON` náº¿u thiáº¿u `reason`.

---

## 5. Vouchers (báº£ng cá»©ng `accounting_vouchers` + `accounting_voucher_lines`)

VÃ²ng Ä‘á»i `status`: `draft â†’ [pending_approval â†’ approved â†’] posted â†’ cancelled`.

### 5.1 `GET /vouchers` â€” list (lá»c theo type/status/ká»³)
- **Query:** `voucher_type?` (`JV|RV|PV|SI|PI|PA|REV`), `status?`, `period_id?`, `fiscal_year_id?`, `from?`/`to?` (posting_date), `party_id?`, `q?` (sá»‘ phiáº¿u/diá»…n giáº£i), `limit`/`offset`.
- **Response `data`:** `{ items: VoucherHeader[], total, limit, offset, has_more }` â€” kÃ¨m cá» `is_locked` (`posting_date â‰¤ books_closing.closing_date` hoáº·c ká»³ `closed`) cho badge khÃ³a. Header **khÃ´ng** kÃ¨m lines.

### 5.2 `GET /vouchers/:id` â€” chi tiáº¿t Ä‘áº§y Ä‘á»§
- **Response `data`:** VoucherHeader + `lines: VoucherLine[]` + `approvals: VoucherApproval[]` (timeline duyá»‡t) + `attachments?` + `is_locked`.
- `VoucherLine` = `{ id, account_id, account_number?, account_name?, debit, credit, party_type, party_id, description, line_no }`.
- `404 VOUCHER_NOT_FOUND`.

### 5.3 `GET /vouchers/:id/audit` â€” nháº­t kÃ½ before/after (append-only).

### 5.4 `POST /vouchers` â€” táº¡o nhÃ¡p *(chief/gen)*
- **Request:** xem [Â§11 vÃ­ dá»¥](#11-vÃ­-dá»¥-json). **KHÃ”NG** gá»­i `voucher_no` (cáº¥p lÃºc POST), **KHÃ”NG** gá»­i `company_id` (láº¥y tá»« `X-Company-Id`). `status` máº·c Ä‘á»‹nh `draft`.
- **Validate B1 (BRD 5.1):** â‰¥1 line; má»—i `account_id` tá»“n táº¡i (`422 ACCOUNT_NOT_FOUND`), thuá»™c Ä‘Ãºng company, khÃ´ng inactive (`422 ACCOUNT_INACTIVE`), khÃ´ng group (`422 ACCOUNT_IS_GROUP`). **ChÆ°a Ã©p cÃ¢n báº±ng** á»Ÿ draft. Ghi header + N lines trong **1 D1 batch**.
- **Response:** 201 Voucher (draft, `voucher_no: null`).

### 5.5 `PATCH /vouchers/:id` â€” sá»­a nhÃ¡p *(chief/gen; chá»‰ `status='draft'`)*
- Ghi Ä‘Ã¨ toÃ n bá»™ lines trong batch. `409 VOUCHER_NOT_DRAFT` náº¿u khÃ¡c draft.

### 5.6 `POST /vouchers/:id/submit` â€” gá»­i duyá»‡t / Ä‘á»‹nh tuyáº¿n *(chief/gen)*
- Body rá»—ng. Service tra `approval_rules` (company, voucher_type, tá»•ng tiá»n):
  - DÆ°á»›i ngÆ°á»¡ng tháº¥p nháº¥t â†’ **giá»¯ `draft`**, tráº£ `{ approval_required: false }` (client cho phÃ©p POST tháº³ng).
  - Tá»›i ngÆ°á»¡ng â†’ set `status='pending_approval'`, tráº£ `{ approval_required: true, chain: [{level, required_role, sort_order}] }`.
- `409 VOUCHER_NOT_DRAFT`.

### 5.7 `POST /vouchers/:id/approve` â€” duyá»‡t 1 cáº¥p *(role == `required_role` cáº¥p hiá»‡n hÃ nh)*
- **Request:** `{ note? }`. Chá»‰ khi `status='pending_approval'` (`409 NOT_PENDING`). Ghi 1 dÃ²ng `voucher_approvals(level, approver_role, approver_user_id, action='approve')`. Äá»§ cáº¥p cuá»‘i â†’ `status='approved'`.
- **Errors:** `403 APPROVAL_ROLE_MISMATCH` (sai cáº¥p/thiáº¿u vai trÃ²); `409 NOT_PENDING`; approve khi Ä‘Ã£ Ä‘á»§ cáº¥p â†’ idempotent hoáº·c `409`.

### 5.8 `POST /vouchers/:id/reject` â€” tá»« chá»‘i *(role duyá»‡t)*
- **Request:** `{ note }` (**báº¯t buá»™c**). Ghi `action='reject'`, `status â†’ 'draft'`. `422 MISSING_REASON`; `409 NOT_PENDING`.

### 5.9 `POST /vouchers/:id/post` â€” ghi sá»• *(chief/gen)*
- Body rá»—ng (khuyáº¿n nghá»‹ `Idempotency-Key`). **Äiá»u kiá»‡n server (BRD 5.1 B3), toÃ n bá»™ trong 1 D1 batch:**
  - (a) `status âˆˆ {draft (dÆ°á»›i ngÆ°á»¡ng), approved}` â€” else `409 VOUCHER_ALREADY_POSTED` / `422 APPROVAL_REQUIRED`;
  - (b) tÃ­nh láº¡i tá»•ng INTEGER; `totalDebit === totalCredit` vÃ  `> 0` â€” else `422 VOUCHER_NOT_BALANCED`;
  - (c) tÃ¬m FiscalYear (company) khá»›p `posting_date` â€” `409 FISCAL_YEAR_CLOSED` / `422 FISCAL_YEAR_NOT_FOUND`;
  - (d) suy `period_id` tá»« (company, posting_date) â€” `409 PERIOD_CLOSED` / `422 PERIOD_NOT_FOUND`;
  - (e) `posting_date â‰¤ books_closing.closing_date` â†’ `409 BOOKS_CLOSED`;
  - (f) **cáº¥p sá»‘** atomic tá»« `accounting_sequences` (key `company_id+voucher_type+year`) â†’ `{TYPE}-{YYYY}-{NNNN}`;
  - (g) sinh GL tá»«ng line (gáº¯n `company_id`, `period_id`, `is_reversal=0`);
  - (h) update `status='posted'`, `voucher_no`, `fiscal_year_id=fy.id`, `period_id`, `amount_in_words`, `posted_by/at`.
- **Response:** 200 Voucher (posted, cÃ³ `voucher_no`, `amount_in_words`) + `gl_entries: []`.

### 5.10 `POST /vouchers/:id/cancel` â€” há»§y = bÃºt toÃ¡n Ä‘áº£o *(chief má»i má»©c / gen â‰¤ háº¡n má»©c)*
- **Request:** `{ cancel_reason }` (**báº¯t buá»™c**). Chá»‰ khi `status='posted'` (`409 VOUCHER_NOT_POSTED`). **KHÃ”NG hard-delete GL** â†’ sinh GL Ä‘áº£o dáº¥u (`is_reversal=1`, hoÃ¡n Ná»£â†”CÃ³, cÃ¹ng `company_id`/`period_id`) + set `status='cancelled'`, `cancelled_by/at`, `cancel_reason`. Cháº·n náº¿u ká»³ `closed` (`409 PERIOD_CLOSED`) hoáº·c `posting_date â‰¤ closing_date` (`409 BOOKS_CLOSED`). VÆ°á»£t háº¡n má»©c cá»§a gen â†’ `403 CANCEL_LIMIT_EXCEEDED`.
- **Reversal thay tháº¿:** táº¡o voucher má»›i `voucher_type='REV'`, `reversal_of=<id gá»‘c>`, Ä‘áº£o Ná»£/CÃ³ â†’ POST nhÆ° thÆ°á»ng (dÃ¹ng `POST /vouchers` + `POST /vouchers/:id/post`).

### 5.11 `GET /sequences` â€” quy táº¯c Ä‘Ã¡nh sá»‘ (read-only, phá»¥c vá»¥ Masters Hub C.1)
- **Response:** `{ items: [{ voucher_type, year, next_no, prefix, format:"{TYPE}-{YYYY}-{NNNN}", preview:"PV-2026-0001" }] }`. **Cáº¥p sá»‘ tháº­t lÃ  Ná»˜I Bá»˜** trong transaction POST (khÃ´ng cÃ³ endpoint mutate).

---

## 6. GL / General Ledger + Trial Balance

### 6.1 `GET /gl` (alias `GET /general-ledger`)
- **Query:** `account_id?`, `from?`/`to?` (posting_date), `period_id?`, `party_type?`/`party_id?`, `include_reversal?` (default true), `limit`/`offset`.
- **Response `data`:** `{ items: GLEntry[], total, opening_balance?, closing_balance?, limit, offset, has_more }`. `GLEntry` = `{ id, company_id, voucher_id, voucher_type, voucher_no, posting_date, period_id, account_id, party_type, party_id, debit, credit, is_reversal, created_at }`. LuÃ´n `WHERE tenant_id=? AND company_id=?`.

> **Route hiá»‡n cÃ³** dÃ¹ng `/general-ledger` + query `account_id/from_date/to_date`. Canonical má»›i lÃ  `/gl` vá»›i `from/to`; giá»¯ `/general-ledger` lÃ m **alias tÆ°Æ¡ng thÃ­ch** (cÃ¹ng handler).

### 6.2 `GET /trial-balance`
- **Query:** `from?`/`to?` (khoáº£ng phÃ¡t sinh), `as_of?` (sá»‘ dÆ° Ä‘áº¿n ngÃ y), `fiscal_year_id?`, `include_zero?` (default false).
- **Response `data`:** dáº¡ng `{ from_date, to_date, columns, rows, summary }` (xem [Â§11](#11-vÃ­-dá»¥-json)). `summary.balanced` = `total_period_debit === total_period_credit`.

---

## 7. Period Allocation (káº¿t chuyá»ƒn lÃ£i lá»— â€” voucher `PA`)

### 7.1 `GET /period-allocation/preview` *(chief)*
- **Query:** `from`, `to` (khoáº£ng ká»³ káº¿t chuyá»ƒn). Server tá»•ng há»£p GL: TK Ä‘áº§u 5/7 (CÃ³âˆ’Ná»£), 6/8 (Ná»£âˆ’CÃ³), **loáº¡i má»i dÃ²ng cháº¡m 911**; Ä‘Ã­ch 911/4212 theo tiá»n tá»‘, `is_group=0`, sá»‘ ngáº¯n nháº¥t.
- **Response `data`:** `{ from, to, lines: [{ description, debit_account_id, debit_account_number, credit_account_id, credit_account_number, amount, balance_before, balance_after }], summary: { total_income, total_expense, profit } }` (sá»‘ tiá»n dÃ²ng client **sá»­a Ä‘Æ°á»£c** trÆ°á»›c commit).
- `422 TARGET_ACCOUNT_NOT_FOUND` (khÃ´ng tÃ¬m 911/4212).

### 7.2 `POST /period-allocation` *(chief)*
- **Request:** `{ from, to, lines: [{ debit_account_id, credit_account_id, amount, description? }] }` (lines Ä‘Ã£ chá»‰nh; hoáº·c bá» `lines` Ä‘á»ƒ server dÃ¹ng preview). Sinh voucher `voucher_type='PA'` + **POST** (cÃ¢n Ná»£=CÃ³). Khuyáº¿n nghá»‹ `Idempotency-Key`.
- **Response:** 201 Voucher PA (posted).
- **Errors:** `409 PERIOD_ALREADY_ALLOCATED` (ká»³ chá»“ng voucher PA posted khÃ¡c); `409 PERIOD_CLOSED`/`BOOKS_CLOSED`; `422 TARGET_ACCOUNT_NOT_FOUND`; `422 VOUCHER_NOT_BALANCED`.

---

## 8. Books Closing (khÃ³a sá»• rolling-date + ká»³ + log)

### 8.1 `GET /books-closing`
- **Response `data`:** `{ company_id, closing_date, auto_close_enabled, auto_close_offset_days, updated_at }` (1 hÃ ng/company; náº¿u chÆ°a cÃ³ â†’ `closing_date: null`).

### 8.2 `POST /books-closing` â€” khÃ³a *(chief)*
- **Request:** `{ closing_date }` (ISO `YYYY-MM-DD`). **Chá»‰ dá»i tiáº¿n** â†’ `422 CLOSING_DATE_BACKWARD` náº¿u `< closing_date` hiá»‡n táº¡i. Ghi `books_closing_log(action='close', closing_date, prev_closing_date)`.

### 8.3 `POST /books-closing/unlock` â€” bá» khÃ³a *(chief)*
- **Request:** `{ closing_date, reason }` (**reason báº¯t buá»™c**). Ghi `books_closing_log(action='unlock', reason)`. `422 MISSING_REASON`.

### 8.4 `PATCH /books-closing/auto` â€” cáº¥u hÃ¬nh auto-close *(chief)*
- **Request:** `{ auto_close_enabled?, auto_close_offset_days? }`. Scheduler daily dá»i `closing_date = today âˆ’ offset_days`, ghi `action='auto_close'`.

### 8.5 `GET /books-closing/log`
- **Query:** `limit`/`offset`, `action?`. **Response:** `{ items: [{ id, action ('close'|'unlock'|'auto_close'|'close_period'|'open_period'), closing_date, period_id?, prev_closing_date?, reason?, executed_by, executed_at }] }`.

---

## 9. Opening Balance (sá»‘ dÆ° Ä‘áº§u ká»³ â€” voucher Ä‘áº·c biá»‡t)

### 9.1 `GET /opening/status`
- **Query:** `fiscal_year_id?`. **Response `data`:** `{ total_debit, total_credit, balanced, groups: [{ key ('cash'|'bank'|'receivable_131'|'payable_331'|'other'), label, status ('done'|'empty'), party_count, net_balance }] }`.

### 9.2 `POST /opening` â€” nháº­p tay *(chief/gen)*
- **Request:** `{ opening_date, remarks?, lines: [{ account_id, debit, credit, party_type?, party_id?, description? }] }`. Táº¡o voucher má»Ÿ sá»• (cá» `opening`, `voucher_type='JV'`); cÃ¢n Ná»£=CÃ³ báº¯t buá»™c Ä‘á»ƒ POST (`422 VOUCHER_NOT_BALANCED`). Tráº£ voucher (draft hoáº·c posted theo `?post=true`).

### 9.3 `POST /opening/import` â€” Excel *(chief/gen, `can_import`)*
- **Request:** `multipart/form-data` (file) **hoáº·c** `{ rows: [{ account_number, debit, credit, party_code? }] }` sau khi client map cá»™t.
- **Response:** `{ imported, errors: [{ row, code, message }], balanced }`. Validate trÆ°á»›c khi ghi; lá»—i â†’ `422 IMPORT_VALIDATION_FAILED` kÃ¨m `details.errors`.

---

## 10. Approval Rules + Reports

### 10.1 Approval rules *(ghi: tenant_admin; xem: chief/admin)*
- `GET /approval-rules?voucher_type=` â†’ `{ items: [{ id, company_id, voucher_type, level, min_amount, max_amount, required_role, sort_order }] }`.
- `POST /approval-rules` â€” `{ voucher_type, level, min_amount, max_amount?, required_role, sort_order }`.
- `PATCH /approval-rules/:id` â€” partial.
- `DELETE /approval-rules/:id` â€” hard delete cáº¥u hÃ¬nh (chÆ°a gáº¯n váº¿t duyá»‡t), else soft.

### 10.2 `GET /reports/:code` â€” report-run generic (Report Viewer)
- **`:code` âˆˆ** `TRIAL_BALANCE` Â· `GL` Â· `B01` (CÄKT) Â· `B02` (KQKD) Â· `B03` (LCTT) *(B03 = design-ref/phase sau, cÃ³ thá»ƒ tráº£ `not_available`)*.
- **Query chung:** `from?`/`to?`, `as_of?`, `account?` (náº¿u report cáº§n), `party?`, `period_id?`, `fiscal_year_id?`.
- **Response `data` (chuáº©n hÃ³a cho Report Viewer):**
```
{
  "code": "B02",
  "title": "BÃ¡o cÃ¡o káº¿t quáº£ hoáº¡t Ä‘á»™ng kinh doanh (B02-DN)",
  "columns": [ { "key": "...", "label": "...", "type": "text|currency|int|percent", "align": "left|right", "indent": 0 } ],
  "rows":    [ { "<key>": <value>, "_indent": 0, "_bold": true, "_drill": {...}? } ],
  "summary": { "label": <value>, ... },
  "meta":    { "company_id": "...", "as_of": "...", "generated_at": "..." }
}
```
- BCTC parse `FSTemplate` (doctype): `Sá»‘ dÆ° TK` (+ háº­u tá»‘ `:DU_NO`/`:DU_CO` cho TK lÆ°á»¡ng tÃ­nh 131/331), `Tá»•ng mÃ£ sá»‘`, `Nháº­p tay` (FS Manual Value doctype). **B02 loáº¡i chá»©ng tá»« cháº¡m 911.**

### 10.3 `GET /financial-statements` â€” alias tiá»‡n Ã­ch
- **Query:** `type=B01|B02|B03`, `period?`/`from?`/`to?`, `compare?` (nhiá»u ká»³). Ná»™i bá»™ gá»i cÃ¹ng engine `/reports/:code`. Tráº£ cÃ¹ng envelope `{columns, rows, summary}`.

---

## 11. VÃ­ dá»¥ JSON

### 11.1 Táº¡o chá»©ng tá»« â€” `POST /api/accounting/vouchers`
**Request**
```
POST /api/accounting/vouchers
Authorization: Bearer sess_...
X-Tenant-Code: acme
X-Company-Id: cmp_hn01
Content-Type: application/json

{
  "voucher_type": "PV",
  "posting_date": "2026-03-15",
  "party_type": "Supplier",
  "party_id": "party_vpp",
  "remarks": "Chi mua vÄƒn phÃ²ng pháº©m quÃ½ 1",
  "lines": [
    { "account_id": "acc_6428", "debit": 5000000, "credit": 0, "description": "Chi phÃ­ VPP" },
    { "account_id": "acc_1111", "debit": 0, "credit": 5000000, "description": "Chi tiá»n máº·t", "party_type": "Supplier", "party_id": "party_vpp" }
  ]
}
```
**Response 201**
```
{
  "ok": true,
  "data": {
    "id": "vch_01HZ...",
    "company_id": "cmp_hn01",
    "voucher_type": "PV",
    "voucher_no": null,
    "status": "draft",
    "posting_date": "2026-03-15",
    "fiscal_year_id": null,
    "period_id": null,
    "party_type": "Supplier",
    "party_id": "party_vpp",
    "total_debit": 5000000,
    "total_credit": 5000000,
    "amount_in_words": null,
    "remarks": "Chi mua vÄƒn phÃ²ng pháº©m quÃ½ 1",
    "created_by": "usr_09",
    "created_at": "2026-03-15T04:02:11Z",
    "updated_at": "2026-03-15T04:02:11Z",
    "lines": [
      { "id": "vln_1", "account_id": "acc_6428", "debit": 5000000, "credit": 0, "description": "Chi phÃ­ VPP", "party_type": null, "party_id": null, "line_no": 1 },
      { "id": "vln_2", "account_id": "acc_1111", "debit": 0, "credit": 5000000, "description": "Chi tiá»n máº·t", "party_type": "Supplier", "party_id": "party_vpp", "line_no": 2 }
    ]
  },
  "request_id": "req_a1b2"
}
```

### 11.2 Ghi sá»• â€” `POST /api/accounting/vouchers/vch_01HZ.../post`
**Request** (body rá»—ng, khuyáº¿n nghá»‹ header idempotency)
```
POST /api/accounting/vouchers/vch_01HZ.../post
Authorization: Bearer sess_...
X-Tenant-Code: acme
X-Company-Id: cmp_hn01
Idempotency-Key: 7c9e-...
```
**Response 200**
```
{
  "ok": true,
  "data": {
    "id": "vch_01HZ...",
    "company_id": "cmp_hn01",
    "voucher_type": "PV",
    "voucher_no": "PV-2026-0001",
    "status": "posted",
    "posting_date": "2026-03-15",
    "fiscal_year_id": "fy_2026",
    "period_id": "per_2026_03",
    "total_debit": 5000000,
    "total_credit": 5000000,
    "amount_in_words": "NÄƒm triá»‡u Ä‘á»“ng cháºµn",
    "posted_by": "usr_09",
    "posted_at": "2026-03-15T04:05:40Z",
    "gl_entries": [
      { "id": "gl_1", "account_id": "acc_6428", "debit": 5000000, "credit": 0, "period_id": "per_2026_03", "is_reversal": 0, "voucher_no": "PV-2026-0001" },
      { "id": "gl_2", "account_id": "acc_1111", "debit": 0, "credit": 5000000, "period_id": "per_2026_03", "is_reversal": 0, "voucher_no": "PV-2026-0001" }
    ]
  },
  "request_id": "req_c3d4"
}
```
**VÃ­ dá»¥ lá»—i (chÆ°a cÃ¢n)** â€” 422
```
{ "ok": false, "error": { "code": "VOUCHER_NOT_BALANCED", "message": "Tá»•ng Ná»£ (5000000) khÃ¡c tá»•ng CÃ³ (4900000).", "details": { "total_debit": 5000000, "total_credit": 4900000 } }, "request_id": "req_c3d4" }
```
**VÃ­ dá»¥ lá»—i (ká»³ Ä‘Ã£ Ä‘Ã³ng)** â€” 409
```
{ "ok": false, "error": { "code": "PERIOD_CLOSED", "message": "Ká»³ 03/2026 Ä‘Ã£ khÃ³a, khÃ´ng thá»ƒ ghi sá»•.", "details": { "period_id": "per_2026_03" } }, "request_id": "req_c3d4" }
```

### 11.3 Duyá»‡t 1 cáº¥p â€” `POST /api/accounting/vouchers/:id/approve`
**Request** `{ "note": "OK chi" }` â†’ **200** `{ "ok": true, "data": { "id": "...", "status": "approved", "approvals": [ { "level": 1, "approver_role": "general_accountant", "action": "approve", "acted_at": "..." }, { "level": 2, "approver_role": "chief_accountant", "action": "approve", "acted_at": "..." } ] }, "request_id": "..." }`

### 11.4 Trial balance â€” `GET /api/accounting/trial-balance?from=2026-01-01&to=2026-03-31`
**Response 200**
```
{
  "ok": true,
  "data": {
    "from_date": "2026-01-01",
    "to_date": "2026-03-31",
    "columns": [
      { "key": "account_number", "label": "Sá»‘ hiá»‡u", "type": "text", "align": "left" },
      { "key": "account_name",   "label": "TÃªn tÃ i khoáº£n", "type": "text", "align": "left" },
      { "key": "opening_debit",  "label": "DÆ° Ä‘áº§u Ná»£", "type": "currency", "align": "right" },
      { "key": "opening_credit", "label": "DÆ° Ä‘áº§u CÃ³", "type": "currency", "align": "right" },
      { "key": "period_debit",   "label": "PS Ná»£", "type": "currency", "align": "right" },
      { "key": "period_credit",  "label": "PS CÃ³", "type": "currency", "align": "right" },
      { "key": "closing_debit",  "label": "DÆ° cuá»‘i Ná»£", "type": "currency", "align": "right" },
      { "key": "closing_credit", "label": "DÆ° cuá»‘i CÃ³", "type": "currency", "align": "right" }
    ],
    "rows": [
      { "account_id": "acc_1111", "account_number": "1111", "account_name": "Tiá»n máº·t VND", "opening_debit": 100000000, "opening_credit": 0, "period_debit": 20000000, "period_credit": 25000000, "closing_debit": 95000000, "closing_credit": 0 },
      { "account_id": "acc_6428", "account_number": "6428", "account_name": "Chi phÃ­ quáº£n lÃ½ khÃ¡c", "opening_debit": 0, "opening_credit": 0, "period_debit": 5000000, "period_credit": 0, "closing_debit": 5000000, "closing_credit": 0 }
    ],
    "summary": { "total_period_debit": 25000000, "total_period_credit": 25000000, "balanced": true }
  },
  "request_id": "req_e5f6"
}
```

---

## 12. Danh má»¥c mÃ£ lá»—i (envelope `error.code`)

| HTTP | code | Khi nÃ o |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Zod parse fail (kÃ¨m `details`) |
| 400 | `X_TENANT_CODE_REQUIRED` / `X_COMPANY_ID_REQUIRED` / `BAD_REQUEST` | Thiáº¿u header/thÃ¢n sai |
| 401 | `UNAUTHENTICATED` / `SESSION_EXPIRED` | Thiáº¿u/háº¿t phiÃªn |
| 403 | `PERMISSION_DENIED` | RBAC deny (kÃ¨m audit `permission_denied`) |
| 403 | `COMPANY_FORBIDDEN` | `X-Company-Id` ngoÃ i `user_companies` |
| 403 | `APPROVAL_ROLE_MISMATCH` | Duyá»‡t sai cáº¥p/khÃ´ng Ä‘á»§ vai trÃ² |
| 403 | `CANCEL_LIMIT_EXCEEDED` | gen há»§y voucher vÆ°á»£t háº¡n má»©c (cáº§n chief) |
| 404 | `TENANT_NOT_FOUND` / `COMPANY_NOT_FOUND` / `VOUCHER_NOT_FOUND` / `ACCOUNT_NOT_FOUND`* | NgoÃ i tenant/khÃ´ng tá»“n táº¡i |
| 409 | `UNIQUE_CONFLICT` | TrÃ¹ng UNIQUE (company/code, voucher_no, seq, periodâ€¦) |
| 409 | `VOUCHER_ALREADY_POSTED` / `VOUCHER_NOT_POSTED` / `VOUCHER_NOT_DRAFT` / `NOT_PENDING` | Sai transition tráº¡ng thÃ¡i |
| 409 | `PERIOD_CLOSED` / `FISCAL_YEAR_CLOSED` / `BOOKS_CLOSED` | Vi pháº¡m khÃ³a sá»•/ká»³ |
| 409 | `CLOSING_DATE_BACKWARD` | KhÃ³a sá»• lÃ¹i ngÃ y (khÃ´ng pháº£i unlock) |
| 409 | `PERIOD_ALREADY_ALLOCATED` | Ká»³ Ä‘Ã£ káº¿t chuyá»ƒn |
| 409 | `ACCOUNT_HAS_GL` / `ACCOUNT_IN_USE` / `COMPANY_IN_USE` / `PERIOD_ALREADY_CLOSED` | Sá»­a/xÃ³a cÃ¡i Ä‘Ã£ dÃ¹ng |
| 422 | `VOUCHER_NOT_BALANCED` | Ná»£ â‰  CÃ³ hoáº·c tá»•ng â‰¤ 0 khi post |
| 422 | `APPROVAL_REQUIRED` | Post khi chÆ°a `approved` (tá»›i ngÆ°á»¡ng) |
| 422 | `FISCAL_YEAR_NOT_FOUND` / `PERIOD_NOT_FOUND` | KhÃ´ng cÃ³ FY/ká»³ chá»©a `posting_date` |
| 422 | `TARGET_ACCOUNT_NOT_FOUND` | Káº¿t chuyá»ƒn khÃ´ng tÃ¬m 911/4212 |
| 422 | `ACCOUNT_NOT_FOUND`* / `ACCOUNT_INACTIVE` / `ACCOUNT_IS_GROUP` | Validate line lÃºc create/post |
| 422 | `MISSING_REASON` | Thiáº¿u `reason`/`note`/`cancel_reason` báº¯t buá»™c |
| 422 | `IMPORT_VALIDATION_FAILED` | Import sá»‘ dÆ° Ä‘áº§u ká»³ lá»—i (kÃ¨m `details.errors`) |

> *`ACCOUNT_NOT_FOUND`: khi tra cá»©u 1 TK trá»±c tiáº¿p = **404**; khi validate 1 dÃ²ng háº¡ch toÃ¡n lÃºc create/post = **422** (dá»¯ liá»‡u ngÆ°á»i dÃ¹ng nháº­p sai), theo phÃ¢n loáº¡i luá»“ng BRD 5.1.

---

## 13. Ghi chÃº build (internal / non-HTTP)

- **`accounting_sequences`**: KHÃ”NG endpoint mutate. Cáº¥p sá»‘ trong transaction POST: `UPDATE accounting_sequences SET next_no=next_no+1 WHERE company_id=? AND voucher_type=? AND year=? RETURNING next_no` (upsert `next_no=1` náº¿u chÆ°a cÃ³). Format `{TYPE}-{YYYY}-{seq:04}`.
- **Atomicity (Ná»¢ 2)**: `POST /vouchers` (header+lines), `/post` (cáº¥p sá»‘+N GL+update header), `/cancel` (N GL Ä‘áº£o+update header), `/period-allocation` (voucher+lines+GL) â€” má»—i cÃ¡i lÃ  **1 D1 batch**.
- **Tiá»n INTEGER (Ná»¢ 1)**: táº¥t cáº£ field tiá»n request/response lÃ  sá»‘ nguyÃªn Ä‘á»“ng; so cÃ¢n báº±ng `===`.
- **Cancel (Ná»¢ 3)**: sinh GL `is_reversal=1`, giá»¯ GL gá»‘c.
- **fiscal_year_id (Ná»¢ 4)**: set `= fy.id` (khÃ´ng Ä‘á»c `data_json.id`).
- **Audit**: má»i post/cancel/close/unlock/approve/reject ghi audit append-only before/after (`audit.service`).

---

# Thiáº¿t káº¿ Service/Engine â€” Accounting Core

> Nguá»“n canonical schema: `docs/program/43_ACCOUNTING_CORE_DATA_MODEL.md`. Quy táº¯c báº¥t biáº¿n: `docs/program/42_BRD_ACCOUNTING_CORE.md` Má»¥c 2B. Engine gá»‘c cáº§n vÃ¡: `saas-core-api/src/services/accounting.service.ts` + `repositories/accounting.repo.ts`.
> Tiá»n = **INTEGER Ä‘á»“ng VND**. Táº¥t cáº£ tÃªn báº£ng/cá»™t/enum dÆ°á»›i Ä‘Ã¢y dÃ¹ng ÄÃšNG file 43. Pseudo-code minh hoáº¡ luá»“ng, khÃ´ng pháº£i code tháº­t.

## 0. Bá»‘ cá»¥c file service (Ä‘á» xuáº¥t)

```
saas-core-api/src/services/accounting/
  guards.service.ts        # resolveCompany, resolveFiscalYear, resolvePeriod, assertNotLocked, assertPeriodOpen
  posting.service.ts       # postVoucherService (POSTING ENGINE, D1 batch)
  sequence.service.ts      # allocateVoucherNo (atomic + CAS + retry)
  cancel.service.ts        # cancelVoucherService (GL Ä‘áº£o), reverseVoucherService (REV)
  approval.service.ts      # resolveApprovalChain, submitVoucher, approveVoucher, rejectVoucher
  period.service.ts        # closePeriod / openPeriod (accounting_periods)
  closing.service.ts       # setBooksClosing / unlockBooks / autoCloseScheduler (rolling-date)
  allocation.service.ts    # káº¿t chuyá»ƒn PA: 5/7â†’911, 6/8â†’911, 911â†’4212
  reports.service.ts       # getTrialBalance, getGeneralLedger, sá»‘ dÆ° suy diá»…n tá»« GL
  voucher.service.ts       # createDraft, updateDraftVoucherService (sá»­a nhÃ¡p â€” Ná»¢ 5)
repositories/accounting.repo.ts   # thÃªm buildXxxStmt() tráº£ D1PreparedStatement cho batch
```

**NguyÃªn táº¯c chung má»i service:** nháº­n `ctx = { db, tenantId, companyId, actorUserId, roles[], requestId }`. `companyId` do middleware `resolveCompany(X-Company-Id)` set (verify user thuá»™c `user_companies`, else `403 COMPANY_FORBIDDEN`). Má»i cÃ¢u lá»‡nh SQL Ä‘á»c/ghi ledger PHáº¢I cÃ³ `WHERE tenant_id=? AND company_id=?` (báº¥t biáº¿n 11 + 13). Deny-by-default RBAC á»Ÿ route (`requirePermission`), service tin `ctx` Ä‘Ã£ qua guard nhÆ°ng váº«n kiá»ƒm business-rule.

---

## 1. POSTING ENGINE â€” `postVoucherService` (vÃ¡ Ná»¢ 1 + Ná»¢ 2 + Ná»¢ 4)

**VÃ o:** `voucherId`. **Ra:** voucher Ä‘Ã£ `posted` cÃ³ `voucher_no`, `period_id`, `fiscal_year_id`, `amount_in_words`.
**Whitelist tráº¡ng thÃ¡i:** chá»‰ POST Ä‘Æ°á»£c tá»« `draft` (khi voucher dÆ°á»›i ngÆ°á»¡ng duyá»‡t) hoáº·c `approved` (Ä‘Ã£ Ä‘á»§ cáº¥p duyá»‡t). NgÆ°á»£c láº¡i `422 APPROVAL_REQUIRED` / `409 VOUCHER_ALREADY_POSTED`.

### 1.1 Luá»“ng (pháº§n READ â€” ngoÃ i batch, chá»‰ Ä‘á»c + validate)

```
postVoucherService(ctx, voucherId):
  vch = repo.getVoucherById(db, tenantId, companyId, voucherId)   # +companyId vÃ o WHERE
  if !vch: 404 VOUCHER_NOT_FOUND

  # (a) whitelist tráº¡ng thÃ¡i + cá»•ng duyá»‡t
  if vch.status == 'pending_approval': 422 APPROVAL_REQUIRED
  if vch.status not in ('draft','approved'):
      409 VOUCHER_ALREADY_POSTED
  # náº¿u voucher tá»›i ngÆ°á»¡ng (cÃ³ approval_rules khá»›p) mÃ  status='draft' â†’ chÆ°a duyá»‡t
  if vch.status == 'draft' and approvalRequired(ctx, vch):   # xem Â§4
      422 APPROVAL_REQUIRED

  lines = repo.getVoucherLines(db, tenantId, voucherId)
  if lines.length == 0: 422 VOUCHER_NOT_BALANCED   # khÃ´ng cÃ³ dÃ²ng = khÃ´ng cÃ¢n

  # (b) CÃ‚N Ná»¢=CÃ“ trÃªn INTEGER (Ná»¢ 1) â€” khÃ´ng dÃ¹ng float, so tuyá»‡t Ä‘á»‘i
  totalDebit = Î£ line.debit        # Ä‘á»u INTEGER Ä‘á»“ng
  totalCredit = Î£ line.credit
  if totalDebit !== totalCredit OR totalDebit <= 0:
      422 VOUCHER_NOT_BALANCED

  # (b2) cháº·n TK group / inactive / khÃ¡c company (báº¥t biáº¿n 5)
  for line in lines:
      acc = repo.getAccountById(db, tenantId, companyId, line.account_id)
      if !acc or acc.deleted_at: 422 ACCOUNT_NOT_FOUND
      if acc.company_id != companyId: 403 COMPANY_FORBIDDEN
      if acc.is_group == 1: 422 ACCOUNT_IS_GROUP
      if acc.status == 'inactive': 422 ACCOUNT_INACTIVE

  # (c) NIÃŠN Äá»˜ (Ná»¢ 4 â€” dÃ¹ng fy.id tháº­t, KHÃ”NG JSON.parse(data_json).id)
  fy = resolveFiscalYear(ctx, vch.posting_date)     # xem Â§5-guards
  #   â†’ 422 FISCAL_YEAR_NOT_FOUND náº¿u khÃ´ng ká»³ nÃ o phá»§ posting_date
  #   â†’ 409 FISCAL_YEAR_CLOSED náº¿u fy.status=='closed'

  # (d) Ká»² Káº¾ TOÃN â€” suy period_id tá»« (companyId, posting_date)
  period = resolvePeriod(ctx, vch.posting_date)      # accounting_periods
  #   â†’ 422 PERIOD_NOT_FOUND náº¿u khÃ´ng cÃ³ ká»³ phá»§ ngÃ y
  #   â†’ 409 PERIOD_CLOSED náº¿u period.status=='closed'

  # (e) KHÃ“A Sá»” rolling-date
  assertNotLocked(ctx, vch.posting_date)             # books_closing
  #   â†’ 409 BOOKS_CLOSED náº¿u posting_date <= closing_date

  # (f) Cáº¤P Sá» atomic + (g) sinh GL + (h) update header  â†’ Táº¤T Cáº¢ trong 1 batch
  return postAtomic(ctx, vch, lines, fy, period)     # Â§1.2
```

### 1.2 Luá»“ng (pháº§n WRITE â€” nguyÃªn tá»­ D1 batch, vÃ¡ Ná»¢ 2)

D1 batch cháº¡y nhÆ° 1 transaction (all-or-nothing). **Chá»‘t ká»¹ thuáº­t quan trá»ng:** trong 1 `db.batch([...])` cÃ¡c statement Ä‘Æ°á»£c chuáº©n bá»‹ TRÆ¯á»šC khi cháº¡y â†’ **khÃ´ng thá»ƒ láº¥y `RETURNING next_no` cá»§a statement nÃ y Ä‘á»ƒ nhá»“i vÃ o statement sau**. VÃ¬ váº­y cáº¥p sá»‘ dÃ¹ng máº«u **pre-read + compare-and-swap (CAS) + hÃ ng rÃ o UNIQUE + retry** (chi tiáº¿t Â§2), rá»“i má»›i dá»±ng nguyÃªn batch vá»›i `voucher_no` Ä‘Ã£ biáº¿t:

```
postAtomic(ctx, vch, lines, fy, period):
  now = sqliteNow()
  year = vch.posting_date.slice(0,4)                 # 'YYYY'

  RETRY up to N láº§n (chá»‘ng concurrent):
    expected, nextNo = reserveSeqRead(ctx, vch.voucher_type, year)   # Ä‘á»c next_no hiá»‡n táº¡i
    voucherNo = `${vch.voucher_type}-${year}-${pad4(nextNo)}`        # vd JV-2026-0001
    words = amountInWords(vch.total_debit)                            # sinh 'báº±ng chá»¯' lÃºc POST

    stmts = []
    # (f) CAS cáº¥p sá»‘: chá»‰ tÄƒng náº¿u next_no váº«n == expected
    stmts.push( repo.buildSeqCAS(companyId, vch.voucher_type, year, expected) )
        # UPDATE accounting_sequences SET next_no = next_no + 1
        #  WHERE company_id=? AND voucher_type=? AND year=? AND next_no=?

    # (g) sinh GL tá»«ng line â€” gáº¯n company_id + period_id, is_reversal=0 (báº¥t biáº¿n 4: chá»‰ sinh khi POST)
    for line in lines:
      stmts.push( repo.buildInsertGL({
        id: newId('gle'), tenant_id, company_id: companyId,
        voucher_id: vch.id, voucher_type: vch.voucher_type, voucher_no: voucherNo,
        posting_date: vch.posting_date, period_id: period.id,
        account_id: line.account_id, party_type: line.party_type, party_id: line.party_id,
        debit: line.debit, credit: line.credit, is_reversal: 0, created_at: now }) )

    # (h) update header â†’ posted (Ná»¢ 4: fiscal_year_id = fy.id)
    stmts.push( repo.buildUpdateVoucher(vch.id, {
        status: 'posted', voucher_no: voucherNo,
        fiscal_year_id: fy.id, period_id: period.id,
        total_debit, total_credit, amount_in_words: words,
        posted_by: actorUserId, posted_at: now }) )

    result = await db.batch(stmts)                    # nguyÃªn tá»­
    if result[0].meta.changes == 0:                   # CAS thua â†’ cÃ³ ngÆ°á»i cáº¥p sá»‘ trÆ°á»›c
        continue RETRY                                # Ä‘á»c láº¡i next_no
    break
  catch UNIQUE_CONSTRAINT(company_id,voucher_type,voucher_no):
        continue RETRY                                # hÃ ng rÃ o cuá»‘i: sá»‘ phiáº¿u Ä‘á»¥ng â†’ thá»­ láº¡i

  logAudit('voucher.posted', before=vch, after=updated)   # báº¥t biáº¿n 10
  return updated
```

**Äiá»ƒm chá»‘t báº¥t biáº¿n Ä‘Ã£ thoáº£:** cÃ¢n integer tuyá»‡t Ä‘á»‘i (2B.1/6), GL chá»‰ sinh khi POST qua service (2B.4), cháº·n TK group/inactive (2B.5), ghi sá»• theo ká»³ + company (2B.13/14), cáº£ (f)(g)(h) trong 1 batch (2B.12), sá»‘ phiáº¿u atomic (2B.7). **Náº¿u máº¥t máº¡ng giá»¯a chá»«ng â†’ batch rollback â†’ voucher váº«n `draft/approved`, 0 GL rÃ¡c** (Má»¥c 2A "0 dÃ²ng GL má»“ cÃ´i").

---

## 2. SEQUENCE ENGINE â€” `allocateVoucherNo` (vÃ¡ Ná»¢ 5, chá»‘ng trÃ¹ng concurrent)

Báº£ng `accounting_sequences` PK `(company_id, voucher_type, year)`, cá»™t `next_no INTEGER DEFAULT 1`. Format `{TYPE}-{YYYY}-{NNNN}`, **reset theo nÄƒm** (Q3).

```
reserveSeqRead(ctx, voucherType, year):
  # Ä‘áº£m báº£o hÃ ng tá»“n táº¡i (idempotent) â€” cháº¡y ngoÃ i batch, an toÃ n
  repo.ensureSeqRow(companyId, tenantId, voucherType, year)
     # INSERT INTO accounting_sequences(tenant_id,company_id,voucher_type,year,next_no)
     #   VALUES(?,?,?,?,1) ON CONFLICT(company_id,voucher_type,year) DO NOTHING
  row = repo.getSeqRow(companyId, voucherType, year)
  return { expected: row.next_no, nextNo: row.next_no }
```

**VÃ¬ sao khÃ´ng dÃ¹ng `UPDATE ... RETURNING` Ä‘Æ¡n thuáº§n trong batch:** batch khÃ´ng truyá»n Ä‘Æ°á»£c giÃ¡ trá»‹ RETURNING sang cÃ¢u INSERT GL cÃ¹ng batch. NÃªn tÃ¡ch 2 lá»›p báº£o vá»‡:

1. **CAS trong batch** â€” `UPDATE ... SET next_no=next_no+1 WHERE ... AND next_no=expected`. Náº¿u 2 request Ä‘á»c cÃ¹ng `expected`, chá»‰ 1 batch lÃ m `changes=1`, cÃ¡i kia `changes=0` â†’ retry (Ä‘á»c láº¡i `next_no` má»›i).
2. **HÃ ng rÃ o UNIQUE** â€” `UNIQUE(company_id, voucher_type, voucher_no)`: ká»ƒ cáº£ CAS lá»t khe, sá»‘ phiáº¿u trÃ¹ng váº«n bá»‹ DB cháº·n â†’ batch rollback â†’ retry.

â†’ **Sá»‘ phiáº¿u liÃªn tá»¥c, khÃ´ng trÃ¹ng, khÃ´ng há»Ÿ** khi nhiá»u ngÆ°á»i POST Ä‘á»“ng thá»i. KhÃ´ng cáº¥p sá»‘ á»Ÿ `draft` (chá»‰ cáº¥p lÃºc POST) nÃªn huá»· nhÃ¡p khÃ´ng Ä‘á»ƒ láº¡i lá»— sá»‘.

---

## 3. CANCEL â€” `cancelVoucherService` (vÃ¡ Ná»¢ 3, KHÃ”NG hard-delete GL)

Báº¥t biáº¿n 3: chá»©ng tá»« posted báº¥t biáº¿n; sá»­a sai chá»‰ báº±ng **cancel** (GL Ä‘áº£o dáº¥u) hoáº·c **reversal** (voucher REV). `cancel_reason` báº¯t buá»™c.

```
cancelVoucherService(ctx, voucherId, cancelReason):
  vch = repo.getVoucherById(db, tenantId, companyId, voucherId)
  if !vch: 404 VOUCHER_NOT_FOUND
  if vch.status != 'posted': 409 VOUCHER_NOT_POSTED
  if !cancelReason: 422 CANCEL_REASON_REQUIRED

  # guard khÃ³a sá»• nhÆ° POST (khÃ´ng cho há»§y trong ká»³ Ä‘Ã£ Ä‘Ã³ng / Ä‘Ã£ khÃ³a)
  period = resolvePeriod(ctx, vch.posting_date)
  if period.status == 'closed': 409 PERIOD_CLOSED
  assertNotLocked(ctx, vch.posting_date)              # 409 BOOKS_CLOSED

  glOrig = repo.getGLByVoucher(db, tenantId, companyId, voucherId)   # dÃ²ng gá»‘c is_reversal=0
  now = sqliteNow()

  stmts = []
  # sinh GL Äáº¢O: hoÃ¡n Ná»£â†”CÃ³, is_reversal=1, cÃ¹ng company_id/period_id, giá»¯ voucher_no gá»‘c (trace)
  for g in glOrig:
    stmts.push( repo.buildInsertGL({
       id: newId('gle'), tenant_id, company_id: companyId,
       voucher_id: voucherId, voucher_type: vch.voucher_type, voucher_no: vch.voucher_no,
       posting_date: vch.posting_date, period_id: g.period_id,
       account_id: g.account_id, party_type: g.party_type, party_id: g.party_id,
       debit: g.credit, credit: g.debit,        # â† Äáº¢O
       is_reversal: 1, created_at: now }) )
  stmts.push( repo.buildUpdateVoucher(voucherId, {
       status: 'cancelled', cancel_reason: cancelReason,
       cancelled_by: actorUserId, cancelled_at: now }) )

  await db.batch(stmts)                          # nguyÃªn tá»­
  logAudit('voucher.cancelled', before=vch, after=updated)
  return updated
```

Sá»‘ dÆ° TK sau cancel = `SUM(debit-credit)` trÃªn toÃ n bá»™ GL (gá»‘c + Ä‘áº£o) tá»± triá»‡t tiÃªu vá» 0 pháº§n bÃºt toÃ¡n nÃ y, **giá»¯ nguyÃªn audit** (khÃ´ng máº¥t dáº¥u â€” vÃ¡ bug hard-delete `deleteGLEntriesForVoucher`).

**Reversal (REV):** táº¡o voucher má»›i `voucher_type='REV'`, `reversal_of=<id gá»‘c>`, lines Ä‘áº£o Ná»£/CÃ³, rá»“i `postVoucherService` bÃ¬nh thÆ°á»ng (cáº¥p sá»‘ REV riÃªng). DÃ¹ng khi cáº§n chá»©ng tá»« Ä‘áº£o Ä‘á»™c láº­p thay vÃ¬ Ä‘Ã³ng dáº¥u cancel.

---

## 4. APPROVAL WORKFLOW â€” `approval.service.ts` (Q4)

Tráº¡ng thÃ¡i: `draft â†’ pending_approval â†’ approved â†’ posted`; reject â†’ `draft`. Cáº¥u hÃ¬nh báº­c thang á»Ÿ `approval_rules`, váº¿t á»Ÿ `voucher_approvals` (append-only).

### 4.1 XÃ¡c Ä‘á»‹nh chuá»—i cáº¥p cáº§n duyá»‡t

```
resolveApprovalChain(ctx, voucherType, amount):     # amount = total_debit (INTEGER)
  rules = repo.listApprovalRules(companyId, voucherType)   # ORDER BY sort_order
  chain = rules.filter(r => amount >= r.min_amount AND (r.max_amount IS NULL OR amount <= r.max_amount))
                .sortBy(sort_order)
  return chain          # vd [ {level:1, required_role:'general_accountant'},
                        #      {level:2, required_role:'chief_accountant'} ]

approvalRequired(ctx, vch):
  return resolveApprovalChain(ctx, vch.voucher_type, vch.total_debit).length > 0
```

### 4.2 Submit (Gá»­i duyá»‡t) â€” B2b cá»§a luá»“ng 5.1

```
submitVoucher(ctx, voucherId):
  vch = getVoucherById(...); assert status=='draft'
  chain = resolveApprovalChain(ctx, vch.voucher_type, vch.total_debit)
  if chain.length == 0:
      # dÆ°á»›i ngÆ°á»¡ng â†’ khÃ´ng cáº§n duyá»‡t, giá»¯ 'draft' Ä‘á»ƒ POST tháº³ng
      return { requiresApproval: false }
  updateVoucher(voucherId, { status: 'pending_approval' })
  logAudit('voucher.submitted'); return { requiresApproval: true, chain }
```

### 4.3 Approve tá»«ng cáº¥p

```
approveVoucher(ctx, voucherId, note?):
  vch = getVoucherById(...)
  if vch.status != 'pending_approval': 409 NOT_PENDING
  chain = resolveApprovalChain(ctx, vch.voucher_type, vch.total_debit)
  done  = repo.listApprovals(voucherId).filter(a=>a.action=='approve')  # Ä‘Ã£ approve
  currentLevel = chain[done.length]                # cáº¥p káº¿ tiáº¿p cáº§n duyá»‡t
  if !currentLevel: 409 ALREADY_APPROVED           # idempotent
  if currentLevel.required_role not in ctx.roles:  # Ä‘Ãºng vai trÃ² cá»§a cáº¥p hiá»‡n hÃ nh
      403 WRONG_APPROVAL_ROLE

  repo.insertApproval({ id:newId('vap'), voucher_id, company_id, level:currentLevel.level,
     approver_role: currentLevel.required_role, approver_user_id: actorUserId,
     action:'approve', acted_at: now, note })      # append-only

  if done.length + 1 == chain.length:              # cáº¥p CUá»I approve
      updateVoucher(voucherId, { status:'approved' })   # sáºµn sÃ ng POST (Â§1)
  logAudit('voucher.approved')
```

### 4.4 Reject

```
rejectVoucher(ctx, voucherId, note):    # note Báº®T BUá»˜C
  assert vch.status=='pending_approval'; if !note: 422 NOTE_REQUIRED
  # Ä‘Ãºng vai trÃ² cá»§a cáº¥p hiá»‡n hÃ nh (giá»‘ng approve)
  repo.insertApproval({ ...level hiá»‡n hÃ nh, action:'reject', note })
  updateVoucher(voucherId, { status:'draft' })     # quay láº¡i sá»­a/gá»­i láº¡i
  logAudit('voucher.rejected')
```

> Cá»•ng ná»‘i vá»›i POST: `postVoucherService` (Â§1, bÆ°á»›c a) cháº·n náº¿u voucher tá»›i ngÆ°á»¡ng mÃ  chÆ°a `approved` â†’ `422 APPROVAL_REQUIRED`. User kiÃªm nhiá»u role â†’ `ctx.roles` lÃ  há»£p (union), khá»›p `required_role` báº¥t ká»³ cáº¥p.

---

## 5. GUARDS + PERIOD/CLOSING + Káº¾T CHUYá»‚N

### 5.1 Guards (`guards.service.ts`) â€” vÃ¡ Ná»¢ 4

```
resolveFiscalYear(ctx, postingDate):
  fys = dataRepo.listDocuments(db, tenantId, 'FiscalYear', {...})     # doctype
  for fy in fys:
     d = JSON.parse(fy.data_json)
     if d.company_id == companyId AND postingDate in [d.start_date, d.end_date]:
        if d.status == 'closed': 409 FISCAL_YEAR_CLOSED
        return { id: fy.id, ...d }        # â† DÃ™NG fy.id (doctype row id), KHÃ”NG d.id (Ná»¢ 4)
  422 FISCAL_YEAR_NOT_FOUND

resolvePeriod(ctx, postingDate):          # báº£ng cá»©ng accounting_periods
  p = repo.getPeriodCovering(companyId, postingDate)   # start_date<=date<=end_date
  if !p: 422 PERIOD_NOT_FOUND
  if p.status == 'closed': 409 PERIOD_CLOSED
  return p

assertNotLocked(ctx, postingDate):        # books_closing (1 hÃ ng/company)
  bc = repo.getBooksClosing(companyId)
  if bc AND bc.closing_date AND postingDate <= bc.closing_date: 409 BOOKS_CLOSED
```

### 5.2 ÄÃ³ng / má»Ÿ ká»³ (`period.service.ts`)

```
closePeriod(ctx, periodId):               # actor chief_accountant
  p = getPeriodById(companyId, periodId); assert p.status=='open'
  updatePeriod(periodId, { status:'closed', closed_at:now, closed_by:actorUserId })
  insertClosingLog({ company_id, action:'close_period', period_id, closing_date:p.end_date,
                     executed_by:actorUserId, executed_at:now })   # append-only
  logAudit('period.closed')

openPeriod(ctx, periodId, reason):        # reason Báº®T BUá»˜C
  if !reason: 422 REASON_REQUIRED
  updatePeriod(periodId, { status:'open', closed_at:null, closed_by:null })
  insertClosingLog({ action:'open_period', period_id, reason, ... })
  logAudit('period.reopened')
```

### 5.3 KhÃ³a sá»• rolling-date (`closing.service.ts`)

```
setBooksClosing(ctx, newDate):            # chá»‰ dá»i TIáº¾N
  bc = getBooksClosing(companyId)
  if bc.closing_date AND newDate < bc.closing_date: 422 CLOSING_DATE_BACKWARD
  upsertBooksClosing(companyId, { closing_date:newDate, updated_at:now })
  insertClosingLog({ action:'close', closing_date:newDate, prev_closing_date:bc?.closing_date, executed_by, executed_at })
  logAudit('books.closed')

unlockBooks(ctx, newDate, reason):        # bá» khÃ³a/ lÃ¹i ngÃ y â†’ reason Báº®T BUá»˜C
  if !reason: 422 REASON_REQUIRED
  upsertBooksClosing(companyId, { closing_date:newDate })
  insertClosingLog({ action:'unlock', closing_date:newDate, prev_closing_date, reason, ... })

autoCloseScheduler():                     # Cron daily, náº¿u auto_close_enabled=1
  for each company with auto_close_enabled:
     target = today(Asia/Ho_Chi_Minh) - auto_close_offset_days
     if target > bc.closing_date:          # chá»‰ dá»i tiáº¿n, idempotent
        upsertBooksClosing; insertClosingLog({ action:'auto_close', closing_date:target })
```

### 5.4 Káº¿t chuyá»ƒn lÃ£i lá»— PA (`allocation.service.ts`) â€” báº¥t biáº¿n 9

```
allocateProfit(ctx, fromDate, toDate):    # actor chief_accountant, voucher_type='PA'
  # cháº·n ká»³ chá»“ng: Ä‘Ã£ cÃ³ PA posted phá»§ khoáº£ng nÃ y?
  if repo.existsPostedPA(companyId, fromDate, toDate): 409 PERIOD_ALREADY_ALLOCATED

  acc911  = pickTarget(companyId, prefix='911')     # is_group=0, sá»‘ hiá»‡u ngáº¯n nháº¥t
  acc4212 = pickTarget(companyId, prefix='4212')
  if !acc911 or !acc4212: 422 TARGET_ACCOUNT_NOT_FOUND

  # B1: tá»•ng phÃ¡t sinh thuáº§n trong ká»³ tá»« GL, LOáº I TRá»ª má»i dÃ²ng thuá»™c chá»©ng tá»« cháº¡m 911
  incomeRows  = repo.turnoverByRoot(companyId, fromDate, toDate, prefixIn=['5','7'])  # net = Î£(credit-debit)
  expenseRows = repo.turnoverByRoot(companyId, fromDate, toDate, prefixIn=['6','8'])  # net = Î£(debit-credit)
      # cáº£ 2 query Ä‘á»u: AND voucher_id NOT IN (SELECT voucher_id FROM gl WHERE account cháº¡m 911)

  lines = []
  totalIncome = 0; totalExpense = 0
  for r in incomeRows  where r.net != 0:            # 5/7 â†’ Ná»£ TK / CÃ³ 911
      lines.push({ account_id:r.account_id, debit:r.net, credit:0 })
      lines.push({ account_id:acc911.id,    debit:0,     credit:r.net }); totalIncome += r.net
  for r in expenseRows where r.net != 0:            # 6/8 â†’ Ná»£ 911 / CÃ³ TK
      lines.push({ account_id:acc911.id,    debit:r.net, credit:0 })
      lines.push({ account_id:r.account_id, debit:0,     credit:r.net }); totalExpense += r.net

  profit = totalIncome - totalExpense
  if profit > 0:  lines.push Ná»£ 911 (profit) / CÃ³ 4212 (profit)   # lÃ£i
  if profit < 0:  lines.push Ná»£ 4212 (-profit) / CÃ³ 911 (-profit) # lá»—

  # B3: táº¡o voucher PA (createDraft) rá»“i postVoucherService â†’ JE cÃ¢n Ná»£=CÃ³, audit tá»«ng dÃ²ng
  vch = createDraft(ctx, { voucher_type:'PA', posting_date:toDate, remarks:`Káº¿t chuyá»ƒn ${fromDate}..${toDate}`, lines })
  return postVoucherService(ctx, vch.id)
```

> Má»—i dÃ²ng káº¿t chuyá»ƒn lÃ  1 line trong 1 voucher PA duy nháº¥t â†’ sinh JE minh báº¡ch tá»«ng dÃ²ng, cÃ¢n Ná»£=CÃ³ tá»± nhiÃªn (má»i net vÃ o 911 rá»“i 911 chá»‘t sang 4212). "Loáº¡i trá»« chá»©ng tá»« cháº¡m 911" trÃ¡nh cá»™ng trÃ¹ng phÃ¡t sinh cá»§a láº§n káº¿t chuyá»ƒn trÆ°á»›c.

---

## 6. TRIAL BALANCE + Sá» DÆ¯ SUY DIá»„N (`reports.service.ts`) â€” báº¥t biáº¿n 2

**KhÃ´ng cÃ³ cá»™t sá»‘ dÆ° tÄ©nh trÃªn `accounts`.** Má»i sá»‘ dÆ° tÃ­nh lÃºc query tá»« `general_ledger_entries`, luÃ´n kÃ¨m `company_id`.

```
getTrialBalanceService(ctx, fromDate?, toDate?):
  SELECT gl.account_id, a.account_code, a.account_name, a.root_type,
         SUM(gl.debit)  AS total_debit,      -- phÃ¡t sinh Ná»£ (gá»“m cáº£ dÃ²ng is_reversal)
         SUM(gl.credit) AS total_credit,     -- phÃ¡t sinh CÃ³
         SUM(gl.debit - gl.credit) AS balance_raw
  FROM general_ledger_entries gl JOIN accounts a ON a.id = gl.account_id
  WHERE gl.tenant_id=? AND gl.company_id=?                     -- Báº®T BUá»˜C company
    [AND gl.posting_date BETWEEN ? AND ?]
  GROUP BY gl.account_id ORDER BY a.account_code
  # TrÃ¬nh bÃ y sá»‘ dÆ° theo tÃ­nh cháº¥t TK (Ã¡p á»Ÿ táº§ng trÃ¬nh bÃ y, khÃ´ng Ä‘á»•i dá»¯ liá»‡u):
  #   root 1-2 (Asset)  : dÆ° Ná»£  = balance_raw
  #   root 3-4 (Liab/Eq): dÆ° CÃ³  = -balance_raw
  #   5/7 (Income)      : CÃ³-Ná»£  ; 6/8 (Expense): Ná»£-CÃ³ ; 9=911 trung gian
  # Kiá»ƒm báº¥t biáº¿n: Î£ total_debit == Î£ total_credit (INTEGER, tuyá»‡t Ä‘á»‘i) â€” báº±ng nhau vÃ¬ GL luÃ´n cÃ¢n.

getGeneralLedgerService(ctx, {account_id?, from_date?, to_date?, limit, offset}):
  # WHERE tenant_id=? AND company_id=? [AND account_id][AND posting_date range]
  # ORDER BY posting_date, created_at ; phÃ¢n trang server-side (X-Y/Z)
```

VÃ¬ cancel = GL Ä‘áº£o (khÃ´ng xoÃ¡), `SUM(debit-credit)` váº«n Ä‘Ãºng: dÃ²ng gá»‘c + dÃ²ng Ä‘áº£o triá»‡t tiÃªu, khÃ´ng cáº§n cá»™t `balance_effect` (Ä‘Ã£ thay báº±ng `is_reversal`).

---

## 7. Báº£n Ä‘á»“ 5 Ná»¢ Ká»¸ THUáº¬T Ä‘Æ°á»£c vÃ¡ á»Ÿ Ä‘Ã¢u

| Ná»£ | MÃ´ táº£ bug (base 0007) | VÃ¡ táº¡i |
|---|---|---|
| **Ná»¢ 1** â€” Float/REAL cho tiá»n, so `!==` sai sá»‘ | migration `0008` Ä‘á»•i `debit/credit/total_*`/GL sang **INTEGER**; **Â§1.1 bÆ°á»›c (b)** so `totalDebit === totalCredit` trÃªn integer; repo bá» default `0.0` â†’ `0` |
| **Ná»¢ 2** â€” POST khÃ´ng transaction â†’ GL rÃ¡c | **Â§1.2 `postAtomic` gÃ³i (f)+(g)+(h) vÃ o 1 `db.batch`**; `createDraft` (header+lines) cÅ©ng batch; cancel (Â§3) batch |
| **Ná»¢ 3** â€” Cancel hard-delete GL | **Â§3** sinh GL Ä‘áº£o `is_reversal=1`, giá»¯ báº£n gá»‘c + `status='cancelled'` + `cancel_reason`; **bá»** `deleteGLEntriesForVoucher` khá»i luá»“ng cancel |
| **Ná»¢ 4** â€” `fiscal_year_id` luÃ´n NULL (`JSON.parse(data_json).id`) | **Â§5.1 `resolveFiscalYear` tráº£ `fy.id`** (row id doctype), set vÃ o header á»Ÿ **Â§1.2 (h)** |
| **Ná»¢ 5** â€” Thiáº¿u auto-sá»‘ + thiáº¿u sá»­a nhÃ¡p | **Â§2 `accounting_sequences` cáº¥p sá»‘ atomic lÃºc POST**; thÃªm **`updateDraftVoucherService`** (PATCH lines, chá»‰ `status='draft'`, ghi Ä‘Ã¨ lines trong 1 batch) |

**Ghi chÃº cá»™t treo:** `cost_center_id` (lines) Ä‘á»ƒ NULLABLE chÆ°a dÃ¹ng; `balance_effect` (GL) Ä‘Ã£ thay báº±ng `is_reversal` (Ä‘á»§ cho cancel/reverse á»Ÿ core).

---

## 8. Ma tráº­n lá»—i (theo Má»¥c 6 file 42 â€” bÃ¡m Ä‘á»ƒ implement)

`403` thiáº¿u quyá»n/ngoÃ i company (COMPANY_FORBIDDEN, WRONG_APPROVAL_ROLE) Â· `404` ngoÃ i tenant (VOUCHER_NOT_FOUND) Â· `409` vi pháº¡m báº¥t biáº¿n/khÃ³a (VOUCHER_ALREADY_POSTED, VOUCHER_NOT_POSTED, PERIOD_CLOSED, BOOKS_CLOSED, FISCAL_YEAR_CLOSED, NOT_PENDING, PERIOD_ALREADY_ALLOCATED) Â· `422` dá»¯ liá»‡u sai/chÆ°a Ä‘á»§ duyá»‡t (VOUCHER_NOT_BALANCED, APPROVAL_REQUIRED, FISCAL_YEAR_NOT_FOUND, PERIOD_NOT_FOUND, TARGET_ACCOUNT_NOT_FOUND, CANCEL_REASON_REQUIRED, REASON_REQUIRED, CLOSING_DATE_BACKWARD) Â· `401` háº¿t phiÃªn.

---

## 4. Ghi chú & điểm treo tổng hợp

**Từ phần: Migration D1 0008 â€” schema Ä‘áº§y Ä‘á»§ Accounting Core**
- fiscal_years KHÃ”NG tá»“n táº¡i nhÆ° báº£ng cá»©ng á»Ÿ 0007, vÃ  canonical (nguá»“n chuáº©n) coi FiscalYear lÃ  DOCTYPE (metadata engine) chá»© khÃ´ng pháº£i báº£ng SQL. Do Ä‘Ã³ migration 0008 KHÃ”NG táº¡o/ALTER fiscal_years báº±ng SQL â€” company_id + fiscal_year_id Ä‘Æ°á»£c thÃªm á»Ÿ táº§ng doctype field (data.repo/meta_doctypes), khÃ´ng pháº£i file .sql nÃ y. ÄÃ¢y lÃ  Ä‘iá»ƒm lá»‡ch vá»›i cÃ¢u chá»¯ Ä‘á» bÃ i ('fiscal_years Ä‘Ã£ cÃ³ á»Ÿ 0007'); cáº§n ngÆ°á»i lÃ m doctype/service merge (thÃªm field company_id vÃ o FiscalYear doctype + resolve khi sinh accounting_periods).
- Chá»n DROP + CREATE thay vÃ¬ renameâ†’copyâ†’drop vÃ¬: (a) sáº£n pháº©m greenfield chá»‰ cÃ³ data test; (b) general_ledger_entries.period_id NOT NULL vÃ  accounting_periods.fiscal_year_id NOT NULL khiáº¿n dá»¯ liá»‡u ledger 0007 khÃ´ng backfill há»£p lá»‡ náº¿u khÃ´ng re-post qua service. Náº¿u cÃ³ data tháº­t cáº§n giá»¯, dÃ¹ng biáº¿n thá»ƒ data-preserving á»Ÿ Má»¥c 6 (rename + CAST(ROUND(x) AS INTEGER) + seed 1 cÃ´ng ty máº·c Ä‘á»‹nh/tenant + re-post GL).
- 0007 khai FK váº­t lÃ½ tenant_id -> tenants(id) (ngá»¥ Ã½ cÃ¹ng DB). Canonical nÃ³i tenant_id/user_id/*_by trá» PLATFORM_DB (cross-DB) vÃ  D1 Cáº¤M FK xuyÃªn database. 0008 Bá»Ž toÃ n bá»™ FK trÃªn tenant_id/user_id/created_by/posted_by, Ä‘á»ƒ TEXT NOT NULL khÃ´ng FK (validate á»Ÿ service). Cáº§n xÃ¡c nháº­n: náº¿u tenants thá»±c sá»± náº±m cÃ¹ng CUSTOMER_DB thÃ¬ cÃ³ thá»ƒ giá»¯ FK â€” hiá»‡n giáº£ Ä‘á»‹nh KHÃ”NG cÃ¹ng DB theo canonical.
- ThÃªm FK in-DB ngoÃ i pháº§n canonical khai tÆ°á»ng minh: company_id -> companies(id) trÃªn accounts/periods/sequences/vouchers/gl/approval_rules/voucher_approvals/books_closing/books_closing_log; period_id -> accounting_periods(id) trÃªn accounting_vouchers. TÄƒng toÃ n váº¹n tham chiáº¿u vÃ¬ companies/accounting_periods náº±m cÃ¹ng CUSTOMER_DB. RiÃªng user_companies.company_id KHÃ”NG Ä‘áº·t FK vÃ¬ cho phÃ©p sentinel '*' (táº¥t cáº£ cÃ´ng ty).
- UNIQUE(company_id, voucher_type, voucher_no): voucher_no = NULL á»Ÿ draft. SQLite coi má»—i NULL lÃ  distinct nÃªn nhiá»u draft cÃ¹ng (company, voucher_type) KHÃ”NG vi pháº¡m UNIQUE â€” Ä‘Ãºng Ã½ (sá»‘ phiáº¿u chá»‰ cáº¥p lÃºc POST). Cáº§n Ä‘áº£m báº£o service khÃ´ng set voucher_no='' (chuá»—i rá»—ng) vÃ¬ '' sáº½ bá»‹ coi lÃ  trÃ¹ng.
- created_at/updated_at dÃ¹ng DEFAULT strftime('%Y-%m-%dT%H:%M:%fZ','now') Ä‘á»ƒ ra ISO-8601 UTC (khÃ¡c 0007 dÃ¹ng datetime('now') ra 'YYYY-MM-DD HH:MM:SS'). Service váº«n nÃªn tá»± set ISO UTC; default chá»‰ lÃ  lÆ°á»›i an toÃ n. Náº¿u convention repo lÃ  datetime('now'), Ä‘á»•i láº¡i cho Ä‘á»“ng nháº¥t.
- PRAGMA foreign_keys OFF/ON Ä‘áº·t ngoÃ i Ä‘á»ƒ an toÃ n khi migration cháº¡y KHÃ”NG trong transaction; náº¿u D1 bá»c migration trong 1 transaction thÃ¬ PRAGMA lÃ  no-op â€” Ä‘Ã£ sáº¯p thá»© tá»± DROP conâ†’cha vÃ  CREATE chaâ†’con Ä‘á»ƒ cháº¡y Ä‘Ãºng trong cáº£ hai trÆ°á»ng há»£p.
- CÃ²n treo theo canonical (khÃ´ng khoÃ¡ trong migration nÃ y): cost_center_id Ä‘á»ƒ NULLABLE chÆ°a dÃ¹ng á»Ÿ MVP (Ä‘Ã£ cÃ³ cá»™t); seed COA TT99 (accounts.account_number/root_type) chá» káº¿ toÃ¡n trÆ°á»Ÿng xÃ¡c nháº­n nguyÃªn vÄƒn Phá»¥ lá»¥c II TT99/2025 â€” migration chá»‰ táº¡o cá»™t, seed tÃ¡ch riÃªng vÃ  idempotent theo tá»«ng company.

**Từ phần: Há»£p Ä‘á»“ng REST API â€” Accounting Core (Hono /api/accounting/*)**
- Base path xÃ¡c nháº­n = /api/accounting (index.ts:45). Router hiá»‡n cÃ³ má»›i cÃ³ 9 endpoint (accounts x2, vouchers x5, general-ledger, trial-balance) â€” 41 endpoint cÃ²n láº¡i lÃ  LÃ€M Má»šI theo BRD/task.
- XUNG Äá»˜T tÃªn path GL: route hiá»‡n cÃ³ dÃ¹ng /general-ledger + query account_id/from_date/to_date; BRD Má»¥c 6 dÃ¹ng /gl. Äá» xuáº¥t canonical /gl (from/to) vÃ  giá»¯ /general-ledger lÃ m alias cÃ¹ng handler Ä‘á»ƒ khÃ´ng phÃ¡ client cÅ©. Cáº§n chá»‘t.
- XUNG Äá»˜T permission model: enforcePermission chá»‰ cÃ³ 7 action can_* cá»‘ Ä‘á»‹nh, trong khi nghiá»‡p vá»¥ cÃ³ submit/approve/reject/post/cancel. ÄÃ£ map postâ†’can_approve, cancelâ†’can_delete (khá»›p route hiá»‡n cÃ³), rá»“i phÃ¢n biá»‡t tinh hÆ¡n báº±ng ROLE-GATE + STATE-GATE trong service. BRD slug (voucher_post vs voucher_approve) lÃ  ngá»¯ nghÄ©a, khÃ´ng pháº£i action RBAC riÃªng.
- Cáº§n seed doctype RBAC Má»šI vÃ o role_permissions: Company, AccountingPeriod, BooksClosing, ApprovalRule (hiá»‡n chá»‰ cÃ³ Account/Voucher/GeneralLedger).
- GIáº¢ Äá»ŠNH thÃªm endpoint khÃ´ng liá»‡t kÃª tÆ°á»ng minh á»Ÿ BRD Má»¥c 6 nhÆ°ng task/luá»“ng yÃªu cáº§u: /vouchers/:id/submit (luá»“ng 5.1 B2b), /fiscal-years* (task 'fiscal-years list/close/open'; FiscalYear vá»‘n lÃ  doctype â€” cÃ³ thá»ƒ phá»¥c vá»¥ qua /api/data/FiscalYear, á»Ÿ Ä‘Ã¢y expose alias scope-company), /periods/generate (helper sinh ká»³), /sequences (read-only cho Masters Hub C.1), /opening* (sá»‘ dÆ° Ä‘áº§u ká»³ = voucher Ä‘áº·c biá»‡t), /reports/:code + /financial-statements.
- B03 (LCTT) thÃªm theo task ('B01/B02/B03') dÃ¹ BRD Má»¥c 6 chá»‰ liá»‡t kÃª B01/B02 â€” Ä‘Ã¡nh dáº¥u design-ref/phase sau, engine tráº£ not_available náº¿u chÆ°a cÃ³ FSTemplate.
- Company switch KHÃ”NG cÃ³ endpoint riÃªng: switching = client set header X-Company-Id (verify á»Ÿ resolveCompanyMiddleware). /companies list bá» qua X-Company-Id Ä‘á»ƒ náº¡p company switcher.
- ACCOUNT_NOT_FOUND lÆ°á»¡ng nghÄ©a HTTP: 404 khi GET trá»±c tiáº¿p 1 TK; 422 khi validate dÃ²ng háº¡ch toÃ¡n lÃºc create/post (theo phÃ¢n loáº¡i BRD 5.1). ÄÃ£ ghi rÃµ á»Ÿ báº£ng lá»—i.
- resolveCompanyMiddleware + requirePermission(doctype) lÃ  2 middleware Má»šI pháº£i viáº¿t (route hiá»‡n cÃ³ chÆ°a lá»c company_id â€” ná»£ Q1). Má»i service query cáº§n thÃªm AND company_id=?.
- Money field toÃ n bá»™ INTEGER Ä‘á»“ng á»Ÿ cáº£ request láº«n response â€” FE tá»± format nghÃ¬n; amount_in_words sinh server lÃºc POST (form chá»‰ preview client-side).

**Từ phần: Thiáº¿t káº¿ Service/Engine â€” Accounting Core**
- Xung Ä‘á»™t mÃ£ lá»—i cÃ¢n báº±ng: engine hiá»‡n táº¡i (accounting.service.ts:203) tráº£ 400 VOUCHER_NOT_BALANCED, nhÆ°ng BRD Má»¥c 6 chá»‘t 422. Thiáº¿t káº¿ theo BRD (422). Cáº§n sá»­a khi refactor.
- Chá»‘t ká»¹ thuáº­t D1 batch: db.batch() nguyÃªn tá»­ nhÆ°ng KHÃ”NG truyá»n Ä‘Æ°á»£c RETURNING cá»§a statement nÃ y sang statement sau trong cÃ¹ng batch â†’ cáº¥p sá»‘ phiáº¿u pháº£i dÃ¹ng máº«u pre-read + CAS (UPDATE ... WHERE next_no=expected) + hÃ ng rÃ o UNIQUE(company_id,voucher_type,voucher_no) + retry loop. ÄÃ¢y lÃ  giáº£ Ä‘á»‹nh thiáº¿t káº¿ then chá»‘t Ä‘á»ƒ chá»‘ng trÃ¹ng khi concurrent; náº¿u mÃ´i trÆ°á»ng D1 tÆ°Æ¡ng lai há»— trá»£ multi-statement transaction cÃ³ biáº¿n trung gian thÃ¬ Ä‘Æ¡n giáº£n hoÃ¡ Ä‘Æ°á»£c.
- Repo hiá»‡n cÃ³ (accounting.repo.ts) CHÆ¯A cÃ³ company_id/period_id á»Ÿ interface vÃ  má»i hÃ m chá»‰ lá»c WHERE tenant_id â€” pháº£i viáº¿t láº¡i toÃ n bá»™ chá»¯ kÃ½ repo thÃªm company_id (accounts/vouchers/gl), period_id (vouchers/gl), vÃ  thÃªm buildXxxStmt() tráº£ D1PreparedStatement Ä‘á»ƒ dÃ¹ng trong db.batch (hiá»‡n repo dÃ¹ng .run() rá»i tá»«ng cÃ¢u).
- getAccountByCode/getAccountById hiá»‡n WHERE tenant_id + code, nhÆ°ng UNIQUE má»›i lÃ  (company_id, account_code) â€” pháº£i thÃªm company_id vÃ o má»i lookup account Ä‘á»ƒ trÃ¡nh Ä‘á»¥ng mÃ£ giá»¯a cÃ¡c company trong cÃ¹ng tenant.
- resolveFiscalYear: FiscalYear lÃ  DOCTYPE (metadata engine), fy.id = row id cá»§a báº£ng doctype, KHÃ”NG pháº£i trÆ°á»ng trong data_json. Pháº£i filter thÃªm d.company_id==companyId vÃ¬ niÃªn Ä‘á»™ khai theo tá»«ng company. FK váº­t lÃ½ fiscal_year_id/period_id khÃ´ng Ä‘áº·t Ä‘Æ°á»£c xuyÃªn DB â†’ validate á»Ÿ service.
- amount_in_words cáº§n util sá»‘â†’chá»¯ tiáº¿ng Viá»‡t (Ä‘á»“ng VND) sinh lÃºc POST â€” chÆ°a cÃ³ trong repo/service, cáº§n thÃªm shared util (Ä‘á» xuáº¥t shared/amount-in-words.ts).
- Káº¿t chuyá»ƒn 'loáº¡i trá»« chá»©ng tá»« cháº¡m 911': hiá»‡n thá»±c báº±ng AND voucher_id NOT IN (SELECT voucher_id FROM general_ledger_entries WHERE account cháº¡m 911) trong query turnover â€” cáº§n xÃ¡c nháº­n cÃ¡ch nháº­n diá»‡n 'cháº¡m 911' (theo account_number tiá»n tá»‘ '911' cá»§a company). pickTarget 911/4212 chá»n is_group=0, sá»‘ hiá»‡u ngáº¯n nháº¥t theo BRD 5.3.
- Approval: ctx.roles lÃ  há»£p (union) má»i role cá»§a user; khá»›p required_role cá»§a cáº¥p hiá»‡n hÃ nh. Cáº§n idempotent khi approve trÃ¹ng (409 ALREADY_APPROVED). Ai POST Ä‘Æ°á»£c sau khi approved: theo Má»¥c 6, cáº£ chief vÃ  gen_acct cÃ³ voucher_post â€” nhÆ°ng gen_acct chá»‰ cancel â‰¤ háº¡n má»©c (kiá»ƒm háº¡n má»©c á»Ÿ cancel náº¿u muá»‘n siáº¿t, BRD chÆ°a Ã©p chi tiáº¿t ngÆ°á»¡ng cancel cho gen_acct â†’ táº¡m chá»‘t cho phÃ©p, Ä‘Ã¡nh dáº¥u treo).
- autoCloseScheduler cháº¡y báº±ng Cloudflare Cron trigger (ngoÃ i pháº¡m vi service thuáº§n, nhÆ°ng service closing.service.ts expose hÃ m Ä‘á»ƒ cron gá»i); pháº£i idempotent + chá»‰ dá»i tiáº¿n + mÃºi giá» Asia/Ho_Chi_Minh cho tÃ­nh today-offset.
- Tráº¡ng thÃ¡i VoucherRow trong repo hiá»‡n chá»‰ 'draft|posted|cancelled' â€” pháº£i má»Ÿ rá»™ng enum thÃªm 'pending_approval'|'approved' vÃ  voucher_type thÃªm 'PA'|'REV' cho khá»›p CHECK á»Ÿ migration 0008.
- cost_center_id (lines) giá»¯ NULLABLE chÆ°a dÃ¹ng á»Ÿ MVP (Q5 cÃ²n treo); COA TT99 seed cÃ²n treo chá» káº¿ toÃ¡n trÆ°á»Ÿng xÃ¡c nháº­n Phá»¥ lá»¥c II â€” pickTarget 911/4212 phá»¥ thuá»™c account_number nÃªn seed Ä‘Ãºng sá»‘ hiá»‡u lÃ  tiá»n Ä‘á».
