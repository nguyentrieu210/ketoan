# 41_UNIFY_APPWEB_ACCOUNTING_PLAN — Hợp nhất 3 mảnh về 1 stack

Ngày: 2026-07-07 · Hướng đã chốt: **1 stack Cloudflare/React/shadcn (chuẩn AppWeb)**;
**port kế toán từ vn_accounting (Frappe) sang Cloudflare/D1** (dùng làm SPEC, không port 1-1).

## 1. Kiến trúc đích

Một stack DUY NHẤT: **Cloudflare Worker (Hono REST) + Static Assets phục vụ SPA React+Vite+TS+shadcn/ui**,
data **D1** (+ R2 cho chứng từ gốc). Nền = **Hello world** (đã LIVE Phase 10: metadata engine +
dynamic CRUD + RBAC + audit + auth) được **chuẩn hoá vào `C:\AppWeb`** như app/nền tảng con theo App Factory.

**Mô hình port kế toán (LAI — ranh giới bất biến):**
- **Danh mục / master data phẳng** (COA, đối tượng công nợ, cost center, ngân hàng, tiền tệ, thuế suất,
  kỳ kế toán, 3 Accounting Dimension VN…) → khai báo **DOCTYPE qua Metadata Engine** → validate/RBAC/audit/search **miễn phí, không code bảng tay**.
- **Chứng từ (header–lines) + Sổ + Báo cáo tổng hợp** → **bảng cứng + service tay** (engine không có child table / posting / aggregate).
- **vn_accounting chỉ là SPEC** (41 file `_verify_*.py` = kịch bản bút toán + số kỳ vọng). Engine kế toán kép
  (GL cân Nợ/Có, stock ledger, tính giá xuất kho, khấu hao, đối chiếu) mà ERPNext vốn lo → **phải tự viết lại**.

## 2. Sự thật cần nhớ (đừng ảo tưởng)

- **Đạt "MISA đầy đủ" là dự án XL nhiều tháng.** Parity 77% của vn_accounting KHÔNG phản ánh khối lượng vì
  giá trị thật nằm ở engine ERPNext — bên mình phải viết lại.
- Metadata engine **chỉ làm entity phẳng** → chứng từ giao dịch buộc code tay.
- **~118 báo cáo** là SQL trên Frappe/MariaDB → phải thiết kế lại schema + query cho D1 (SQLite).
- **HĐĐT pháp lý** (ký số, XML, truyền CQT qua T-VAN) BLOCKED chờ đối tác — ngoài scope code.
- Chuẩn TT99 (COA 184 TK, BCTC 126 chỉ tiêu) đang DRAFT → cần **kế toán trưởng ký xác nhận** trước khi dùng thật.

## 3. Lộ trình 6 pha

```txt
Pha 0  Chuẩn hoá nền (Layer A): Hello world -> khuôn AppWeb (gates+CI+branch protection
       + shadcn UI kit + screen contracts + BRD duyệt). CHƯA động kế toán.
Pha 1  Vá nợ kỹ thuật accounting_lite + dựng lõi kế toán kép chuẩn (số nguyên, post transaction,
       reverse có trace, auto-số chứng từ, PATCH draft).
Pha 2  LÕI (P0): master data/dimension (metadata) + COA TT99 + kỳ kế toán + GL/Journal/sổ cái
       + khoá sổ rolling-date + kết chuyển lãi lỗ.
Pha 3  Nghiệp vụ trên GL (P1): tiền mặt/NH -> AR/AP + bù trừ -> thuế GTGT -> CCDC/trả trước
       -> BCTC (B01/B02/B03/B09) -> số dư đầu kỳ/chuyển đổi.
Pha 4  Bổ trợ (P2): tạm ứng NV, khế ước vay, ngân sách/pricing/cashflow, phân tích + đối chiếu, payroll.
Pha 5  Phụ thuộc nặng engine (P3, XL): kho + tính giá xuất kho (engine mới) -> giá thành -> TSCĐ/khấu hao
       -> sales/purchase chain -> hợp đồng -> HĐĐT + thuế TNDN/TNCN/TTĐB. Chốt phương pháp giá TRƯỚC.
```

## 4. Backlog kế toán (map vn_accounting → module Cloudflare)

| Ưu tiên | Domain | Module đích | Effort | Cách làm |
|---|---|---|---|---|
| P0 | Danh mục + 3 Dimension VN + KH/NCC/Item/NV | Metadata + Dynamic CRUD (doctype) | S | metadata-driven |
| P0 | COA TT99 (184 TK loại 1-9) | accounts (bảng cứng) + seed JSON | M | code tay + data-driven |
| P0 | Kỳ kế toán / niên độ + số dư đầu kỳ | FiscalYear doctype + lớp kỳ | M | lai |
| P0 | GL / Sổ cái (Journal, GL entry, NKC, cân đối TK) | vouchers/_lines + GL entries | L | code tay engine kép |
| P0 | Khoá sổ rolling-date + kết chuyển lãi lỗ (→911→4212) | Module closing mới | M | code tay |
| P1 | Tiền mặt (quỹ) + tiền gửi NH | Voucher RV/PV trên GL | M | code tay |
| P1 | Công nợ AR (tuổi nợ, đối trừ, đối chiếu) | Module AR (subledger) | L | code tay |
| P1 | Công nợ AP + bù trừ 131↔331 | Module AP (subledger) | L | code tay |
| P1 | Thuế GTGT (tờ khai 01, bảng kê, kết chuyển) | Module tax | L | lai |
| P1 | CCDC & chi phí trả trước (242) | Module CCDC/prepaid | M | lai |
| P1 | BCTC B01/B02/B03/B09 | Module FS (template + engine) | L | lai |
| P1 | Số dư đầu kỳ + chuyển đổi TT200→TT99 | Module import/conversion | M | lai |
| P2 | Tạm ứng NV (141) | Subledger party=Employee | S | code tay |
| P2 | Khế ước vay + lịch trả + lãi | Module loans | M | lai |
| P2 | Ngân sách + pricing + dự báo dòng tiền | Module budget/pricing/cashflow | S | metadata-driven |
| P2 | Phân tích tài chính + đối chiếu subledger↔GL | Module analysis/recon | M | code tay report |
| P2 | Payroll (lương, BHXH/YT/TN/KPCĐ, TNCN) | Module payroll | L | lai |
| **P3** | **Kho + tính giá xuất kho** | stock ledger (engine MỚI) | **XL** | tự viết engine |
| **P3** | **Giá thành đa phương pháp** | costing (phụ thuộc stock) | **XL** | engine mới |
| P3 | TSCĐ + khấu hao | assets + depreciation schedule | L | engine mới |
| **P3** | **Sales/Purchase chain** | sales/purchase (phụ thuộc stock+tax) | **XL** | engine mới |
| P3 | Hợp đồng + đơn hàng | contract | L | lai |
| P3 | HĐĐT (vòng đời, cấp số) | einvoice (ký số BLOCKED) | L | code tay |
| P3 | Thuế TNDN 03 / TNCN 05 / TTĐB | tax mở rộng | M | metadata-driven |

## 5. Việc làm NGAY (firstSteps)

1. **[Cần user chốt]** GIỮ code Hello world Phase 1-10 (đang LIVE prod) + activate-gates, hay scaffold sạch? (không có git để rollback) + tên thư mục sibling dưới `C:\AppWeb`.
2. `node ../templates/activate-gates.mjs` → verify.mjs + CI + .gitignore + git init; bật branch protection main (status check `verify`); chuyển secret sang `.env.local`.
3. Viết **BRD 360° 9 phần** cho module Accounting core trình user DUYỆT trước khi build lại UI.
4. **VÁ 5 nợ kỹ thuật accounting_lite:** post D1 batch/transaction · cân đối số nguyên (đồng) thay float · cancel→bút toán đảo có trace · sửa bug `fiscal_year_id` (đọc `fy.id`) · auto-số chứng từ + PATCH draft.
5. Trích SPEC từ vn_accounting: `vn_tt99_coa.json` (184 TK), `fs_engine.py` (BCTC), `utils/closing.py` (khoá sổ), setup dimensions → làm data model cho D1.
6. Khai báo DOCTYPE bộ master data đầu (3 Dimension VN + đối tượng công nợ + cost center) để chứng minh đòn bẩy metadata.

## 6. Quyết định treo (chốt trước khi vào pha liên quan)

- Phương pháp **giá xuất kho** (Moving Average / BQ cuối kỳ / đích danh) — trước Pha 5.
- Workflow phê duyệt chứng từ; hợp nhất BCTC nhiều công ty.
- Đối tác **T-VAN** cho HĐĐT (pháp lý).
- Kế toán trưởng xác nhận ~70 điểm chuẩn TT99.

> Nguồn: khảo sát 3 mảnh (AppWeb factory / vn_accounting scope / Hello world engine) + tổng hợp, 2026-07-07.
