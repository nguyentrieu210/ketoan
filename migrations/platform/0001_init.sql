-- =====================================================================
-- KeToan · PLATFORM_DB · Migration 0001_init.sql
-- Nền AUTH / RBAC / company-scoping / session / audit cho app kế toán.
-- Mô hình AppWeb SINGLE-TENANT (1 instance = 1 khách) => KHÔNG có tenant_id.
-- Đa pháp nhân trong 1 instance thể hiện qua company_id (bảng companies
-- nằm ở CUSTOMER_DB). Cột company_id / actor_user_id ở đây là TEXT trỏ mềm
-- sang CUSTOMER_DB, KHÔNG đặt FK vật lý (D1 cấm FK xuyên database).
-- Quy ước: id TEXT (uuid); thời gian TEXT ISO-8601 UTC (strftime default);
--          cờ boolean INTEGER 0/1 + CHECK; enum TEXT + CHECK.
-- =====================================================================
PRAGMA foreign_keys = OFF;   -- an toàn khi migration không chạy trong 1 transaction

-- --- DROP (con -> cha) để migration re-runnable trên môi trường greenfield ---
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS user_companies;
DROP TABLE IF EXISTS role_permissions;
DROP TABLE IF EXISTS user_roles;
DROP TABLE IF EXISTS roles;
DROP TABLE IF EXISTS users;

-- ---------------------------------------------------------------------
-- users — tài khoản đăng nhập của instance (kế toán trưởng/viên/xem/admin)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  full_name     TEXT NOT NULL,
  password_hash TEXT NOT NULL,                 -- Argon2id/bcrypt; không bao giờ trả ra API
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK(status IN ('active','inactive','locked')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at    TEXT                            -- soft-delete
);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

-- ---------------------------------------------------------------------
-- roles — vai trò hệ thống (RBAC). Seed 4 vai trò canonical theo BRD Mục 3.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
  id        TEXT PRIMARY KEY,
  code      TEXT NOT NULL UNIQUE,              -- role_code dùng ở role-gate service
  name      TEXT NOT NULL,                     -- tên hiển thị tiếng Việt
  is_system INTEGER NOT NULL DEFAULT 0 CHECK(is_system IN (0,1))  -- 1 = vai trò lõi, không cho xóa
);

-- ---------------------------------------------------------------------
-- user_roles — gán user <-> role (nhiều-nhiều). User kiêm nhiều role => quyền HỢP.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_roles (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id    TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles(role_id);

-- ---------------------------------------------------------------------
-- role_permissions — ma trận quyền theo resource (deny by default).
-- resource = doctype logic: Company, Account, AccountingPeriod, Voucher,
--            GeneralLedger, BooksClosing, ApprovalRule.
-- can_approve = duyệt/từ chối chứng từ; can_post = ghi sổ (post) chứng từ.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS role_permissions (
  id          TEXT PRIMARY KEY,
  role_id     TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  resource    TEXT NOT NULL,                    -- tên resource/doctype
  can_view    INTEGER NOT NULL DEFAULT 0 CHECK(can_view    IN (0,1)),
  can_create  INTEGER NOT NULL DEFAULT 0 CHECK(can_create  IN (0,1)),
  can_update  INTEGER NOT NULL DEFAULT 0 CHECK(can_update  IN (0,1)),
  can_delete  INTEGER NOT NULL DEFAULT 0 CHECK(can_delete  IN (0,1)),
  can_approve INTEGER NOT NULL DEFAULT 0 CHECK(can_approve IN (0,1)),
  can_post    INTEGER NOT NULL DEFAULT 0 CHECK(can_post    IN (0,1)),
  UNIQUE(role_id, resource)
);
CREATE INDEX IF NOT EXISTS idx_role_permissions_role ON role_permissions(role_id);

-- ---------------------------------------------------------------------
-- user_companies — phạm vi công ty của user (company scoping row-level).
-- company_id = companies.id (CUSTOMER_DB) HOẶC '*' = mọi công ty trong instance.
-- company_id KHÔNG FK vật lý (companies ở DB khác).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_companies (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL,                    -- companies.id (CUSTOMER_DB) hoặc '*'
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, company_id)
);
CREATE INDEX IF NOT EXISTS idx_user_companies_user ON user_companies(user_id);

-- ---------------------------------------------------------------------
-- sessions — phiên đăng nhập (token hash HttpOnly), tra theo token_hash.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,             -- hash của session token (không lưu token thô)
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user    ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- ---------------------------------------------------------------------
-- audit_logs — nhật ký thao tác, APPEND-ONLY, diff before/after.
-- company_id nullable (thao tác cấp instance không thuộc company nào).
-- actor_user_id là TEXT không FK để audit tồn tại kể cả khi user bị xóa.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id            TEXT PRIMARY KEY,
  company_id    TEXT,                          -- nullable; companies.id (CUSTOMER_DB), không FK
  actor_user_id TEXT,                          -- users.id (không FK — append-only, giữ vết)
  action        TEXT NOT NULL,                 -- vd voucher.posted, books.close
  target_type   TEXT,                          -- loại đối tượng bị tác động (Voucher, Account...)
  target_id     TEXT,                          -- id đối tượng
  old_json      TEXT,                          -- trạng thái trước (JSON)
  new_json      TEXT,                          -- trạng thái sau (JSON)
  ip            TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_target  ON audit_logs(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_actor   ON audit_logs(actor_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_company ON audit_logs(company_id, created_at);

-- =====================================================================
-- SEED — 4 vai trò hệ thống (BRD Mục 3) + ma trận role_permissions (BRD Mục 6)
-- =====================================================================
INSERT INTO roles (id, code, name, is_system) VALUES
  ('role_chief_accountant',   'chief_accountant',   'Kế toán trưởng', 1),
  ('role_general_accountant', 'general_accountant', 'Kế toán viên',   1),
  ('role_accountant_viewer',  'accountant_viewer',  'Kế toán xem',    1),
  ('role_tenant_admin',       'tenant_admin',       'Quản trị',       1);

-- Ma trận quyền (deny by default => chỉ seed các ô có ít nhất 1 quyền).
-- Cột: can_view, can_create, can_update, can_delete, can_approve, can_post
INSERT INTO role_permissions
  (id, role_id, resource, can_view, can_create, can_update, can_delete, can_approve, can_post) VALUES
  -- chief_accountant: full nghiệp vụ trong công ty được gán (approve mọi cấp + post + cancel + đóng/mở kỳ + khóa sổ)
  ('rp_chief_company',   'role_chief_accountant',   'Company',          1,0,0,0,0,0),
  ('rp_chief_account',   'role_chief_accountant',   'Account',          1,1,1,1,0,0),
  ('rp_chief_party',     'role_chief_accountant',   'Party',            1,1,1,1,0,0),
  ('rp_chief_period',    'role_chief_accountant',   'AccountingPeriod', 1,1,1,0,0,0),
  ('rp_chief_voucher',   'role_chief_accountant',   'Voucher',          1,1,1,1,1,1),
  ('rp_chief_gl',        'role_chief_accountant',   'GeneralLedger',    1,0,0,0,0,0),
  ('rp_chief_closing',   'role_chief_accountant',   'BooksClosing',     1,0,1,0,0,0),
  ('rp_chief_apprule',   'role_chief_accountant',   'ApprovalRule',     1,0,0,0,0,0),
  -- general_accountant: COA read/write, voucher create/update/submit/approve(cấp general)/post/cancel; xem sổ
  ('rp_gen_company',     'role_general_accountant', 'Company',          1,0,0,0,0,0),
  ('rp_gen_account',     'role_general_accountant', 'Account',          1,1,1,1,0,0),
  ('rp_gen_party',       'role_general_accountant', 'Party',            1,1,1,1,0,0),
  ('rp_gen_period',      'role_general_accountant', 'AccountingPeriod', 1,0,0,0,0,0),
  ('rp_gen_voucher',     'role_general_accountant', 'Voucher',          1,1,1,1,1,1),
  ('rp_gen_gl',          'role_general_accountant', 'GeneralLedger',    1,0,0,0,0,0),
  ('rp_gen_closing',     'role_general_accountant', 'BooksClosing',     1,0,0,0,0,0),
  -- accountant_viewer: chỉ đọc mọi thứ, cấm mọi ghi/duyệt/post
  ('rp_view_company',    'role_accountant_viewer',  'Company',          1,0,0,0,0,0),
  ('rp_view_account',    'role_accountant_viewer',  'Account',          1,0,0,0,0,0),
  ('rp_view_party',      'role_accountant_viewer',  'Party',            1,0,0,0,0,0),
  ('rp_view_period',     'role_accountant_viewer',  'AccountingPeriod', 1,0,0,0,0,0),
  ('rp_view_voucher',    'role_accountant_viewer',  'Voucher',          1,0,0,0,0,0),
  ('rp_view_gl',         'role_accountant_viewer',  'GeneralLedger',    1,0,0,0,0,0),
  ('rp_view_closing',    'role_accountant_viewer',  'BooksClosing',     1,0,0,0,0,0),
  -- tenant_admin: quản company + user_companies + approval_rules + cấu hình; KHÔNG post/cancel chứng từ (tách nhiệm vụ)
  ('rp_admin_company',   'role_tenant_admin',       'Company',          1,1,1,1,0,0),
  ('rp_admin_account',   'role_tenant_admin',       'Account',          1,0,0,0,0,0),
  ('rp_admin_party',     'role_tenant_admin',       'Party',            1,1,1,1,0,0),
  ('rp_admin_period',    'role_tenant_admin',       'AccountingPeriod', 1,1,1,0,0,0),
  ('rp_admin_voucher',   'role_tenant_admin',       'Voucher',          1,0,0,0,0,0),
  ('rp_admin_gl',        'role_tenant_admin',       'GeneralLedger',    1,0,0,0,0,0),
  ('rp_admin_closing',   'role_tenant_admin',       'BooksClosing',     1,0,0,0,0,0),
  ('rp_admin_apprule',   'role_tenant_admin',       'ApprovalRule',     1,1,1,1,0,0);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0001_init.sql (PLATFORM_DB)
-- =====================================================================
