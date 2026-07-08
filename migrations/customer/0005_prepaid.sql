-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0005_prepaid.sql
-- CÔNG CỤ DỤNG CỤ + CHI PHÍ TRẢ TRƯỚC (TK 242) — phân bổ dần nhiều kỳ.
--
-- Mô hình:
--   * Ghi nhận (register): Nợ 242 (asset_account) / Có <source> = tổng giá trị
--     → 242 được "nạp" giá trị chờ phân bổ (recognition_voucher).
--   * Phân bổ từng kỳ (allocate): Nợ <chi phí 642/641/627> / Có 242 = giá trị kỳ.
--     Kỳ cuối lấy phần dư để tổng phân bổ = đúng tổng (không lệch do làm tròn).
--   * Cả 2 bước ghi sổ qua postVoucher() — tái dùng engine bút toán kép.
--   * Tiền INTEGER (đồng). prepaid_allocations UNIQUE(prepaid_id, period_no) → phân
--     bổ idempotent, không trùng kỳ.
-- =====================================================================
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS prepaid_allocations;
DROP TABLE IF EXISTS prepaid_expenses;

-- ---------------------------------------------------------------------
-- prepaid_expenses — thẻ CCDC / chi phí trả trước cần phân bổ.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prepaid_expenses (
  id                     TEXT PRIMARY KEY,
  company_id             TEXT NOT NULL,
  type                   TEXT NOT NULL CHECK(type IN ('ccdc','prepaid')),   -- công cụ dụng cụ / chi phí trả trước
  code                   TEXT,                                              -- mã (tùy chọn)
  name                   TEXT NOT NULL,
  total_amount           INTEGER NOT NULL,                                  -- tổng giá trị phân bổ (đồng)
  allocation_months      INTEGER NOT NULL,                                  -- số kỳ (tháng) phân bổ, >= 1
  start_date             TEXT NOT NULL,                                     -- kỳ bắt đầu phân bổ (YYYY-MM-DD)

  asset_account_id       TEXT NOT NULL REFERENCES accounts(id),             -- 242 (TK được phân bổ dần)
  expense_account_id     TEXT NOT NULL REFERENCES accounts(id),             -- 642/641/627 (chi phí hàng kỳ)
  source_account_id      TEXT NOT NULL REFERENCES accounts(id),             -- nguồn khi ghi nhận (153/111/331/112)
  recognition_voucher_id TEXT REFERENCES accounting_vouchers(id),           -- chứng từ Nợ 242/Có nguồn

  allocated_amount       INTEGER NOT NULL DEFAULT 0,                        -- lũy kế đã phân bổ
  allocated_periods      INTEGER NOT NULL DEFAULT 0,                        -- số kỳ đã phân bổ
  status                 TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','cancelled')),

  description            TEXT,
  created_by             TEXT,                                              -- users.id (PLATFORM_DB, không FK)
  created_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at             TEXT,
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_prepaid_company ON prepaid_expenses(company_id, type, status);

-- ---------------------------------------------------------------------
-- prepaid_allocations — nhật ký phân bổ từng kỳ (idempotent theo period_no).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prepaid_allocations (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL,
  prepaid_id   TEXT NOT NULL REFERENCES prepaid_expenses(id) ON DELETE CASCADE,
  period_no    INTEGER NOT NULL,                    -- kỳ thứ 1..allocation_months
  posting_date TEXT NOT NULL,
  amount       INTEGER NOT NULL,                    -- giá trị phân bổ kỳ (đồng)
  voucher_id   TEXT REFERENCES accounting_vouchers(id),
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(prepaid_id, period_no),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_prepaid_alloc ON prepaid_allocations(prepaid_id, period_no);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0005_prepaid.sql (CUSTOMER_DB) — 2 bảng: prepaid_expenses + prepaid_allocations
-- =====================================================================
