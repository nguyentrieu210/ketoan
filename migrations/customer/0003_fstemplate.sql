-- =====================================================================
-- KeToan · CUSTOMER_DB · Migration 0003_fstemplate.sql
-- FSTemplate — mẫu Báo cáo tài chính (BCTC) chuẩn TT99, dùng cho engine
-- báo cáo generic (doc 45 Mục 10.2). B01 = Báo cáo tình hình tài chính (CĐKT),
-- B02 = Báo cáo kết quả hoạt động kinh doanh (KQKD).
--
-- Quy ước (bám 0001/0002):
--   * Template là CHUẨN TT99 dùng chung TOÀN instance → KHÔNG có company_id.
--   * Chỉ số dư (manual override) mới theo company: fs_manual_values.
--   * Tiền = INTEGER (đồng VND); id = TEXT; thời gian = TEXT ISO-8601 UTC.
--   * Diễn giải công thức từng chỉ tiêu bằng formula_type:
--       - 'account_balance': số dư TK theo account_prefixes + balance_side
--            (DU_NO = số dư Nợ = max(net,0); DU_CO = số dư Có = max(-net,0);
--             NET = net = SUM(debit-credit)). Dùng cho 131/331 lưỡng tính.
--       - 'sum_ma_so': tổng các mã số con (sum_ma_so, comma list) — mỗi con
--            góp theo dấu (sign) của chính nó → cho phép cộng/trừ (KQKD).
--       - 'manual': "Nhập tay" — đọc fs_manual_values (fallback 0).
--   * sign: dấu đóng góp của dòng vào 'sum_ma_so' cha (+1 cộng, -1 trừ).
-- =====================================================================
PRAGMA foreign_keys = OFF;   -- an toàn khi migration không chạy trong 1 transaction

-- --- DROP (con -> cha) để re-runnable trên môi trường greenfield ---
DROP TABLE IF EXISTS fs_manual_values;
DROP TABLE IF EXISTS fs_template_lines;
DROP TABLE IF EXISTS fs_templates;

-- ---------------------------------------------------------------------
-- fs_templates — danh mục mẫu BCTC chuẩn TT99 (global, KHÔNG theo company).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fs_templates (
  code       TEXT PRIMARY KEY,                       -- 'B01' | 'B02' (mã mẫu BCTC)
  name       TEXT NOT NULL,                          -- tên báo cáo
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ---------------------------------------------------------------------
-- fs_template_lines — từng chỉ tiêu (mã số) của mẫu; công thức data-driven.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fs_template_lines (
  id               TEXT PRIMARY KEY,
  template_code    TEXT NOT NULL,                    -- fs_templates.code
  ma_so            TEXT NOT NULL,                    -- mã số chỉ tiêu (vd '110','270','01','60')
  label            TEXT NOT NULL,                    -- tên chỉ tiêu
  indent           INTEGER NOT NULL DEFAULT 0,       -- thụt lề cột 0 (drill/cây)
  is_bold          INTEGER NOT NULL DEFAULT 0 CHECK(is_bold IN (0,1)),  -- 1 = dòng tổng in đậm
  sign             INTEGER NOT NULL DEFAULT 1,       -- dấu đóng góp vào 'sum_ma_so' cha (+1/-1)
  formula_type     TEXT NOT NULL CHECK(formula_type IN ('account_balance','sum_ma_so','manual')),
  account_prefixes TEXT,                             -- comma list tiền tố số hiệu TK (vd '111,112')
  balance_side     TEXT CHECK(balance_side IN ('DU_NO','DU_CO','NET') OR balance_side IS NULL),
  sum_ma_so        TEXT,                             -- comma list mã số con (formula_type='sum_ma_so')
  sort_order       INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (template_code) REFERENCES fs_templates(code)
);
CREATE INDEX IF NOT EXISTS idx_fs_lines_template ON fs_template_lines(template_code, sort_order);

-- ---------------------------------------------------------------------
-- fs_manual_values — số nhập tay ("Nhập tay") theo từng company + niên độ.
-- Override cho các dòng formula_type='manual'. UNIQUE để upsert.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fs_manual_values (
  id             TEXT PRIMARY KEY,
  company_id     TEXT NOT NULL,                      -- pháp nhân sở hữu số nhập tay
  template_code  TEXT NOT NULL,                      -- 'B01' | 'B02'
  ma_so          TEXT NOT NULL,                      -- mã số chỉ tiêu
  fiscal_year_id TEXT,                               -- niên độ (nullable = áp mọi kỳ)
  amount         INTEGER NOT NULL DEFAULT 0,         -- đồng VND
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(company_id, template_code, ma_so, fiscal_year_id),
  FOREIGN KEY (company_id) REFERENCES companies(id)
);
CREATE INDEX IF NOT EXISTS idx_fs_manual_company ON fs_manual_values(company_id, template_code, fiscal_year_id);

-- ---------------------------------------------------------------------
-- SEED — mẫu chuẩn TT99 (tập chỉ tiêu cốt lõi để tổng khớp, không đủ 126 dòng).
-- ---------------------------------------------------------------------
INSERT INTO fs_templates (code, name, sort_order) VALUES
  ('B01', 'Báo cáo tình hình tài chính', 1),
  ('B02', 'Báo cáo kết quả hoạt động kinh doanh', 2);

-- B01 — CĐKT (dùng số dư đến ngày: as_of). TÀI SẢN dư Nợ; NGUỒN VỐN dư Có.
INSERT INTO fs_template_lines
  (id, template_code, ma_so, label, indent, is_bold, sign, formula_type, account_prefixes, balance_side, sum_ma_so, sort_order) VALUES
  ('fsl_b01_110','B01','110','Tiền và các khoản tương đương tiền',0,0,1,'account_balance','111,112','DU_NO',NULL,10),
  ('fsl_b01_130','B01','130','Các khoản phải thu',0,0,1,'account_balance','131','DU_NO',NULL,20),
  ('fsl_b01_140','B01','140','Hàng tồn kho',0,0,1,'account_balance','15','DU_NO',NULL,30),
  ('fsl_b01_150','B01','150','Tài sản cố định',0,0,1,'account_balance','21','DU_NO',NULL,40),
  ('fsl_b01_270','B01','270','TỔNG CỘNG TÀI SẢN',0,1,1,'sum_ma_so',NULL,NULL,'110,130,140,150',50),
  ('fsl_b01_310','B01','310','Phải trả người bán',0,0,1,'account_balance','331','DU_CO',NULL,60),
  ('fsl_b01_340','B01','340','Vay và nợ thuê tài chính',0,0,1,'account_balance','34','DU_CO',NULL,70),
  ('fsl_b01_410','B01','410','Vốn góp của chủ sở hữu',0,0,1,'account_balance','411','DU_CO',NULL,80),
  ('fsl_b01_421','B01','421','Lợi nhuận sau thuế chưa phân phối',0,0,1,'account_balance','421','DU_CO',NULL,90),
  ('fsl_b01_440','B01','440','TỔNG CỘNG NGUỒN VỐN',0,1,1,'sum_ma_so',NULL,NULL,'310,340,410,421',100);

-- B02 — KQKD (dùng phát sinh trong kỳ: from..to, LOẠI chứng từ chạm 911).
--   Doanh thu (5xx) = DU_CO (+); Chi phí (6xx/8xx) = DU_NO, sign -1 để trừ.
INSERT INTO fs_template_lines
  (id, template_code, ma_so, label, indent, is_bold, sign, formula_type, account_prefixes, balance_side, sum_ma_so, sort_order) VALUES
  ('fsl_b02_01','B02','01','Doanh thu bán hàng và cung cấp dịch vụ',0,0,1,'account_balance','511','DU_CO',NULL,10),
  ('fsl_b02_02','B02','02','Các khoản giảm trừ doanh thu',1,0,-1,'account_balance','521','DU_NO',NULL,20),
  ('fsl_b02_10','B02','10','Doanh thu thuần về bán hàng và cung cấp dịch vụ',0,1,1,'sum_ma_so',NULL,NULL,'01,02',30),
  ('fsl_b02_11','B02','11','Giá vốn hàng bán',1,0,-1,'account_balance','632','DU_NO',NULL,40),
  ('fsl_b02_20','B02','20','Lợi nhuận gộp về bán hàng và cung cấp dịch vụ',0,1,1,'sum_ma_so',NULL,NULL,'10,11',50),
  ('fsl_b02_21','B02','21','Doanh thu hoạt động tài chính',1,0,1,'account_balance','515','DU_CO',NULL,60),
  ('fsl_b02_22','B02','22','Chi phí tài chính',1,0,-1,'account_balance','635','DU_NO',NULL,70),
  ('fsl_b02_24','B02','24','Chi phí quản lý kinh doanh',1,0,-1,'account_balance','642','DU_NO',NULL,80),
  ('fsl_b02_30','B02','30','Lợi nhuận thuần từ hoạt động kinh doanh',0,1,1,'sum_ma_so',NULL,NULL,'20,21,22,24',90),
  ('fsl_b02_31','B02','31','Thu nhập khác',1,0,1,'account_balance','711','DU_CO',NULL,100),
  ('fsl_b02_32','B02','32','Chi phí khác',1,0,-1,'account_balance','811','DU_NO',NULL,110),
  ('fsl_b02_40','B02','40','Lợi nhuận khác',0,1,1,'sum_ma_so',NULL,NULL,'31,32',120),
  ('fsl_b02_50','B02','50','Tổng lợi nhuận kế toán trước thuế',0,1,1,'sum_ma_so',NULL,NULL,'30,40',130),
  ('fsl_b02_51','B02','51','Chi phí thuế thu nhập doanh nghiệp',1,0,-1,'account_balance','821','DU_NO',NULL,140),
  ('fsl_b02_60','B02','60','Lợi nhuận sau thuế thu nhập doanh nghiệp',0,1,1,'sum_ma_so',NULL,NULL,'50,51',150);

PRAGMA foreign_keys = ON;
-- =====================================================================
-- Hết 0003_fstemplate.sql (CUSTOMER_DB) — 3 bảng FSTemplate + seed B01/B02
-- =====================================================================
