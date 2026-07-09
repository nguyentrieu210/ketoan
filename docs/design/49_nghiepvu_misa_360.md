# 49 — CÁC PHÂN HỆ NGHIỆP VỤ (MISA AMIS 360° → KeToan)

> **Nguồn:** MISA AMIS Kế toán web (`actapp.misa.vn`), công ty demo **TOKA HOLDING**, chụp
> **2026-07-09** (skill `misa-recon`). Bổ trợ [[48_danhmuc_misa_360]] (Danh mục) + [[47_misa_forms_1to1_backlog]].
> **Đích:** KeToan (React/shadcn + Cloudflare Worker/D1). KeToan ĐÃ có engine kế toán kép + nhiều module
> ([[ketoan-accounting-project]]): Hóa đơn/Thuế, Công nợ, Sổ sách, BCTC, CCDC/242, TSCĐ, Kho, Tạm ứng,
> Payroll, Giá thành. Doc này soi **độ sâu nghiệp vụ MISA** để tìm delta.
> **Phạm vi lượt này:** quét breadth toàn bộ phân hệ nghiệp vụ trong 1 lượt — mỗi phân hệ: workspace +
> loại chứng từ + form chính (header/lưới) + bút toán + luồng + báo cáo + gap. Chi tiết từng nút của mọi
> loại chứng từ = đợt sâu sau.

> **✅ TRẠNG THÁI 2026-07-09 — ĐÃ LÀM CORE các gap ưu tiên §14B:** §5 Kho Chuyển kho +
> Kiểm kê (v0.32.0, không cần migration — dùng schema kho sẵn có) · §7 TSCĐ Điều
> chuyển + Đánh giá lại + Kiểm kê (v0.33.0, mig 0030) · §9 Thuế 03/TNDN + 05/QTT-TNCN +
> Giấy nộp tiền (v0.34.0) · §8 Payroll Chấm công (v0.35.0, mig 0031) · §14B-1 Bán hàng đa
> chứng từ + giá vốn tự động = doc 50 (v0.36.0, mig 0032). **CÒN [phase sau]:** CCDC §6
> điều chuyển/kiểm kê, chuỗi Báo giá→Đơn hàng→Hợp đồng, khế ước vay/cho vay, đối chiếu NH +
> e-banking, HĐĐT pháp lý (T-VAN), 5 pp giá thành còn lại, chế độ làm việc theo vai, AVA-AI.

## 0. Bản đồ phân hệ nghiệp vụ (sidebar + URL)
| Phân hệ | URL | KeToan |
|---|---|---|
| Tổng quan (Dashboard) | `/app/Overview` | ✓ |
| AVA Kế toán (AI) | `/app/AVA` | ✗ (trợ lý AI) |
| **Tiền mặt (Quỹ)** | `/app/CA` | ✓ (vouchers 111) |
| **Tiền gửi (Ngân hàng)** | `/app/BA` | ✓ (vouchers 112) |
| **Mua hàng** | `/app/PU` | ✓ (invoices purchase) |
| **Bán hàng** | `/app/SA` | ✓ (invoices sales) |
| **Quản lý hóa đơn (HĐĐT)** | `/app/IP` | một phần (HĐĐT pháp lý chưa) |
| **Kho** | `/app/IN` | ✓ (inventory + BQGQ) |
| **Công cụ dụng cụ** | `/app/SU` | ✓ (prepaid/CCDC 242/153) |
| **Tài sản cố định** | `/app/FA` | ✓ (assets + khấu hao) |
| **Tiền lương** | `/app/PA` | ✓ (payroll) |
| **Thuế** | `/app/TA` | ✓ (GTGT) một phần |
| **Giá thành** | `/app/JC` | ✓ (costing) |
| Tổng hợp (GL) · Ngân sách · Phân tích · Báo cáo | (dưới fold) | ✓ |

---

## 1. BÁN HÀNG (`/app/SA`)

**Workspace (tab ngang):** Quy trình · Biểu đồ · **Báo giá · Đơn đặt hàng · Hợp đồng bán hàng · Bán hàng
· Hóa đơn · Tự động hạch toán HĐ [Mới] · Trả lại hàng bán · Giảm giá hàng bán · Công nợ · Khác▾**.
Shortcut đáy: Khách hàng · Hàng hóa dịch vụ · Điều khoản thanh toán · Tiện ích · Tùy chọn. Banner **AMIS CRM**.

**Luồng chứng từ (Quy trình):** Báo giá → Đơn đặt hàng → **Bán hàng (ghi nhận doanh thu)** → Xuất hóa
đơn → Thu tiền theo hóa đơn; nhánh Trả lại hàng bán · Giảm giá hàng bán · Hợp đồng bán hàng.

**Chứng từ "Bán hàng" (`/app/popup/SAVoucherDetail`) — form lõi, RẤT giàu:**
- **4 kịch bản (dropdown loại):** 1. Bán hàng hóa trong nước · 2. Bán hàng xuất khẩu · 3. Bán hàng đại
  lý bán đúng giá · 4. Bán hàng ủy thác xuất khẩu.
- **Đa chứng từ 1 lần lập:** radio **Chưa thu tiền / Thu tiền ngay** (+ phương thức Tiền mặt/gửi) +
  checkbox **Kiêm phiếu xuất** (lập kèm phiếu xuất kho) + **Lập kèm hóa đơn**. Tab chứng từ con: **Chứng
  từ ghi nợ · Thu tiền gửi · Phiếu thu · Phiếu xuất · Hóa đơn** → 1 thao tác sinh doanh thu + phiếu thu +
  xuất kho + hóa đơn.
- **Header:** Mã KH (+quick-add, $) · Tên · MST/CCCD (lookup) · Người liên hệ · Địa chỉ · NV bán hàng (+) ·
  Diễn giải · Ngày HT · Ngày CT · Số CT · Tham chiếu · **Điều khoản TT (+) · Số ngày được nợ · Hạn thanh toán**.
- **Lưới dòng 2 tab: `Hàng tiền`** (cột: Mã hàng · Tên hàng · Chiết khấu thương mại · **TK công nợ (131)**
  · **TK doanh thu (5111)** · ĐVT · Số lượng · Đơn giá · Thành tiền · **% Thuế GTGT** · Tiền thuế...) **+
  `Giá vốn`** (COGS 632/156 tự động). Toggle **"Hiển thị tài khoản"** hiện TK trên dòng. **Gợi ý hồ sơ** (AI).
- Field **sàn TMĐT** (Số đơn hàng hệ thống khác · Sàn TMĐT · Tên shop · Ngày giao thành công · Mã/Tên cửa hàng).
- Tổng: Tổng tiền hàng · **Thuế GTGT** · Tổng tiền thanh toán. Footer: Hủy · Cất · **Cất và In**. F3 tìm, F9 thêm nhanh.
- **Bút toán:** Nợ 131 (hoặc 111/112 nếu thu ngay) / Có **5111** / Có **3331**; giá vốn Nợ **632** / Có **156**.

**Báo cáo:** Sổ chi tiết bán hàng · Chi tiết công nợ phải thu KH · Tổng hợp bán hàng theo mặt hàng ·
Tổng hợp công nợ phải thu KH · **Báo cáo lãi lỗ theo đơn hàng** · Tất cả báo cáo.

**Gap vs KeToan:** KeToan có `invoices` (direction=sales) → Nợ131/Có511/Có3331 + đối trừ thu tiền, và
Kho BQGQ. **Thiếu/nông hơn MISA:** (a) **đa chứng từ 1 lần lập** (kiêm phiếu xuất + lập kèm hóa đơn +
phiếu thu) — KeToan tách bước; (b) **Báo giá / Đơn đặt hàng / Hợp đồng bán** (chuỗi tiền-hóa-đơn) — KeToan
chưa có; (c) **4 kịch bản** (xuất khẩu/đại lý/ủy thác) — KeToan chỉ bán nội địa; (d) **tab Giá vốn tự động**
trong 1 chứng từ (KeToan xuất kho riêng); (e) field **sàn TMĐT**; (f) **lãi lỗ theo đơn hàng**. → Ưu tiên
(a)(d) để đúng UX MISA "1 chứng từ bán = doanh thu+giá vốn+kho"; (b) chuỗi báo giá→đơn hàng là phase sau.

---

## 2. MUA HÀNG (`/app/PU`) — gương của Bán hàng

**Workspace (tab):** Quy trình · Biểu đồ · **Đơn mua hàng · Hợp đồng mua hàng · Mua hàng · Nhận hóa đơn ·
Trả lại hàng mua · Đối chiếu công nợ [Mới] · Giảm giá hàng mua · Xử lý hóa đơn đầu vào [Mới] · Khác▾**.
**Luồng:** Đơn mua hàng → **Mua hàng (nhận hàng hóa/dịch vụ)** → **Xử lý hóa đơn đầu vào** → Trả tiền theo
hóa đơn; + Hợp đồng mua · Nhận hóa đơn · Trả lại hàng mua · Giảm giá hàng mua.

**Đặc thù MISA (khác Bán hàng):**
- **Dialog "Chọn chi nhánh làm việc" khi Thêm:** Chi nhánh + **Chế độ làm việc: Kế toán / Thủ kho / Thủ
  quỹ** (radio) → form hiển thị theo vai (kế toán thấy TK, thủ kho thấy nhập kho, thủ quỹ thấy chi tiền).
  **KeToan chưa có khái niệm "chế độ làm việc theo vai" trên form.**
- **Xử lý hóa đơn đầu vào [Mới]** = nhận/đối chiếu **hóa đơn điện tử đầu vào** (T-VAN) + AI bóc tách → hạch
  toán. KeToan: HĐĐT pháp lý bị blocked (T-VAN) → [phase sau].
- **Đối chiếu công nợ [Mới]** + báo cáo **Biên bản đối chiếu & xác nhận công nợ phải trả**.

**Form "Chứng từ mua hàng"** (mirror SAVoucher): kịch bản (mua trong nước / nhập khẩu / đại lý / ủy thác);
radio Chưa trả/Trả ngay + **Nhận kèm phiếu nhập** + **Nhận kèm hóa đơn**; header NCC; lưới dòng TK inline
**Nợ 152/153/156/211/6xx · Nợ 133 (thuế) · Có 331** (hoặc 111/112 nếu trả ngay); nhập khẩu thêm thuế NK/TTĐB.

**Báo cáo:** Sổ chi tiết mua hàng · Chi tiết/Tổng hợp công nợ phải trả NCC · Tổng hợp mua hàng theo mặt hàng
· Biên bản đối chiếu công nợ phải trả.

**Gap:** KeToan có `invoices` (purchase) Nợ6xx+133/Có331 + đối trừ trả tiền. **Thiếu:** chuỗi Đơn mua→Hợp
đồng; **chế độ làm việc theo vai**; **Xử lý HĐĐT đầu vào** (T-VAN, phase sau); nhập khẩu (thuế NK/TTĐB);
nhận kèm phiếu nhập + hóa đơn trong 1 chứng từ; đối chiếu công nợ (biên bản).

---

## 3. TIỀN MẶT / QUỸ (`/app/CA`) — KeToan đã mạnh (core doc 44 nhóm D)

**Workspace:** Quy trình · **Thu, chi tiền · Kiểm kê · Dự báo dòng tiền · Báo cáo**. Flow: **Thu tiền /
Chi tiền → Kiểm kê quỹ**. Shortcut: KH · NCC · Nhân viên · Tùy chọn. Banner **AMIS Quy trình** (duyệt + tự
động hóa chi tiền/tạm ứng).
**Chứng từ:** Thu tiền (RV, Nợ **111**/Có 131/338/511...) · Chi tiền (PV, Nợ 331/641/642.../Có **111**).
Form = KeToan `VoucherForm` (header 2 card + lưới Nợ/Có + footer) đã có 1:1.
**Báo cáo:** Bảng kê số dư tiền theo ngày · **Dòng tiền** · **S03a1-DN Sổ nhật ký thu tiền** · Sổ chi tiết
quỹ tiền mặt · **S03a2-DN Sổ nhật ký chi tiền**.
**Gap:** KeToan có chứng từ thu/chi + sổ quỹ (books.ts cashbook) + BCTC B03 dòng tiền. **Thiếu:** (a)
**Kiểm kê quỹ** (biên bản kiểm kê tiền mặt — đối chiếu sổ vs thực đếm); (b) **Dự báo dòng tiền** (KeToan
blueprint đánh [design-ref phase sau]); (c) S03a1/S03a2 nhật ký thu/chi riêng (KeToan có nhật ký chung).

---

## 4. TIỀN GỬI / NGÂN HÀNG (`/app/BA`) — giàu hơn Quỹ

**Workspace:** Quy trình · **Thu, chi tiền · Đối chiếu ngân hàng · Dự báo dòng tiền · Ngân hàng điện tử ·
Khế ước đi vay · Khế ước cho vay · Báo cáo**. Flow: Thu/Chi tiền (gửi) → **Đối chiếu ngân hàng**.
Shortcut: **Tài khoản ngân hàng** · KH · NCC · Nhân viên · Tùy chọn.
**Chứng từ:** Thu/Chi tiền gửi (Nợ/Có **112**) — như Quỹ nhưng TK 112.
**Đặc thù (KeToan chưa có):**
- **Đối chiếu ngân hàng** (bank reconciliation: sổ 112 vs sao kê) — KeToan blueprint [design-ref].
- **Ngân hàng điện tử** (kết nối e-banking, tự tạo chứng từ từ sao kê) — [phase sau].
- **Khế ước đi vay / cho vay** (quản lý hợp đồng vay/cho vay: 341/128, lịch trả gốc-lãi, báo cáo tổng hợp
  khế ước) — **KeToan hoàn toàn chưa có** module vay.
**Báo cáo:** Bảng kê số dư ngân hàng · Bảng kê chứng từ theo khế ước vay/cho vay · Tổng hợp tình hình khế ước.
**Gap:** KeToan có vouchers 112 + số dư ngân hàng. **Thiếu:** đối chiếu NH · e-banking · **khế ước vay/cho
vay** (module mới, có lịch gốc/lãi) · dự báo dòng tiền.

---

## 5. KHO (`/app/IN`) — KeToan có BQGQ + đa kho + costing

**Workspace:** Quy trình · Biểu đồ · **Nhập kho · Xuất kho · Chuyển kho · Lệnh sản xuất · Lắp ráp, tháo dỡ
· Kiểm kê · Báo cáo · Hàng hóa dịch vụ**. Flow: Lệnh sản xuất → Xuất kho → Chuyển kho; Lắp ráp/tháo dỡ;
Nhập kho; **Tính giá xuất kho**; Kiểm kê.
**Chứng từ kho:** Nhập kho (Nợ 15x/Có...) · Xuất kho (Nợ 621/632/.../Có 15x) · **Chuyển kho** (giữa 2 kho,
không đổi giá trị) · **Lệnh sản xuất** · **Lắp ráp / tháo dỡ** (BOM: tháo 1 thành nhiều / lắp nhiều thành 1)
· **Kiểm kê** (đếm thực tế → điều chỉnh thừa/thiếu). **Tính giá xuất kho** = tính giá vốn xuất cuối kỳ (BQ
cuối kỳ / FIFO / đích danh).
**Báo cáo:** Sổ chi tiết VTHH · Tổng hợp tồn kho · **Đối chiếu giá thành và giá trị nhập kho** · **Đối chiếu
kho ↔ sổ cái** · Tiến độ sản xuất.
**Gap:** KeToan mạnh — có nhập/xuất, **BQGQ liên hoàn (perpetual)**, **đa kho** (item_warehouse_stock),
lệnh sản xuất/giá thành (0011). **Thiếu:** (a) **Chuyển kho** (chứng từ transfer riêng); (b) **Lắp ráp/tháo
dỡ** (BOM lắp/tháo); (c) **Kiểm kê kho** (đếm → điều chỉnh 632/1381/3381); (d) **phương pháp giá xuất khác**
(FIFO / đích danh / BQ cuối kỳ — KeToan chỉ BQGQ liên hoàn); (e) báo cáo đối chiếu kho↔sổ cái. Ưu tiên
(c)(a); (b)(d) phase sau.

---

## 6. CÔNG CỤ DỤNG CỤ (`/app/SU`) — KeToan có 242/CCDC

**Workspace:** Quy trình · **Sổ theo dõi CCDC · Quản lý CCDC · Chi phí trả trước · Báo cáo**. Flow: **Ghi
tăng → Điều chuyển · Phân bổ · Điều chỉnh · Ghi giảm · Kiểm kê**. Shortcut: Cơ cấu tổ chức · Loại CCDC · Tùy chọn.
**Nghiệp vụ:** Ghi tăng (Nợ 153/242) · **Phân bổ** (Nợ 627/641/642/Có 242 từng kỳ) · **Điều chuyển** (giữa
đơn vị/phòng ban) · Điều chỉnh (giá trị/kỳ PB) · Ghi giảm · **Kiểm kê CCDC**. + Chi phí trả trước (242).
**Báo cáo:** Bảng phân bổ CP trả trước · Bảng phân bổ CCDC (+theo năm) · Chi tiết giảm CCDC · **Đối chiếu sổ
CCDC/CP trả trước ↔ sổ cái**.
**Gap:** KeToan có `prepaid_expenses` (0005) phân bổ 242 + kỳ. **Thiếu:** **Điều chuyển** (đổi phòng ban/đối
tượng phân bổ), **Điều chỉnh**, **Kiểm kê CCDC**, sổ theo dõi CCDC riêng, đối chiếu sổ CCDC↔GL.

---

## 7. TÀI SẢN CỐ ĐỊNH (`/app/FA`) — KeToan có khấu hao đường thẳng

**Workspace:** Quy trình · **Sổ tài sản · Ghi tăng · Tính khấu hao · Đánh giá lại · Điều chuyển · Ghi giảm ·
Kiểm kê · Báo cáo**. Flow: **Ghi tăng → Điều chuyển · Tính khấu hao · Chuyển TS thuê tài chính thành TS sở
hữu · Đánh giá tài sản · Ghi giảm · Kiểm kê tài sản**. Shortcut: Cơ cấu tổ chức · Loại tài sản · Tiện ích.
**Nghiệp vụ:** Ghi tăng (Nợ 211/Có...) · **Tính khấu hao** (Nợ 627/641/642/Có 214) · **Đánh giá lại** (điều
chỉnh nguyên giá/hao mòn) · **Điều chuyển** (đổi đơn vị/bộ phận) · Ghi giảm (thanh lý: 811/214/211) · **Kiểm
kê** · **Chuyển TS thuê TC → sở hữu**.
**Báo cáo:** **S21-DN Sổ TSCĐ** · Bảng khấu hao theo năm · **Đối chiếu sổ TS ↔ sổ cái** · **Thẻ tài sản cố định**.
**Gap:** KeToan có `fixed_assets` (0006) khấu hao đường thẳng. **Thiếu:** **Đánh giá lại**, **Điều chuyển**,
**Kiểm kê TS**, **Chuyển TS thuê TC→sở hữu**, **Thẻ TSCĐ** (asset card in), sổ S21-DN, đối chiếu TS↔GL.

---

## 8. TIỀN LƯƠNG (`/app/PA`) — KeToan có payroll cơ bản

**Workspace:** Quy trình · **Chấm công · Tổng hợp chấm công · Tính lương · Hạch toán chi phí · Khấu trừ thuế
TNCN · Báo cáo**. Flow: **Chấm công → Tổng hợp chấm công → Tính lương → Hạch toán chi phí lương → Nộp bảo
hiểm / Trả lương**. Shortcut: Nhân viên · **Ký hiệu chấm công** · **Biểu thuế TNCN** · Quy định lương · Tùy chọn.
**Nghiệp vụ:** **Chấm công** (theo ký hiệu +/-/Ô/H...) → **Tính lương** (bảng lương) → **Hạch toán chi phí
lương** (Nợ 622/627/641/642/Có 334; BH Nợ 334+CP/Có 338x; TNCN Có 3335) → **Nộp bảo hiểm** → **Trả lương**.
**Báo cáo:** Bảng tổng hợp thanh toán lương (cố định / thời gian) · Tổng hợp lương NV.
**Gap:** KeToan có `payroll` (0009): gross + BH 10.5/21.5% + TNCN + JV gộp. **Thiếu:** (a) **Chấm công**
(timesheet theo ký hiệu → bảng công); (b) **Khấu trừ thuế TNCN** (tờ khai/khấu trừ); (c) **Nộp bảo hiểm**
(chứng từ nộp 338); (d) **Quy định lương** (bậc/hệ số cấu hình); (e) bảng lương thời gian vs cố định.

---

## 9. THUẾ (`/app/TA`) — KeToan có GTGT, thiếu TNCN/TNDN finalize

**Workspace:** **Khai thuế · Giấy nộp tiền · Đối chiếu dữ liệu tờ khai với Tổng cục Thuế [Mới] · Danh sách
NCC có rủi ro · Báo cáo**. Thiết lập cơ quan thuế/đại lý thuế · Đăng ký tờ khai · Thêm bằng AI. Kết nối **MISA mTax**.
**Tờ khai:** **01/GTGT** (thuế GTGT khấu trừ — tháng) · **05/QTT-TNCN** (quyết toán thuế TNCN — năm) ·
**03/TNDN** (quyết toán thuế TNDN — năm). + **Giấy nộp tiền** (chứng từ nộp thuế) + **Đối chiếu tờ khai ↔
Tổng cục Thuế** + **Danh sách NCC có rủi ro** (cảnh báo hóa đơn rủi ro).
**Gap:** KeToan có `tax.ts` 01/GTGT (tờ khai + bảng kê + kết chuyển 3331/133). **Thiếu:** **05/QTT-TNCN**,
**03/TNDN** (quyết toán năm), **Giấy nộp tiền**, **đối chiếu với TCT (mTax)**, **NCC rủi ro**. (Memory đã
ghi "báo cáo thuế TNDN/TNCN mở rộng" là nâng cấp cần làm.)

---

## 10. GIÁ THÀNH (`/app/JC`) — KeToan chỉ có "Giản đơn"

**Workspace (theo phương pháp):** Quy trình · **Sản xuất liên tục - Giản đơn · SXLT - Hệ số, tỷ lệ · SXLT -
Phân bước · Công trình · Đơn hàng · Hợp đồng · Báo cáo**. → **6 phương pháp tính giá thành.**
**9 bước (Giản đơn):** 1 Khai báo NVL+thành phẩm → 2 Khai báo đối tượng THCP → 3 CP dở dang đầu kỳ → 4 Xuất
kho NVL SX → 5 Hạch toán CP phát sinh → 6 Nhập kho thành phẩm → 7 Xác định kỳ tính giá thành → 8 Tính giá
thành TP → 9 Kết chuyển chi phí. Shortcut: Khoản mục chi phí · Tiện ích.
**Gap:** KeToan có `costing` (0011: production_orders + production_costs) = **phương pháp Giản đơn** (tập
hợp 154 → giá thành ĐV = tổng CP/SL). **Thiếu 5 phương pháp:** **Hệ số/tỷ lệ · Phân bước · Công trình · Đơn
hàng · Hợp đồng**; + **CP dở dang đầu kỳ (WIP)** + **kỳ tính giá thành** + phân bổ CP chung. → Phase sau
theo nhu cầu (SX phức tạp / xây lắp).

---

## 11. QUẢN LÝ HÓA ĐƠN — HĐĐT (`/app/IP`) — KeToan CHƯA có (T-VAN blocked)

**Workspace:** Quy trình · **Kết nối MeInvoice · Hướng dẫn xử lý hóa đơn đã lập sai**. Phát hành theo **NĐ
70/2025/NĐ-CP + 123/2020/NĐ-CP**.
**Luồng HĐĐT:** Đăng ký/Thay đổi thông tin sử dụng HĐĐT · Khởi tạo mẫu → **Xuất và gửi hóa đơn** (chữ ký số
+ truyền TCT) → Thông báo hóa đơn lập sai · **Xử lý hóa đơn không hợp lệ** · **Biên bản điều chỉnh/thay thế**
· Lập hóa đơn **điều chỉnh / thay thế / hủy**. Shortcut: Thiết lập Email gửi HĐ · **Chữ ký số** · **Lịch sử
truyền nhận với TCT** · Tùy chọn.
**Báo cáo:** Bảng kê hóa đơn đã sử dụng · Thống kê hóa đơn phát hành · DS hóa đơn điều chỉnh/thay thế · DS Hủy hóa đơn.
**Gap:** KeToan quản lý hóa đơn nội bộ (`invoices`) nhưng **KHÔNG có HĐĐT pháp lý** (phát hành/ký số/truyền
TCT) — vướng **T-VAN provider** (memory). → **[phase sau, phụ thuộc tích hợp T-VAN/MeInvoice]** — module lớn riêng.

---

## 12. TỔNG HỢP / GL (`/app/GL`) — KeToan đã phủ TOÀN BỘ ✓

**Workspace:** Quy trình · **Chứng từ nghiệp vụ khác · Kết chuyển lãi lỗ · Lập báo cáo tài chính · Báo cáo**.
Flow: **Quyết toán tạm ứng · Chứng từ NVK → Kết chuyển lãi lỗ → Khóa sổ kỳ kế toán → Lập BCTC**. Shortcut:
Hệ thống TK · Mã thống kê · Khoản mục chi phí · Tiện ích · Tùy chọn.
**Báo cáo:** Sổ chi tiết các TK · **Sổ nhật ký chung** · Tổng hợp công nợ nhân viên · Tổng hợp công nợ theo
đối tượng · **B01a-DN Báo cáo tình hình tài chính giữa niên độ**.
**Gap:** KeToan có ĐỦ: NVK (vouchers JV), Quyết toán tạm ứng (advances.ts), Kết chuyển lãi lỗ (allocation
911/4212), **Khóa sổ rolling-date + cron auto-close**, BCTC B01/B02/B03/B09 (FSTemplate). **Thiếu nhỏ:** B01a
giữa niên độ (interim), vài biến thể báo cáo. → Về cơ bản **không gap lớn**.

---

## 13. CÁC MODULE CHUNG (Tổng quan · Ngân sách · Phân tích · Báo cáo · AVA · Thiết lập)
- **Tổng quan** (`/app/Overview`): dashboard KPI + biểu đồ. KeToan có ✓ (DashboardPage aging/donut/checklist).
- **Ngân sách:** lập & đối chiếu ngân sách. KeToan có ✓ (budget.ts + NganSachPage).
- **Phân tích tài chính:** tỷ số CSTC. KeToan có ✓ (analysis.ts + PhanTichPage).
- **Báo cáo (Report Center):** catalog + viewer generic. KeToan có ✓ (Report Center + Report Viewer).
- **AVA Kế toán (AI)** (`/app/AVA`): **trợ lý AI** xuyên suốt — "Thêm bằng AI" (tạo chứng từ từ mô tả),
  "Gợi ý hồ sơ", "Gợi ý thuế suất GTGT", gợi ý phương pháp giá thành. **KeToan CHƯA có** → cơ hội lớn (dùng
  Claude/LLM tạo chứng từ + gợi ý định khoản). [phase sau, giá trị cao].
- **Thiết lập:** tùy chọn hệ thống, phân quyền, năm tài chính. KeToan có một phần.

---

## 14. TỔNG KẾT — Ưu tiên delta MISA→KeToan (toàn app)

**A. KeToan ĐÃ mạnh/đủ:** Quỹ/Ngân hàng (chứng từ 111/112), Kho BQGQ+đa kho, Hóa đơn bán/mua nội địa +
thuế GTGT + đối trừ, Công nợ AR/AP, CCDC/242, TSCĐ khấu hao, Payroll cơ bản, Giá thành giản đơn, GL đầy đủ
(NVK/kết chuyển/khóa sổ/BCTC B01-B09), Dashboard/Ngân sách/Phân tích/Báo cáo.

**B. GAP ĐÁNG LÀM (ưu tiên cao — nghiệp vụ lõi thiếu chiều sâu):**
1. **Bán/Mua: đa chứng từ 1 lần lập** (Bán hàng kiêm phiếu xuất + giá vốn tự động + lập kèm hóa đơn + phiếu thu).
2. **Cấu hình định khoản** (Tài khoản ngầm định + Tài khoản kết chuyển — [[48]] mục 4C.1) thay hardcode.
3. **Kho: Chuyển kho + Kiểm kê kho** (điều chỉnh thừa/thiếu).
4. **TSCĐ/CCDC: Điều chuyển + Kiểm kê + Đánh giá lại**.
5. **Thuế: 05/QTT-TNCN + 03/TNDN** (quyết toán năm) + Giấy nộp tiền.
6. **Payroll: Chấm công** (ký hiệu → bảng công) + khấu trừ TNCN.

**C. GAP LỚN / PHASE SAU (module mới hoặc phụ thuộc ngoài):**
- **HĐĐT pháp lý** (Quản lý hóa đơn — NĐ70/123, ký số, truyền TCT, MeInvoice/T-VAN) — module lớn, phụ thuộc T-VAN.
- **Khế ước vay/cho vay** (Ngân hàng) — module mới có lịch gốc/lãi.
- **Chuỗi Báo giá → Đơn hàng → Hợp đồng** (Bán/Mua).
- **5 phương pháp giá thành** còn lại (hệ số/phân bước/công trình/đơn hàng/hợp đồng).
- **Đối chiếu ngân hàng** + **Ngân hàng điện tử** (e-banking).
- **Xử lý HĐĐT đầu vào** (T-VAN) + đối chiếu thuế với TCT (mTax) + NCC rủi ro.
- **Chế độ làm việc theo vai** (Kế toán/Thủ kho/Thủ quỹ) trên form.
- **AVA – trợ lý AI** (tạo chứng từ + gợi ý định khoản/thuế/giá thành) — giá trị cao, hợp với Claude.

**D. Bút toán chuẩn (tham chiếu, KeToan engine kép đã có):** Bán Nợ131/Có511/Có3331 + giá vốn Nợ632/Có156;
Mua Nợ15x/6xx+Nợ133/Có331; Thu Nợ111/112; Chi Có111/112; Khấu hao Nợ6xx/Có214; Phân bổ Nợ6xx/Có242;
Lương Nợ6xx/Có334 + BH 338 + TNCN 3335; Kết chuyển 5→911, 6/8→911, 911→4212.

---
*Hết doc 49 — quét breadth 12 phân hệ nghiệp vụ trong 1 lượt. Đợt sâu tiếp: từng loại chứng từ (header/
lưới/nút/bút toán chi tiết) của module ưu tiên B, cùng khuôn deep như [[48]] mục 4D.*
