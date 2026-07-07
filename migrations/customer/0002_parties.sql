-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0002_parties.sql
-- parties — đối tượng công nợ/nhân sự (khách hàng / nhà cung cấp / nhân viên).
-- Master data theo từng company. Tiền không áp; id TEXT (uuid); thời gian ISO UTC.
-- UNIQUE(company_id, party_type, code). Soft-delete qua deleted_at.
-- KHÔNG FK xuyên DB (company ở cùng CUSTOMER_DB nên FK company_id hợp lệ).
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS parties;

CREATE TABLE IF NOT EXISTS parties (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL,
  party_type  TEXT NOT NULL CHECK(party_type IN ('customer','supplier','employee','other')),
  code        TEXT NOT NULL,                       -- mã đối tượng (theo company + loại)
  name        TEXT NOT NULL,
  tax_code    TEXT,                                -- mã số thuế (KH/NCC)
  phone       TEXT,
  email       TEXT,
  address     TEXT,
  status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
  deleted_at  TEXT,                                -- soft-delete
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, party_type, code),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_parties_company_type   ON parties(company_id, party_type);
CREATE INDEX IF NOT EXISTS idx_parties_company_status ON parties(company_id, status);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0002_parties.sql (CUSTOMER_DB)
-- =====================================================================
