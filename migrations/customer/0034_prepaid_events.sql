-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0034_prepaid_events.sql
-- CCDC / Chi phí trả trước (242) nghiệp vụ mở rộng (doc 54): Điều chuyển (đổi bộ
-- phận + TK chi phí phân bổ) · Điều chỉnh (đổi số kỳ phân bổ còn lại) · Kiểm kê.
-- Gương asset_events (0030). NON-DESTRUCTIVE: ADD COLUMN + 1 bảng lịch sử.
-- =====================================================================

ALTER TABLE prepaid_expenses ADD COLUMN department_id TEXT;  -- bộ phận sử dụng (FK departments)

CREATE TABLE IF NOT EXISTS prepaid_events (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id),
  prepaid_id   TEXT NOT NULL REFERENCES prepaid_expenses(id),
  event_type   TEXT NOT NULL,          -- transfer | adjust | stocktake
  event_date   TEXT,
  from_ref     TEXT,                   -- bộ phận cũ / số kỳ cũ
  to_ref       TEXT,                   -- bộ phận mới / số kỳ mới
  note         TEXT,
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_prepaid_events ON prepaid_events(company_id, prepaid_id, created_at);
-- =====================================================================
-- Hết 0034_prepaid_events.sql — 1 ADD COLUMN + 1 bảng lịch sử + 1 index.
-- =====================================================================
