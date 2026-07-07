# Data Model — Accounting Core (D1)

> Song hành với `42_BRD_ACCOUNTING_CORE.md`. Định nghĩa schema D1 cho module Accounting Core: **bảng nào là DOCTYPE (metadata engine)** vs **bảng CỨNG**, schema từng bảng cứng, mapping với `vn_accounting` (Frappe), đánh dấu **tái dùng từ `0007_accounting_lite.sql`** vs **làm mới**, và 5 nợ kỹ thuật phải vá.
>
> **Nguyên tắc:** ledger (accounts/vouchers/lines/GL) = **bảng cứng** để query sổ cái chính xác. Master data (đối tượng, mẫu BCTC) = **doctype** qua Metadata Engine + Dynamic CRUD. Tiền = **INTEGER đồng VND**. Migration mới đề xuất: `0008_accounting_core.sql`.
>
> **Quyết định ĐÃ CHỐT (2026-07-07) — khớp file 42:** (Q1) **1 tenant = nhiều pháp nhân** → thêm bảng cứng `companies` + `user_companies` và cột `company_id` NOT NULL vào accounts/fiscal_years/accounting_periods/vouchers/gl/accounting_sequences/books_closing; mọi UNIQUE gồm company_id. (Q2) **`accounting_periods` = BẢNG CỨNG** (không còn doctype tùy chọn). (Q3) `accounting_sequences` **reset theo năm**, key (company, type, year). (Q4) **duyệt chi đa cấp** → thêm `approval_rules` + `voucher_approvals`.

---

## 1. Phân loại DOCTYPE vs BẢNG CỨNG

| Thực thể | Loại | Cơ chế | Lý do |
|---|---|---|---|
| **companies** (pháp nhân trong tenant) | **BẢNG CỨNG (mới)** | migration | JOIN mọi bảng ledger; biên cô lập company; guard nhanh. |
| **user_companies** (gán user↔company) | **BẢNG CỨNG (mới)** | migration | Lọc row-level theo company ở mọi query; cần JOIN nhanh. |
| **FiscalYear** (niên độ) | DOCTYPE (**+company_id**) | `meta_doctypes` + Dynamic CRUD (`data.repo`) | Đã tái dùng ở base; ít bản ghi. Khai theo từng company (trường `company_id`). |
| **AccountingPeriod** (kỳ tháng/quý) | **BẢNG CỨNG (mới, Q2)** | migration | Khóa sổ theo kỳ cần guard nhanh khi POST + UNIQUE theo company/niên độ. |
| **Party** (Customer/Supplier — công nợ 131/331) | DOCTYPE | Dynamic CRUD (seed Master Data) | Master data, tham chiếu mềm qua `party_id`. |
| **FSTemplate / FSTemplateLine** (mẫu BCTC) | DOCTYPE | Dynamic CRUD | Data-driven, đổi Thông tư không sửa code. |
| **FS Manual Value** (giá trị nhập tay BCTC) | DOCTYPE | Dynamic CRUD | Khóa (company, statement_type, fiscal_year, line_code). |
| **accounts** (COA) | **BẢNG CỨNG** (+company_id) | migration | Cần JOIN GL, cây tài khoản, query số dư. Khai theo từng company. |
| **accounting_vouchers** (header) | **BẢNG CỨNG** (+company_id) | migration | Vòng đời trạng thái, ràng buộc UNIQUE số phiếu theo company. |
| **accounting_voucher_lines** (child) | **BẢNG CỨNG** | migration | Dòng hạch toán, CASCADE theo header (kế thừa company). |
| **general_ledger_entries** (sổ cái) | **BẢNG CỨNG** (+company_id, +period_id) | migration | Nguồn tính mọi số dư/báo cáo. |
| **accounting_sequences** (naming) | **BẢNG CỨNG (mới)** (+company_id) | migration | Cấp số atomic; key (company, type, năm). |
| **books_closing** (khóa sổ) | **BẢNG CỨNG (mới)** (+company_id) | migration | 1 hàng/company, đọc nhanh khi guard post. |
| **books_closing_log** (audit khóa) | **BẢNG CỨNG (mới)** | migration | Append-only audit trail (gồm close_period/open_period). |
| **approval_rules** (bậc thang duyệt, Q4) | **BẢNG CỨNG (mới)** | migration | Cấu hình hạn mức → cấp duyệt; tra khi submit/post. |
| **voucher_approvals** (vết duyệt, Q4) | **BẢNG CỨNG (mới)** | migration | Append-only; ghi từng cấp approve/reject. |

> **Chú ý FK xuyên DB:** `tenant_id`, `created_by/posted_by`, `user_companies.user_id` trỏ về PLATFORM_DB (tenants/users), nhưng **D1 không cho FK xuyên database**. Giữ là cột `TEXT` không có FK vật lý; validate ở service. Ledger + `companies`/`user_companies` đặt ở **CUSTOMER_DB**. (Phase sau cân nhắc gộp auth vào CUSTOMER_DB để FK hợp lệ.)

---

## 2. Schema bảng cứng

Quy ước: `id TEXT PK`; `tenant_id TEXT NOT NULL`; `company_id TEXT NOT NULL` (đa pháp nhân, Q1); tiền `INTEGER NOT NULL DEFAULT 0` (đồng VND); thời gian `TEXT` ISO UTC; enum `TEXT + CHECK`.

### 2.0 `companies` + `user_companies` — *MỚI (Q1 — đa pháp nhân)*
```sql
CREATE TABLE companies (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL,
  code              TEXT NOT NULL,                 -- mã công ty trong tenant
  name              TEXT NOT NULL,
  tax_code          TEXT,                          -- mã số thuế
  accounting_regime TEXT NOT NULL DEFAULT 'TT99'
                     CHECK(accounting_regime IN ('TT99','TT200','TT133')),
  base_currency     TEXT NOT NULL DEFAULT 'VND',
  status            TEXT NOT NULL DEFAULT 'active', -- active|inactive
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  deleted_at        TEXT,                          -- soft-delete
  UNIQUE(tenant_id, code)
);
CREATE INDEX idx_companies_tenant ON companies(tenant_id);

-- Gán user được thao tác trên company nào (company_id='*' = tất cả công ty trong tenant)
CREATE TABLE user_companies (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  user_id     TEXT NOT NULL,                       -- trỏ PLATFORM_DB.users (không FK vật lý)
  company_id  TEXT NOT NULL,                       -- companies.id hoặc '*'
  created_at  TEXT NOT NULL,
  UNIQUE(tenant_id, user_id, company_id)
);
CREATE INDEX idx_user_companies ON user_companies(tenant_id, user_id);
```
> Mỗi tenant 1..n company. Server đọc `user_companies` để lọc mọi query theo `company_id ∈` tập được phép; header `X-Company-Id` chọn công ty đang làm việc (verify thuộc tập, else `403 COMPANY_FORBIDDEN`).

### 2.1 `accounts` — *tái dùng 0007, MỞ RỘNG (+company_id)*
```sql
CREATE TABLE accounts (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT NOT NULL,
  company_id        TEXT NOT NULL,                 -- [MỚI Q1] pháp nhân sở hữu COA
  account_code      TEXT NOT NULL,                 -- mã nội bộ (base)
  account_number    TEXT,                          -- [MỚI] số hiệu TT99 (tiền tố 1-9)
  account_name      TEXT NOT NULL,
  account_type      TEXT CHECK(account_type IN
                     ('asset','liability','equity','income','expense')),
  root_type         TEXT CHECK(root_type IN
                     ('Asset','Liability','Equity','Income','Expense')), -- [MỚI]
  parent_account_id TEXT REFERENCES accounts(id),
  is_group          INTEGER NOT NULL DEFAULT 0,    -- 1 = TK tổng hợp, cấm hạch toán
  currency          TEXT NOT NULL DEFAULT 'VND',
  status            TEXT NOT NULL DEFAULT 'active', -- active|inactive
  deleted_at        TEXT,                          -- [MỚI] soft-delete
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE(company_id, account_code)                 -- [ĐỔI] UNIQUE theo company (Q1)
);
CREATE INDEX idx_accounts_company ON accounts(company_id);
CREATE INDEX idx_accounts_number ON accounts(company_id, account_number);
```
Nạp COA TT99 từ seed JSON cho **từng company** (country=VN, standard=TT99, template chung, chưa có GL — idempotent).

### 2.2 `accounting_vouchers` — *tái dùng 0007, MỞ RỘNG (+company_id, +period_id, +duyệt)*
```sql
CREATE TABLE accounting_vouchers (
  id              TEXT PRIMARY KEY,
  tenant_id       TEXT NOT NULL,
  company_id      TEXT NOT NULL,                   -- [MỚI Q1]
  voucher_type    TEXT NOT NULL CHECK(voucher_type IN
                   ('JV','RV','PV','SI','PI','PA','REV')), -- PA=kết chuyển, REV=đảo
  voucher_no      TEXT,                            -- NULL khi draft, cấp lúc POST
  posting_date    TEXT NOT NULL,
  fiscal_year_id  TEXT,                            -- set = fy.id lúc post (FIX NỢ 4)
  period_id       TEXT,                            -- [MỚI Q2] set = accounting_periods.id lúc post
  status          TEXT NOT NULL DEFAULT 'draft'
                   CHECK(status IN ('draft','pending_approval','approved','posted','cancelled')), -- [ĐỔI Q4]
  party_type      TEXT, party_id TEXT,
  total_debit     INTEGER NOT NULL DEFAULT 0,      -- [ĐỔI REAL→INTEGER] NỢ 1
  total_credit    INTEGER NOT NULL DEFAULT 0,      -- [ĐỔI REAL→INTEGER]
  amount_in_words TEXT,                            -- [MỚI] sinh lúc POST
  reversal_of     TEXT REFERENCES accounting_vouchers(id), -- [MỚI]
  cancel_reason   TEXT,                            -- [MỚI] bắt buộc khi cancel
  remarks         TEXT,
  created_by TEXT, posted_by TEXT, posted_at TEXT,
  cancelled_by TEXT, cancelled_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(company_id, voucher_type, voucher_no)     -- [ĐỔI Q1/Q3] UNIQUE theo company+loại; voucher_no NULL cho draft
);
CREATE INDEX idx_vouchers_company_no ON accounting_vouchers(company_id, voucher_no);
CREATE INDEX idx_vouchers_company_status ON accounting_vouchers(company_id, status, posting_date);
CREATE INDEX idx_vouchers_company_period ON accounting_vouchers(company_id, period_id);
```

### 2.3 `accounting_voucher_lines` — *tái dùng 0007, MỞ RỘNG*
```sql
CREATE TABLE accounting_voucher_lines (
  id             TEXT PRIMARY KEY,
  voucher_id     TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
  tenant_id      TEXT NOT NULL,
  account_id     TEXT NOT NULL REFERENCES accounts(id),
  debit          INTEGER NOT NULL DEFAULT 0,       -- [ĐỔI REAL→INTEGER]
  credit         INTEGER NOT NULL DEFAULT 0,       -- [ĐỔI REAL→INTEGER]
  party_type     TEXT, party_id TEXT,
  cost_center_id TEXT,                             -- [MỚI, nullable, chưa dùng ở MVP]
  description    TEXT,
  line_no        INTEGER NOT NULL
);
CREATE INDEX idx_lines_voucher ON accounting_voucher_lines(voucher_id);
```

### 2.4 `general_ledger_entries` — *tái dùng 0007, MỞ RỘNG (+company_id, +period_id)*
```sql
CREATE TABLE general_ledger_entries (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL,
  company_id   TEXT NOT NULL,                      -- [MỚI Q1]
  voucher_id   TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
  voucher_type TEXT NOT NULL,
  voucher_no   TEXT NOT NULL,
  posting_date TEXT NOT NULL,
  period_id    TEXT NOT NULL,                      -- [MỚI Q2] kỳ suy từ (company, posting_date)
  account_id   TEXT NOT NULL REFERENCES accounts(id),
  party_type   TEXT, party_id TEXT,
  debit        INTEGER NOT NULL DEFAULT 0,         -- [ĐỔI REAL→INTEGER]
  credit       INTEGER NOT NULL DEFAULT 0,         -- [ĐỔI REAL→INTEGER]
  is_reversal  INTEGER NOT NULL DEFAULT 0,         -- [MỚI] 1 = bút toán đảo (thay hard-delete) NỢ 3
  created_at   TEXT NOT NULL
);
CREATE INDEX idx_gl_company_account ON general_ledger_entries(company_id, account_id, posting_date);
CREATE INDEX idx_gl_company_period ON general_ledger_entries(company_id, period_id);
```
> **Cancel KHÔNG xóa GL.** Sinh dòng GL đảo dấu (`is_reversal=1`, hoán Nợ↔Có, cùng `company_id`/`period_id`). Số dư TK vẫn = `SUM(debit-credit)` trong 1 company, tự triệt tiêu, giữ audit.

### 2.5 `accounting_sequences` — *MỚI (NỢ 5) — reset theo NĂM, theo company (Q1/Q3)*
```sql
CREATE TABLE accounting_sequences (
  tenant_id    TEXT NOT NULL,
  company_id   TEXT NOT NULL,      -- [MỚI Q1]
  voucher_type TEXT NOT NULL,
  year         TEXT NOT NULL,      -- 'YYYY' — reset theo năm (Q3)
  next_no      INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (company_id, voucher_type, year)     -- [ĐỔI] key gồm company + năm
);
```
Cấp số trong transaction POST: `UPDATE ... SET next_no=next_no+1 RETURNING`; format `{TYPE}-{YYYY}-{seq:04}` (vd `JV-2026-0001`). Số phiếu liên tục theo (company, loại, năm), sang năm mới `next_no` khởi lại từ 1.

### 2.6 `books_closing` — *MỚI (+company_id — 1 hàng/company)*
```sql
CREATE TABLE books_closing (
  tenant_id             TEXT NOT NULL,
  company_id            TEXT PRIMARY KEY,           -- [ĐỔI Q1] 1 hàng/company
  closing_date          TEXT,                       -- ngày khóa sổ rolling-date hiện hành
  auto_close_enabled    INTEGER NOT NULL DEFAULT 0,
  auto_close_offset_days INTEGER NOT NULL DEFAULT 0,
  updated_at            TEXT NOT NULL
);
```

### 2.7 `books_closing_log` — *MỚI, append-only (+company_id, +đóng/mở kỳ)*
```sql
CREATE TABLE books_closing_log (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL,
  company_id   TEXT NOT NULL,                        -- [MỚI Q1]
  action       TEXT NOT NULL CHECK(action IN
                ('close','unlock','auto_close','close_period','open_period')), -- [ĐỔI Q2]
  closing_date TEXT NOT NULL,                        -- ngày khóa / hoặc end_date kỳ với close_period
  period_id    TEXT,                                 -- [MỚI Q2] kỳ bị đóng/mở (với close_period/open_period)
  prev_closing_date TEXT,                            -- before/after cho audit
  reason       TEXT,                                 -- bắt buộc khi unlock/open_period
  executed_by  TEXT NOT NULL,
  executed_at  TEXT NOT NULL
);
CREATE INDEX idx_closing_log_company ON books_closing_log(company_id, executed_at);
```

### 2.8 `accounting_periods` — *MỚI (Q2 — kỳ tháng/quý)*
```sql
CREATE TABLE accounting_periods (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL,
  company_id     TEXT NOT NULL,                      -- [Q1]
  fiscal_year_id TEXT NOT NULL,                      -- niên độ chứa kỳ (doctype FiscalYear.id)
  period_type    TEXT NOT NULL CHECK(period_type IN ('month','quarter')),
  period_no      INTEGER NOT NULL,                   -- 1..12 (month) hoặc 1..4 (quarter)
  start_date     TEXT NOT NULL,
  end_date       TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  closed_at      TEXT,
  closed_by      TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  UNIQUE(company_id, fiscal_year_id, period_type, period_no)
);
CREATE INDEX idx_periods_company_fy ON accounting_periods(company_id, fiscal_year_id);
```
> POST suy `period_id` từ (`company_id`, `posting_date` ∈ `[start_date, end_date]`). Kỳ `closed` chặn POST/sửa/hủy (`409 PERIOD_CLOSED`). Đóng/mở kỳ ghi `books_closing_log(close_period|open_period)`.

### 2.9 `approval_rules` — *MỚI (Q4 — bậc thang duyệt chi theo hạn mức)*
```sql
CREATE TABLE approval_rules (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL,
  company_id    TEXT NOT NULL,                       -- [Q1]
  voucher_type  TEXT NOT NULL,                        -- loại chứng từ áp dụng (vd PV chi tiền)
  level         INTEGER NOT NULL,                     -- cấp duyệt (1,2,3...)
  min_amount    INTEGER NOT NULL DEFAULT 0,           -- ngưỡng dưới (đồng VND)
  max_amount    INTEGER,                              -- ngưỡng trên (NULL = không giới hạn)
  required_role TEXT NOT NULL,                        -- role_code phải duyệt cấp này
  sort_order    INTEGER NOT NULL DEFAULT 0,           -- thứ tự áp dụng chuỗi cấp
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_approval_rules_company ON approval_rules(company_id, voucher_type, sort_order);
```
> Vd cấu hình: <5tr không rule (POST thẳng); 5–50tr: level1 general_accountant → level2 chief_accountant; >50tr: thêm level3 director. Khi submit, service lấy các rule khớp (company, voucher_type, tổng tiền) sắp theo `sort_order` → chuỗi cấp phải duyệt.

### 2.10 `voucher_approvals` — *MỚI (Q4 — vết duyệt từng cấp, append-only)*
```sql
CREATE TABLE voucher_approvals (
  id               TEXT PRIMARY KEY,
  tenant_id        TEXT NOT NULL,
  company_id       TEXT NOT NULL,
  voucher_id       TEXT NOT NULL REFERENCES accounting_vouchers(id) ON DELETE CASCADE,
  level            INTEGER NOT NULL,
  approver_role    TEXT NOT NULL,                     -- required_role của cấp
  approver_user_id TEXT NOT NULL,                     -- user thực hiện
  action           TEXT NOT NULL CHECK(action IN ('approve','reject')),
  acted_at         TEXT NOT NULL,
  note             TEXT                               -- bắt buộc khi reject
);
CREATE INDEX idx_voucher_approvals_voucher ON voucher_approvals(voucher_id, level);
```
> Đủ cấp cuối `approve` → voucher `status=approved` (sẵn sàng POST). Bất kỳ cấp `reject` → `status=draft`. Bảng append-only, giữ đủ vết duyệt/từ chối.

---

## 3. Mapping với `vn_accounting` (Frappe) — chỉ tham chiếu nghiệp vụ

| Accounting Core (D1) | vn_accounting / ERPNext | Ghi chú |
|---|---|---|
| `companies` (+accounting_regime) | Company | 1 tenant = nhiều Company (multi-company). `accounting_regime` TT99/TT200/TT133. |
| `user_companies` | User Permission (Company) | Giới hạn user theo pháp nhân. |
| `accounts` (+company_id, root_type, account_number) | Account (COA TT99) | COA theo từng Company. Loại 1–9 → root_type. Seed từ `vn_tt99_coa.json`. |
| FiscalYear (doctype, +company_id) | Fiscal Year (chuẩn) | `year_start_date/end_date`, status open/closed; khai theo company. |
| `accounting_periods` | Accounting Period / Period Closing | Kỳ tháng/quý; đóng kỳ khóa POST. |
| `approval_rules` + `voucher_approvals` | Authorization Rule / Workflow (submittable) | Bậc thang hạn mức → cấp duyệt; vết duyệt từng cấp. |
| `accounting_vouchers` header | Journal Entry (submittable) | PT/PC = JV + type; PA = Vietnam Profit Allocation Voucher. |
| `accounting_voucher_lines` | Journal Entry Account | Nợ/Có integer. |
| `general_ledger_entries` | GL Entry (chỉ đọc trong Frappe) | Ở đây app tự sinh khi post (không có ERPNext). |
| voucher_type `PA` + service kết chuyển | Vietnam Profit Allocation Voucher (+Line) | 5/7→911, 6/8→911, 911→4212. Audit từng dòng. |
| `books_closing` + `books_closing_log` | Vietnam Books Closing Setting + Log | Rolling-date, guard hook, chỉ dời tiến. |
| FSTemplate / FSTemplateLine / FS Manual Value (doctype) | Vietnam Financial Statement Template (+Line/Manual Value) | Expression `Số dư TK`/`Tổng mã số`/`Nhập tay`, hậu tố `:DU_NO`/`:DU_CO`. |
| Party (doctype) | Party (Customer/Supplier) | TK lưỡng tính 131/331. |

**Quy tắc số dư theo loại TK (áp khi tính báo cáo):** 1–2 Asset dư Nợ (Nợ−Có) · 3–4 Liability/Equity dư Có (Có−Nợ) · 5/7 Income (Có−Nợ) · 6/8 Expense (Nợ−Có) · 9 = 911 trung gian. B02 **loại trừ chứng từ chạm 911**.

**TK kỹ thuật ngoài Phụ lục II** (nếu cần cho vận hành): 3389, 8111/8112/8118 — chỉ thêm khi phát sinh, không bắt buộc ở core.

---

## 4. Tái dùng vs Làm mới

| Đối tượng | Trạng thái | Việc cần làm |
|---|---|---|
| `accounts`, `accounting_vouchers`, `accounting_voucher_lines`, `general_ledger_entries` | **TÁI DÙNG** (0007) | Migration `0008`: đổi cột tiền REAL→INTEGER; thêm **`company_id`** (accounts/vouchers/gl), **`period_id`** (vouchers/gl), status mở rộng (pending_approval/approved); cột mới (root_type, account_number, amount_in_words, reversal_of, cancel_reason, is_reversal, cost_center_id, deleted_at); đổi UNIQUE gồm company_id. |
| `createAccountService`, `listAccountsService`, `createVoucherService`, `getVoucher`, `listVouchers`, `postVoucher`, `getGeneralLedger`, `getTrialBalance` | **TÁI DÙNG** | Sửa theo 5 nợ + wire RBAC + **lọc company_id** + resolve period. |
| `updateAccount` (repo) | **CÓ, chưa wire** | Thêm `updateAccountService` + route PATCH. |
| `updateDraftVoucherService` | **LÀM MỚI** | PATCH sửa lines draft. |
| `companies`, `user_companies` + service company + `resolveCompany(X-Company-Id)` | **LÀM MỚI (Q1)** | CRUD company (tenant_admin), gán user_companies, middleware chọn/verify company. |
| `accounting_periods` + service đóng/mở kỳ + `resolvePeriod` | **LÀM MỚI (Q2)** | Sinh kỳ theo niên độ, guard POST theo kỳ closed. |
| `accounting_sequences`, `books_closing`, `books_closing_log` | **LÀM MỚI** | Bảng + service + guard hook + scheduler auto-close; sequences reset theo năm. |
| `approval_rules`, `voucher_approvals` + service duyệt đa cấp | **LÀM MỚI (Q4)** | Tra bậc thang, chuyển pending_approval→approved, route approve/reject. |
| Service kết chuyển lãi lỗ (PA) | **LÀM MỚI** | `get_allocation_lines` + sinh voucher PA + chặn kỳ chồng. |
| BCTC engine (FSTemplate) | **LÀM MỚI** | Parse expression, compute B01/B02 nhiều kỳ. |
| RBAC wiring (`requirePermission`) | **LÀM MỚI** | Middleware mọi route accounting, deny by default + company scope. |
| FiscalYear/Party/FSTemplate doctype | **TÁI DÙNG metadata** | Khai doctype + seed; FiscalYear thêm trường `company_id`. |

---

## 5. Năm nợ kỹ thuật phải vá (từ base 0007)

1. **NỢ 1 — Float/REAL cho tiền.** `debit/credit/total_*` và GL là REAL; post so `!==` → sai số float. **Vá:** INTEGER đồng VND toàn bộ (migration `0008` + service tính integer + repo). So cân bằng `totalDebit === totalCredit` an toàn trên integer.
2. **NỢ 2 — Post không transaction.** Chèn GL từng dòng rồi mới update header. **Vá:** gói `insert N GL + cấp số + update header` vào **1 D1 batch atomic**; `createVoucher` (header + N lines) cũng batch.
3. **NỢ 3 — Cancel hard-delete GL.** `deleteGLEntriesForVoucher` xóa cứng. **Vá:** sinh GL đảo dấu `is_reversal=1`, giữ nguyên bản gốc + set `status=cancelled`, `cancel_reason` bắt buộc.
4. **NỢ 4 — Bug `fiscal_year_id`.** `JSON.parse(data_json).id` không tồn tại → luôn NULL. **Vá:** dùng `fy.id` (ngoài `data_json`). Thêm ghi chú: FK vật lý không đặt được (doctype ở metadata), validate ở service.
5. **NỢ 5 — Thiếu auto-số + thiếu sửa draft.** `voucher_no` client tự nhập; không có `updateDraftVoucherService`. **Vá:** bảng `accounting_sequences` cấp số atomic lúc POST; thêm service/route PATCH sửa lines draft.

**Cột spec cũ:** `accounting_periods` → **ĐÃ CHỐT dựng BẢNG CỨNG** (Q2, §2.8), không còn doctype tùy chọn; `cost_center_id` (lines) → thêm nullable, **tạm chốt chưa dùng** (còn treo); `balance_effect` (GL) → **thay bằng `is_reversal`** (đủ cho cancel/reverse ở core).

**Bổ sung do 4 quyết định 2026-07-07:** thêm `company_id` (7 bảng) + `companies`/`user_companies` (Q1), `period_id` (vouchers/gl) (Q2), sequences key theo năm (Q3), `approval_rules`/`voucher_approvals` + status pending_approval/approved (Q4). Migration `0008` gộp tất cả; backfill `company_id` cho dữ liệu 0007 (nếu có) bằng công ty mặc định của tenant.

---

## 6. Quyết định ĐÃ CHỐT (2026-07-07)

**4 quyết định lõi (khớp Mục 11 file 42) — đã phản ánh vào schema trên:**

1. **Q1 — 1 tenant = NHIỀU PHÁP NHÂN.** Thêm bảng cứng `companies` (§2.0) + `user_companies` + cột `company_id` NOT NULL (FK + index) vào `accounts`, FiscalYear (doctype), `accounting_periods`, `accounting_vouchers`, `general_ledger_entries`, `accounting_sequences`, `books_closing`. `accounting_voucher_lines` kế thừa qua voucher. Mọi UNIQUE gồm `company_id`. COA seed theo từng company (template TT99 chung). Phân quyền theo company qua `user_companies` + header `X-Company-Id`. Hợp nhất = out-of-scope, dữ liệu đã gắn company_id để cộng gộp sau.
2. **Q2 — CÓ `accounting_periods`** (§2.8, bảng cứng): kỳ month/quarter theo company + niên độ; GL/voucher gắn `period_id`; kỳ `closed` chặn POST (`409 PERIOD_CLOSED`).
3. **Q3 — Reset naming series theo NĂM:** `accounting_sequences` key (company_id, voucher_type, year); format `{TYPE}-{YYYY}-{NNNN}`.
4. **Q4 — Duyệt chi ĐA CẤP theo hạn mức:** `approval_rules` (§2.9) + `voucher_approvals` (§2.10); status `draft → pending_approval → approved → posted`.

**Còn treo (chưa khóa):**

5. **`cost_center_id`/dimension** — **tạm chốt: để NULLABLE, chưa dùng ở MVP** (cột đã có ở `accounting_voucher_lines`, bật sau).
6. **COA TT99 seed** — hiện DRAFT nguồn thứ cấp; **CẦN KẾ TOÁN TRƯỞNG xác nhận nguyên văn Phụ lục II TT99/2025** trước khi khóa. **CÒN TREO.**

> **Ngoài core (không làm):** phương pháp giá xuất kho (FIFO/BQGQ), kho/giá thành, TSCĐ/CCDC, payroll, thuế GTGT, đa tiền tệ, **báo cáo hợp nhất** (dữ liệu đã sẵn sàng nhờ company_id, nhưng không dựng báo cáo gộp ở core).
