-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0031_timesheets.sql
-- CHẤM CÔNG (doc 49 §8): danh mục Ký hiệu chấm công + bảng chấm công tháng
-- (ký hiệu theo ngày → tổng hợp công). NON-DESTRUCTIVE (bảng mới).
-- =====================================================================

-- Ký hiệu chấm công (khuôn createLookupRoutes: code/name/status/note/deleted_at + extra).
CREATE TABLE IF NOT EXISTS timesheet_symbols (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  code        TEXT NOT NULL,          -- ký hiệu (+, P, KL, Ô, H...)
  name        TEXT,                   -- diễn giải
  pay_rate    INTEGER,                -- tỷ lệ hưởng lương (%×100): 10000 = 100%, 5000 = 50%
  is_default  INTEGER,                -- 1 = ký hiệu mặc định (đủ công)
  is_half_day INTEGER,               -- 1 = nửa ngày
  status      TEXT NOT NULL DEFAULT 'active',
  note        TEXT,
  deleted_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_timesheet_symbols ON timesheet_symbols(company_id);

-- Bảng chấm công 1 nhân viên / 1 tháng — ký hiệu 31 ngày lưu JSON + tổng công đã tính.
CREATE TABLE IF NOT EXISTS timesheets (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id),
  employee_id TEXT NOT NULL REFERENCES parties(id),
  year        INTEGER NOT NULL,
  month       INTEGER NOT NULL,
  days        TEXT,                   -- JSON mảng 31 ký hiệu (code) theo ngày, "" = trống
  work_days   REAL NOT NULL DEFAULT 0,-- tổng công = Σ pay_rate(ký hiệu)/10000
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, employee_id, year, month)
);
CREATE INDEX IF NOT EXISTS idx_timesheets_period ON timesheets(company_id, year, month);
-- =====================================================================
-- Hết 0031_timesheets.sql — 2 bảng + 2 index.
-- =====================================================================
