-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0030_asset_events.sql
-- TSCĐ nghiệp vụ mở rộng (doc 49 §7): Điều chuyển (đổi bộ phận sử dụng) ·
-- Đánh giá lại (điều chỉnh nguyên giá, GL 211↔412) · Kiểm kê (ghi nhận đếm).
-- NON-DESTRUCTIVE: ADD COLUMN + 1 bảng lịch sử sự kiện.
-- =====================================================================

-- Bộ phận sử dụng + lũy kế chênh lệch đánh giá lại.
ALTER TABLE fixed_assets ADD COLUMN department_id   TEXT;    -- bộ phận/phòng ban sử dụng (FK departments)
ALTER TABLE fixed_assets ADD COLUMN revalued_amount INTEGER; -- lũy kế chênh lệch đánh giá lại (đồng, +/−)

-- Lịch sử sự kiện tài sản (điều chuyển / đánh giá lại / kiểm kê / thanh lý).
CREATE TABLE IF NOT EXISTS asset_events (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id),
  asset_id     TEXT NOT NULL REFERENCES fixed_assets(id),
  event_type   TEXT NOT NULL,          -- transfer | revalue | stocktake | disposal
  event_date   TEXT,
  amount       INTEGER,                -- chênh lệch (đánh giá lại) hoặc NULL
  from_ref     TEXT,                   -- bộ phận cũ / giá trị cũ
  to_ref       TEXT,                   -- bộ phận mới / giá trị mới
  note         TEXT,
  voucher_id   TEXT,                   -- chứng từ GL (đánh giá lại), NULL nếu không hạch toán
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_asset_events ON asset_events(company_id, asset_id, created_at);
-- =====================================================================
-- Hết 0030_asset_events.sql — 2 ADD COLUMN + 1 bảng lịch sử + 1 index.
-- =====================================================================
