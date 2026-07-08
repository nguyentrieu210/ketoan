-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0013_lookups.sql
-- DANH MỤC ĐƠN GIẢN — 13 bảng "mã + tên + trạng thái" cho các danh mục còn
--   "đang xây" ở DanhMucHubPage. Không sinh bút toán, không FK bắt buộc từ
--   module nghiệp vụ khác (catalog thuần — tích hợp sâu vào Kho/Giá thành/
--   Ngân hàng/Loại tiền để ở đợt sau). Party_groups/asset_categories dùng
--   discriminator "type" (giống parties.party_type, prepaid_expenses.type).
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS party_groups;
DROP TABLE IF EXISTS item_groups;
DROP TABLE IF EXISTS warehouses;
DROP TABLE IF EXISTS cost_centers;
DROP TABLE IF EXISTS project_types;
DROP TABLE IF EXISTS projects;
DROP TABLE IF EXISTS banks;
DROP TABLE IF EXISTS departments;
DROP TABLE IF EXISTS asset_categories;
DROP TABLE IF EXISTS payment_terms;
DROP TABLE IF EXISTS statistics_codes;
DROP TABLE IF EXISTS cashflow_categories;
DROP TABLE IF EXISTS contracts;

-- Nhóm khách hàng / Nhóm nhà cung cấp (group_type discriminator).
CREATE TABLE party_groups (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  group_type  TEXT NOT NULL CHECK(group_type IN ('customer','supplier')),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note        TEXT,
  deleted_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, group_type, code)
);
CREATE INDEX idx_party_groups_company ON party_groups(company_id, group_type);

-- Nhóm vật tư hàng hóa.
CREATE TABLE item_groups (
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
CREATE INDEX idx_item_groups_company ON item_groups(company_id);

-- Kho (catalog kho — chưa gắn vào inventory_items/stock_moves, đơn kho MVP vẫn giữ nguyên).
CREATE TABLE warehouses (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  address     TEXT,
  status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note        TEXT,
  deleted_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code)
);
CREATE INDEX idx_warehouses_company ON warehouses(company_id);

-- Đối tượng tập hợp chi phí (khớp cost_center_id nullable sẵn có trên accounting_voucher_lines — chưa wire form nhập chứng từ).
CREATE TABLE cost_centers (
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
CREATE INDEX idx_cost_centers_company ON cost_centers(company_id);

-- Loại công trình (cha của projects.project_type_id).
CREATE TABLE project_types (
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
CREATE INDEX idx_project_types_company ON project_types(company_id);

-- Công trình, dự án.
CREATE TABLE projects (
  id              TEXT PRIMARY KEY,
  company_id      TEXT NOT NULL REFERENCES companies(id),
  code            TEXT NOT NULL,
  name            TEXT NOT NULL,
  project_type_id TEXT REFERENCES project_types(id),
  start_date      TEXT,
  end_date        TEXT,
  status          TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note            TEXT,
  deleted_at      TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code)
);
CREATE INDEX idx_projects_company ON projects(company_id);

-- Ngân hàng (danh mục tên NH — khác "Tài khoản ngân hàng" đợt sau).
CREATE TABLE banks (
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
CREATE INDEX idx_banks_company ON banks(company_id);

-- Phòng ban (phẳng, chưa cây cha-con — MVP).
CREATE TABLE departments (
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
CREATE INDEX idx_departments_company ON departments(company_id);

-- Loại tài sản cố định / Loại công cụ dụng cụ (category_type discriminator).
CREATE TABLE asset_categories (
  id             TEXT PRIMARY KEY,
  company_id     TEXT NOT NULL REFERENCES companies(id),
  category_type  TEXT NOT NULL CHECK(category_type IN ('fixed_asset','tool')),
  code           TEXT NOT NULL,
  name           TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note           TEXT,
  deleted_at     TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, category_type, code)
);
CREATE INDEX idx_asset_categories_company ON asset_categories(company_id, category_type);

-- Điều khoản thanh toán (net_days = số ngày công nợ).
CREATE TABLE payment_terms (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  net_days    INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note        TEXT,
  deleted_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code)
);
CREATE INDEX idx_payment_terms_company ON payment_terms(company_id);

-- Mã thống kê.
CREATE TABLE statistics_codes (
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
CREATE INDEX idx_statistics_codes_company ON statistics_codes(company_id);

-- Mục thu / chi (direction discriminator — gắn cờ tiền vào/ra, chưa wire vào B03).
CREATE TABLE cashflow_categories (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  direction   TEXT NOT NULL CHECK(direction IN ('in','out')),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note        TEXT,
  deleted_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code)
);
CREATE INDEX idx_cashflow_categories_company ON cashflow_categories(company_id);

-- Hợp đồng (gắn đối tượng parties tùy chọn).
CREATE TABLE contracts (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  party_id    TEXT REFERENCES parties(id),
  amount      INTEGER NOT NULL DEFAULT 0,
  start_date  TEXT,
  end_date    TEXT,
  status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  note        TEXT,
  deleted_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, code)
);
CREATE INDEX idx_contracts_company ON contracts(company_id);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0013_lookups.sql (CUSTOMER_DB) — 13 bảng danh mục đơn giản.
-- =====================================================================
