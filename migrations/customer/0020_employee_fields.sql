-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0020_employee_fields.sql
-- FORM NHÂN VIÊN 1:1 MISA: bổ sung field hồ sơ nhân viên vào parties +
-- bảng con employee_dependents (người phụ thuộc giảm trừ TNCN).
-- CHỈ ADD COLUMN nullable + bảng mới → NON-DESTRUCTIVE. Áp cho party_type='employee'
-- (cột nullable nên KH/NCC bỏ trống, không ảnh hưởng).
-- =====================================================================

-- Thông tin cá nhân
ALTER TABLE parties ADD COLUMN birth_date       TEXT;      -- ngày sinh YYYY-MM-DD
ALTER TABLE parties ADD COLUMN gender           TEXT;      -- 'male' | 'female'
ALTER TABLE parties ADD COLUMN department_id    TEXT;      -- FK departments (đơn vị)
ALTER TABLE parties ADD COLUMN job_title        TEXT;      -- chức danh
ALTER TABLE parties ADD COLUMN id_issue_date    TEXT;      -- ngày cấp CMND/CCCD
ALTER TABLE parties ADD COLUMN id_issue_place   TEXT;      -- nơi cấp
ALTER TABLE parties ADD COLUMN passport_number  TEXT;      -- số hộ chiếu
ALTER TABLE parties ADD COLUMN landline         TEXT;      -- điện thoại cố định

-- Tiền lương / bảo hiểm / thuế TNCN (nhân viên) — payroll mặc định lấy từ đây.
ALTER TABLE parties ADD COLUMN base_salary        INTEGER;  -- lương thỏa thuận (VND)
ALTER TABLE parties ADD COLUMN salary_coefficient INTEGER;  -- hệ số lương ×1000 (giữ INTEGER)
ALTER TABLE parties ADD COLUMN insurance_salary   INTEGER;  -- lương đóng bảo hiểm (VND)
ALTER TABLE parties ADD COLUMN allowance          INTEGER;  -- phụ cấp (VND)
ALTER TABLE parties ADD COLUMN personal_tax_code  TEXT;     -- MST cá nhân (TNCN)
ALTER TABLE parties ADD COLUMN dependents_count   INTEGER;  -- số người phụ thuộc giảm trừ
ALTER TABLE parties ADD COLUMN contract_type      TEXT;     -- loại HĐ: labor/probation/piecework/collaborator
ALTER TABLE parties ADD COLUMN salary_account_id  TEXT;     -- TK chi lương ngầm định (334/tiền)

-- Tài khoản ngân hàng chi lương (bank_account số TK đã có ở 0016)
ALTER TABLE parties ADD COLUMN bank_id          TEXT;      -- FK banks
ALTER TABLE parties ADD COLUMN bank_branch      TEXT;      -- chi nhánh

-- Dual-role (header "Là khách hàng"/"Là nhà cung cấp") — lưu cờ; cross-listing để sau.
ALTER TABLE parties ADD COLUMN is_customer      INTEGER;
ALTER TABLE parties ADD COLUMN is_supplier      INTEGER;

-- Người phụ thuộc giảm trừ gia cảnh (TNCN) — 1 nhân viên nhiều người.
CREATE TABLE IF NOT EXISTS employee_dependents (
  id             TEXT PRIMARY KEY,
  company_id     TEXT NOT NULL,
  employee_id    TEXT NOT NULL REFERENCES parties(id),
  full_name      TEXT NOT NULL,
  relationship   TEXT,                                  -- quan hệ: con/vợ/chồng/cha/mẹ…
  tax_code       TEXT,                                  -- MST người phụ thuộc
  birth_date     TEXT,
  deduction_from TEXT,                                  -- giảm trừ từ (YYYY-MM)
  deduction_to   TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_emp_dependents ON employee_dependents(company_id, employee_id);
-- =====================================================================
-- Hết 0020_employee_fields.sql — 20 ADD COLUMN nullable + bảng employee_dependents.
-- =====================================================================
