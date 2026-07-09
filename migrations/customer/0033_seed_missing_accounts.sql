-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0033_seed_missing_accounts.sql
-- SEED các TK TT99 còn thiếu ở COA tối giản mà nghiệp vụ mới (doc 49/50) cần:
--   1381 (tài sản thiếu chờ xử lý) · 3381 (tài sản thừa) — Kiểm kê kho
--   412  (chênh lệch đánh giá lại)                        — Đánh giá lại TSCĐ
--   3334 (thuế TNDN) · 3335 (thuế TNCN) · 8211 (CP thuế TNDN) — Thuế
-- Áp cho MỌI company đang có COA. IDEMPOTENT: chỉ thêm khi company CHƯA có
-- account_code đó (guard NOT EXISTS theo (company_id, account_code) — tránh vỡ
-- UNIQUE + chạy lại an toàn). TK chi tiết (is_group=0), parent NULL (app tra theo
-- tiền tố account_number nên không cần cây).
-- =====================================================================

INSERT INTO accounts (id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, nature, created_at, updated_at)
SELECT 'acc_s33_1381_' || c.company_id, c.company_id, '1381', '1381', 'Tài sản thiếu chờ xử lý', 'asset', 'Asset', NULL, 0, 'VND', 'active', 'debit', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM (SELECT DISTINCT company_id FROM accounts) c
 WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.company_id = c.company_id AND a.account_code = '1381');

INSERT INTO accounts (id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, nature, created_at, updated_at)
SELECT 'acc_s33_3381_' || c.company_id, c.company_id, '3381', '3381', 'Tài sản thừa chờ xử lý', 'liability', 'Liability', NULL, 0, 'VND', 'active', 'credit', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM (SELECT DISTINCT company_id FROM accounts) c
 WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.company_id = c.company_id AND a.account_code = '3381');

INSERT INTO accounts (id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, nature, created_at, updated_at)
SELECT 'acc_s33_412_' || c.company_id, c.company_id, '412', '412', 'Chênh lệch đánh giá lại tài sản', 'equity', 'Equity', NULL, 0, 'VND', 'active', 'credit', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM (SELECT DISTINCT company_id FROM accounts) c
 WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.company_id = c.company_id AND a.account_code = '412');

INSERT INTO accounts (id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, nature, created_at, updated_at)
SELECT 'acc_s33_3334_' || c.company_id, c.company_id, '3334', '3334', 'Thuế thu nhập doanh nghiệp', 'liability', 'Liability', NULL, 0, 'VND', 'active', 'credit', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM (SELECT DISTINCT company_id FROM accounts) c
 WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.company_id = c.company_id AND a.account_code = '3334');

INSERT INTO accounts (id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, nature, created_at, updated_at)
SELECT 'acc_s33_3335_' || c.company_id, c.company_id, '3335', '3335', 'Thuế thu nhập cá nhân', 'liability', 'Liability', NULL, 0, 'VND', 'active', 'credit', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM (SELECT DISTINCT company_id FROM accounts) c
 WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.company_id = c.company_id AND a.account_code = '3335');

INSERT INTO accounts (id, company_id, account_code, account_number, account_name, account_type, root_type, parent_account_id, is_group, currency, status, nature, created_at, updated_at)
SELECT 'acc_s33_8211_' || c.company_id, c.company_id, '8211', '8211', 'Chi phí thuế TNDN hiện hành', 'expense', 'Expense', NULL, 0, 'VND', 'active', 'debit', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM (SELECT DISTINCT company_id FROM accounts) c
 WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.company_id = c.company_id AND a.account_code = '8211');
-- =====================================================================
-- Hết 0033_seed_missing_accounts.sql — 6 TK chi tiết, idempotent theo account_code.
-- =====================================================================
