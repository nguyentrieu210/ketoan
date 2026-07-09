# Changelog — Kế Toán

## 0.42.0 — Audit hardening: bảo mật + đúng-sai số liệu (2026-07-09)

Vá 10 phát hiện từ đợt audit toàn diện (thuần code, KHÔNG migration).

### Bảo mật
- **Cô lập tenant (P0)**: `POST/DELETE /companies/:id/users` thêm guard `userHasCompany` (cả path id lẫn company đích) — chặn admin 1 công ty tự nâng quyền `'*'` hoặc gán chéo sang khách khác.
- `/api/setup` **bắt buộc** `SETUP_TOKEN` (chưa cấu hình → 403), không còn mở ẩn danh.
- `bank_accounts`: chỉ Kế toán trưởng / quản trị được thêm-sửa-xóa (segregation of duties).
- Login chống user-enumeration (verify mật khẩu trước, chỉ lộ trạng thái khóa sau); PBKDF2 100k→210k vòng cho hash mới.
- `.gitignore` chặn `backup*.sql` (export D1 chứa dữ liệu khách).

### Đúng-sai số liệu
- **Giá vốn bán hàng**: pre-check tồn cộng dồn theo (item, kho) trước khi ghi doanh thu — hết cảnh nhiều dòng cùng mặt hàng làm thiếu giá vốn, lãi gộp ảo.
- **Kiểm kê kho**: guard làm tròn khi đếm về 0 + clamp — không còn tồn "qty=0 nhưng value≠0", không đẩy TK 156 âm.
- **Thuế TNDN**: loại chứng từ kết chuyển 911 khỏi phép tính lãi — sau khóa kỳ không còn ra lãi=0/thuế=0 sai.
- **Bảng CĐKT**: cộng lãi/lỗ trong kỳ chưa kết chuyển vào vốn chủ → cờ `balanced` đúng ở mọi thời điểm.
- Cảnh báo khi bật khóa sổ tự động với offset nhỏ.

## 0.2.0 — Accounting Core spec-complete (2026-07-08)

Hoàn thiện toàn bộ **spec lõi** (docs/design 42–45, bám MISA) trước khi deploy.

### Sửa đúng-sai (P0)
- **Cổng duyệt khi POST**: chứng từ `draft` tới ngưỡng `approval_rules` bị chặn ghi sổ (`422 APPROVAL_REQUIRED`) — trước đây bypass được duyệt đa cấp.
- **Kết chuyển (period-allocation)**: khớp lại hợp đồng FE↔BE (`debit_account_id`/`_number` + `summary.profit`) — preview hiện TK, commit không còn `VALIDATION_ERROR`.
- **Hạn mức hủy**: `general_accountant` hủy chứng từ tới ngưỡng cần Kế toán trưởng → `403 CANCEL_LIMIT_EXCEEDED`; chief hủy mọi mức.
- **Reject** đúng role-gate cấp hiện hành + ghi đúng `level`/`role` (thay vì `level=0`).
- **Voucher GET**: trả `approvals[]` (timeline) + `is_locked` (list & detail) + lines kèm số hiệu/tên TK.
- **Cấp số chứng từ**: pre-read + CAS + hàng rào `UNIQUE` + retry — chống trùng khi concurrent, không rò số khi batch fail.
- **Bảng cân đối phát sinh**: mang **số dư đầu kỳ** (luỹ kế GL trước ngày `from`) → dư cuối đúng khi nhiều kỳ.

### Bổ sung backend (đủ 50 endpoint spec)
- Fiscal-years (list/create/close) + `POST /periods/generate` (12 tháng / 4 quý, idempotent).
- Auto-close sổ rolling-date: `PATCH /books-closing/auto` + Cron `scheduled` (giờ VN) + `GET /books-closing/log`.
- Số dư đầu kỳ: `GET /opening/status`, `POST /opening` (nhập tay), `POST /opening/import` (Excel, validate lỗi từng dòng). Cột `is_opening`.
- Công ty: xóa mềm (`COMPANY_IN_USE`), gán user (`/companies/:id/users`), `?seed_coa=true` seed COA TT99, `PATCH` (thay PUT).
- `GET /vouchers/:id/audit` (nhật ký before/after) + `GET /sequences` (quy tắc đánh số).
- **Report engine generic** `GET /reports/:code` (`TRIAL_BALANCE·GL·B01·B02·B03`) trả `{columns,rows,summary}` + `/financial-statements`. **BCTC data-driven** qua FSTemplate (B01 CĐKT / B02 KQKD, `:DU_NO`/`:DU_CO` cho 131/331, loại 911). COA seed đầy đủ (~30 TK TT99).

### Frontend (bám UX MISA)
- Workspace Chứng từ (tab) + 3 KPI + split Thu/Chi + bulk-action bar + **Peek Sheet** + "Lập bản đảo" (REV) + Xuất Excel + ẩn/hiện cột.
- Form phiếu: party Combobox + thêm nhanh (F9), loại-phiếu tự định khoản, breadcrumb, banner khóa, Ctrl+S, cảnh báo rời trang, **timeline duyệt**.
- Dashboard: aging AR/AP, donut cơ cấu, setup-checklist, KPI (nháp, ngày khóa sổ), kỳ tùy chọn.
- Số dư đầu kỳ: thẻ nhóm + cân đối realtime + **wizard Excel 4 bước**.
- **Report Center** master-detail + viewer generic (columns/rows) + ⭐ + Đã lưu + Xuất Excel/In thật.
- Masters Hub: bảng quy tắc đánh số; Topbar: niên độ + chuông; Command palette nhóm "Tạo chứng từ"; màn Ngân hàng (số dư 112 + chứng từ + đối chiếu[frame]); màn **Quản trị hạn mức duyệt**.

### Cứng hóa sau review đối kháng (14 bug, workflow 6 chiều × verify)
- **Ledger integrity (race)**: post/cancel dùng `INSERT…SELECT…WHERE EXISTS(voucher còn postable)` + kiểm header changes → double-click/concurrent KHÔNG nhân đôi GL; cấp số atomic (bỏ CAS lỗi).
- **Duyệt**: POSITIONAL đúng spec §4.3 (nhiều rule cùng cấp đều phải duyệt) + xóa vết duyệt khi resubmit (reject/sửa rồi gửi lại phải duyệt lại từ cấp 1); form ghi sổ voucher `approved` không PATCH lại.
- **BCTC**: B01 giữ dấu (lỗ 421 = âm, cân 270=440); B02 xoá kỳ → khoanh về niên độ (không cộng cả đời).
- **Khác**: opening ghi sổ fail → xóa draft mồ côi + dry-run không ghi; periods generate theo đúng span niên độ (hỗ trợ niên độ lệch năm); kết chuyển chặn 911 chưa cân về 0; `GET /companies/:id/users` thêm company-scope (chống rò PII); `/api/setup` guard `SETUP_TOKEN` + không rò email owner.

### Kiểm thử
- 40 test API PASS (24 smoke + 7 duyệt + 9 regression); typecheck xanh; E2E trình duyệt thật render live data 0 lỗi console.

## 0.1.0 — (scaffold)
- Khởi tạo khung theo chuẩn AppWeb.
