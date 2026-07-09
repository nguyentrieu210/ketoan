# Backlog: Các form MISA cần làm 1:1 (từ ảnh chụp thực tế MISA AMIS)

> **✅ TRẠNG THÁI 2026-07-09: ĐÃ LÀM TRỌN 5 KHỐI (v0.23.0→v0.27.0, LIVE prod, đã push GitHub).**
> - **Khối 1 Nhân viên** ✅ (v0.24.0, migration 0023): lưới TK ngân hàng nhiều dòng (`employee_bank_accounts`), Loại HĐ TNCN + required, cột người phụ thuộc +Loại/Số giấy tờ +Xóa tất cả.
> - **Khối 2 Vật tư hàng hóa** ✅ (v0.25.0, migration 0024): picker 6 tính chất + `ItemFormDialog` đầy đủ (ngầm định TK, chiết khấu bậc, ĐVT quy đổi, combo, multi-nhóm) + KhoPage KPI. Thêm GET/PUT `/inventory/items/:id`.
> - **Khối 3 COA** ✅ MỘT PHẦN (v0.26.0, migration 0025): 3a/3b xong (Tính chất Lưỡng tính, 11 checkbox "Theo dõi chi tiết theo", tên đa ngôn ngữ, diễn giải). **3c Chuyển TK hạch toán = CHƯA (đụng GL, cần review đối kháng); 3d seed TT200 = CHƯA (tùy chọn).**
> - **Khối 4 Kho** ✅ (v0.23.0, migration 0022): `warehouses.gl_account_id` + field kind "link" cho SimpleLookupPage.
> - **Khối 5** ✅: 5a danh sách nhân viên cột riêng (v0.27.0, FE-only); 5b hàng hóa KPI (trong khối 2). **Bỏ qua: "Trạng thái người dùng" + "Nhập từ Excel" (tính năng lớn riêng); ảnh sản phẩm upload R2.**
>
> Còn lại (nâng cấp sau): 3c Chuyển TK hạch toán, 3d seed TT200, ảnh sản phẩm R2, import Excel, wiring ĐVT quy đổi vào nhập/xuất kho.


> Nguồn: user gửi loạt ảnh chụp MISA AMIS (2026-07-09) yêu cầu clone 1:1. Session
> hiện tại chỉ LƯU spec; phiên sau triển khai. Đã bóc tách field theo từng ảnh +
> ghi delta so với hiện trạng KeToan + schema/bảng con cần thêm.
>
> Trạng thái nền hiện tại (tính đến v0.22.1, migration remote tới 0021): xem
> [[ketoan-accounting-project]]. Mỗi migration = ADD COLUMN nullable + bảng con,
> NON-DESTRUCTIVE. Pattern build: migration → route (EXTRA_COLS / sub-resource) →
> FE → typecheck → migrate local (test ALTER) → verify browser → commit → migrate
> remote → deploy. Bump APP_VERSION mỗi lần.

Ưu tiên đề xuất: **(2) Vật tư hàng hóa** (nhiều ảnh nhất, giá trị cao) → (1) hoàn
thiện Nhân viên → (3) COA → (4) Kho → (5) danh sách. Nhưng các khối độc lập, làm
thứ tự nào cũng được.

---

## KHỐI 1 — Hoàn thiện form Nhân viên (EmployeeFormDialog đã có, cần chỉnh)

Hiện trạng: `src/frontend/components/forms/EmployeeFormDialog.tsx` (Sheet phải, header
dual-role, phần chung, 4 tab, footer Cất/Cất và Thêm). `DependentFormDialog.tsx` modal
người phụ thuộc 2 cột đã 1:1. Migration 0020 (parties +cột NV) + 0021 (dependents +cột).

### 1a. Tab "Thông tin tiền lương" (ảnh #1) — chỉnh nhãn/dropdown
Field MISA: Lương thỏa thuận · Hệ số lương (0,00) · Lương đóng bảo hiểm · Mã số thuế ·
**Loại hợp đồng*** (dropdown, giá trị mẫu **"Cư trú và có HĐLĐ từ 3 tháng trở lên"**) ·
Số người phụ thuộc (spinner). → Sửa `CONTRACT_TYPES` cho khớp cách MISA phân loại thuế
TNCN (cư trú/không cư trú, HĐLĐ ≥3 tháng / <3 tháng / thời vụ / khoán). Field đã có sẵn
cột (base_salary, salary_coefficient, insurance_salary, personal_tax_code, contract_type,
dependents_count) — chỉ chỉnh FE options + để "Loại hợp đồng" required*.

### 1b. Tab "Tài khoản ngân hàng" (ảnh #2) — ĐỔI thành LƯỚI NHIỀU DÒNG
MISA: grid [Số tài khoản | Tên ngân hàng | Chi nhánh | Tỉnh/TP của ngân hàng | 🗑] +
**Thêm dòng / Xóa tất cả**. Hiện KeToan: 1 TK đơn (parties.bank_account/bank_id/bank_branch).
→ Cần **bảng con mới `employee_bank_accounts`** (id, company_id, employee_id, account_number,
bank_name, branch, province) + endpoints GET/PUT `/parties/:id/bank-accounts` (replace-all,
giống dependents) + FE grid inline (như combo item). Migration mới. Giữ cột bank_* cũ hoặc
migrate sang bảng con.

### 1c. Tab "Người phụ thuộc" (ảnh #3) — chỉnh cột lưới + "Xóa tất cả"
MISA grid cột: Họ và tên | Quan hệ | Ngày sinh | Mã số thuế | Loại giấy tờ | Số giấy tờ |
Bắt đầu tính giảm trừ. Empty state "Không có người phụ thuộc". Nút **Thêm người phụ thuộc /
Xóa tất cả**. → Hiện danh sách KeToan có cột (Họ tên/Quan hệ/MST/Ngày sinh/Giảm trừ) — thêm
cột Loại giấy tờ + Số giấy tờ, đổi "Giảm trừ" thành "Bắt đầu tính giảm trừ", thêm nút "Xóa
tất cả". Modal chi tiết `DependentFormDialog` đã đủ field.

---

## KHỐI 2 — Form Vật tư hàng hóa 1:1 ĐẦY ĐỦ (lớn nhất) — LÀM MỚI `ItemFormDialog`

Hiện trạng: KhoPage `ItemForm` (Overlay) cơ bản: code, name, unit(datalist), item_type,
group_id, sale_price, vat_rate, min_stock, specification, track_inventory. inventory_items
đã có: inventory_account_id, cogs_account_id, revenue_account_id, group_id, item_type,
unit_id, sale_price, vat_rate, min_stock, track_inventory, specification, default_supplier_id
(migration 0007/0017). CẦN nâng lên form MISA đầy đủ (thay ItemForm bằng ItemFormDialog riêng).

### 2a. Danh sách hàng hóa (ảnh #5) — KhoPage nâng cấp
- Breadcrumb "Tất cả danh mục". Tiêu đề "Danh sách hàng hóa, dịch vụ".
- **2 KPI tile**: "N Hàng hóa SẮP HẾT HÀNG" (cam, qty < min_stock & >0) + "N Hàng hóa HẾT
  HÀNG" (đỏ, qty=0). "Số liệu tính đến HHhmm". Bấm KPI để lọc.
- Cột: Tên | Mã | **Giảm thuế theo quy định** (badge %) | **Tính chất** (Hàng hóa/Dịch vụ…) |
  Số lượng tồn | Giá trị tồn | Chức năng (Sửa ▾). Dòng **Tổng**.
- Toolbar: Thực hiện hàng loạt ▾ | Lọc ▾ | Tìm kiếm | refresh | barcode | Excel ▾ | gear | Tiện ích ▾ | Thêm ▾.

### 2b. Picker "Chọn tính chất hàng hóa dịch vụ" (ảnh #6) — mở trước khi vào form
6 lựa chọn (icon + tên + mô tả), bấm chọn → mở ItemFormDialog theo loại:
- **Hàng hóa** — "Sản phẩm bạn mua và bán lại cho khách hàng"
- **Dịch vụ** — "Dịch vụ mà bạn cung cấp cho khách hàng" (không theo dõi tồn)
- **Nguyên vật liệu** — "Nguyên liệu đầu vào dùng cho sản xuất, xây dựng, cung cấp dịch vụ"
- **Thành phẩm** — "Là sản phẩm đầu ra của quá trình sản xuất"
- **Công cụ dụng cụ** — "CCDC mua về nhập kho chưa đưa vào sử dụng"
- **Combo sản phẩm** — "Các sản phẩm, hàng hóa được bán theo combo"
→ khớp enum item_type: goods/service/material/finished/tool/combo (đã có). Trong form có
link "Thay đổi tính chất" quay lại picker.

### 2c. Form Hàng hóa — phần trên (ảnh #7)
Tên* | Mã* (auto VT00001) | **Nhóm VTHH** (multi-tag chọn nhiều nhóm + nút +) | **Đơn vị tính
chính** (dropdown units + nút + tạo nhanh) | **Giảm thuế theo quy định** (dropdown "Chưa xác
định" + link "Tra cứu giảm thuế") | ảnh sản phẩm (upload R2). --- Thời hạn bảo hành (số +
đơn vị Tháng/Năm/Ngày) | Số lượng tồn tối thiểu | **Nguồn gốc** | **Mô tả** (textarea) |
**Diễn giải khi mua** | **Diễn giải khi bán** | **Loại hàng hóa đặc trưng** (dropdown).

### 2d. Section "Thông tin ngầm định" (ảnh #8) — lưới 4 cột TK + đơn giá + thuế suất
- Kho ngầm định (dropdown warehouses + tạo nhanh) | **TK giảm giá (5213)** | Đơn giá mua cố định | **Thuế suất GTGT (%)**
- **Tài khoản kho (156)** | **TK trả lại (5212)** | Đơn giá mua gần nhất (read-only, tự cập nhật) | Thuế suất thuế NK (%)
- **TK doanh thu (5111)** | **TK Chi phí/giá vốn (632)** | **Đơn giá bán** | Thuế suất thuế XK (%)
- **TK chiết khấu (5211)** | Tỷ lệ CKMH (%) | — | **Nhóm HHDV chịu thuế TTĐB** (dropdown)
→ inventory_items CẦN ADD COLUMN: `default_warehouse_id`, `discount_account_id`(5213),
`sale_return_account_id`(5212), `sales_discount_account_id`(5211), `fixed_purchase_price`,
`last_purchase_price`, `import_tax_rate`, `export_tax_rate`, `ckmh_rate`, `ttdb_group`,
`warranty_months`, `origin`, `purchase_desc`, `sale_desc`, `special_type`. (revenue/
inventory/cogs account đã có.) Dropdown TK = LinkField accounts theo tiền tố gợi ý.

### 2e. Section "Chiết khấu bán hàng" (ảnh #9) — bậc số lượng
Dropdown chế độ "Không chiết khấu" / "Theo số lượng". Grid [Số lượng từ | Số lượng đến |
% chiết khấu] + Thêm dòng / Xóa hết dòng. → **Bảng con `item_discount_tiers`** (item_id,
qty_from, qty_to, discount_pct) + endpoint replace-all.

### 2f. Section "Đơn vị chuyển đổi" — nhiều ĐVT + hệ số
Grid ĐVT phụ + hệ số quy đổi so với ĐVT chính. → **Bảng con `item_uom_conversions`**
(item_id, unit, ratio, is_base). Nhập mua thùng/bán cái tự quy đổi (tùy chọn wiring nhập/xuất).

### 2g. Combo (ảnh #14) — "Mặt hàng chi tiết"
Grid [Mã hàng (dropdown items) | Tên hàng (auto) | Đơn vị tính | Số lượng | 🗑] + Thêm dòng/
Xóa hết dòng. → **Bảng con `combo_details`** (combo_item_id, component_item_id, qty).

### 2h. Khác biệt theo loại (ảnh #10-13)
- Dịch vụ: bỏ warranty/min-stock/warehouse/kho-account; giữ Diễn giải mua/bán + Loại HH đặc
  trưng + Thông tin ngầm định (chỉ TK DT/CP/thuế) + Đơn vị tính khác.
- NVL: có warranty/min-stock/nguồn gốc/mô tả; KHÔNG "Loại HH đặc trưng"; ngầm định + chiết khấu.
- Thành phẩm: như NVL + "Loại HH đặc trưng".
- CCDC: như NVL; ngầm định + đơn vị chuyển đổi.

Migration KHỐI 2: ~1 file ADD COLUMN inventory_items (mục 2d) + 3-4 bảng con (discount_tiers,
uom_conversions, combo_details). Cần cả `item_groups` cho phép **gắn nhiều nhóm** (many-to-many
`item_group_links` HOẶC giữ group_id đơn — MISA cho multi-tag). FE: ItemFormDialog lớn (Sheet
rộng, collapsible sections) + type picker + KhoPage list KPI.

---

## KHỐI 3 — Form Tài khoản (COA) 1:1

Hiện trạng: `AccountsPage.tsx` (cây COA) + `AccountFormDialog.tsx` (thêm/sửa TK cơ bản:
code, number, name, type, root_type, parent, is_group, currency). accounts (0001) có sẵn
các cột đó. KeToan seed ~29 TK (TT99 tối giản); MISA đủ 206 TK (TT200).

### 3a. Danh sách COA (ảnh #16) — AccountsPage nâng
Cột: Số tài khoản | Tên tài khoản | **Tính chất** (Dư Nợ/Dư Có/**Lưỡng tính**) | **Tên tiếng
Anh** | **Diễn giải** | Trạng thái | Chức năng. Cây con (128 → 1281-1288). Toolbar: Tìm kiếm,
Mở rộng (expand all), refresh, Excel, gear, **Chuyển tài khoản hạch toán**, Thêm.

### 3b. Modal "Thêm Tài khoản" (ảnh #18) — mở rộng AccountFormDialog
Số tài khoản* | Tên tài khoản* | Tài khoản tổng hợp (parent dropdown) | **Tính chất*** (Dư Nợ/
Dư Có/Lưỡng tính) | Diễn giải | ☐ Có hạch toán ngoại tệ.
**"Theo dõi chi tiết theo"** (11 checkbox + dropdown giá trị mặc định): Đối tượng · Đối tượng
THCP · Đơn đặt hàng · Hợp đồng mua · Đơn vị · Mục thu/chi | Tài khoản ngân hàng · Công trình ·
Hợp đồng bán · Khoản mục CP · Mã thống kê.
**"Tên tài khoản theo ngôn ngữ"**: nút "Dịch từ tên Tiếng Việt" + Tên tiếng Anh · Tên tiếng
Trung · Tên tiếng Hàn. Footer Hủy/Cất/Cất và Thêm.
→ accounts CẦN ADD COLUMN: `description`, `english_name`, `chinese_name`, `korean_name`,
`nature`(debit/credit/dual), + 11 cờ track_* (track_party, track_cost_center, track_sales_order,
track_purchase_contract, track_dept, track_cashflow, track_bank_account, track_project,
track_sales_contract, track_expense_item, track_stat_code). "Tính chất Lưỡng tính" = nature mới
(hiện chỉ root_type asset/liability...). Nút dịch = gọi API dịch hoặc bảng tra cứng.

### 3c. Modal "Chuyển tài khoản hạch toán" (ảnh #17) — TÍNH NĂNG MỚI
"Chuyển từ tài khoản" (checkbox list TK) + ☐ Xóa TK sau khi chuyển. "Chuyển tới tài khoản"
(Tài khoản* dropdown). ☐ Chuyển dữ liệu danh mục · ☐ Chuyển số dư · ☐ Chuyển trên công thức
báo cáo · ☐ Chuyển phát sinh trên chứng từ. Khoảng thời gian/Từ/Đến. Hủy/Thực hiện.
→ Backend: cập nhật account_id ở general_ledger_entries + voucher_lines + số dư đầu kỳ + danh
mục (inventory_items.inventory_account_id...) từ TK cũ → TK mới. NHẠY CẢM (đụng GL) — cần review
đối kháng. Cân nhắc để cuối.

### 3d. Seed COA đầy đủ TT200 (206 TK) — tùy chọn
Nếu muốn khớp MISA, thay seed 29 TK bằng bộ TT200 đầy đủ (cây 2 cấp). Migration seed riêng
(chỉ cho company mới; company cũ giữ nguyên).

---

## KHỐI 4 — Modal "Thêm Kho" (ảnh #15) — NHỎ, NHANH

MISA: Mã* | Tên* | **Tài khoản kho** (dropdown) | Địa chỉ (textarea) + Hủy/Cất/Cất và Thêm.
Hiện KeToan danh mục Kho (warehouses factory) có: code, name, status, note, parent_id, address.
→ ADD COLUMN `warehouses.gl_account_id` (TK kho ngầm định, thường 156/152/155). Có thể làm màn
bespoke thay SimpleLookupPage cho Kho (để có dropdown TK), hoặc thêm field "account" kiểu select
tĩnh. Kho mặc định (KHO-MD) đã tự tạo (0019).

---

## KHỐI 5 — Danh sách nhân viên/hàng hóa với KPI + cột (ảnh #4, #5)

### 5a. Danh sách nhân viên (ảnh #4)
Cột: ☐ | Mã nhân viên | Tên nhân viên | Chức danh | **Trạng thái người dùng** (Đang hoạt động/
Chờ quản trị phê duyệt) | **Tên đơn vị** (department) | Số tài khoản | Chức năng (Sửa ▾ / Gửi
email/SMS kích hoạt ▾). Banner info về mục đích. Toolbar: Thực hiện hàng loạt, Tìm kiếm, refresh,
Excel, gear, Tiện ích, **Nhập từ Excel**, Thêm ▾.
→ Hiện PartiesPage (chung KH/NCC/NV). Cân nhắc tách view Nhân viên riêng (cột đơn vị/chức danh/
trạng thái). "Trạng thái người dùng" = tính năng tạo user AMIS (out-of-scope KeToan, hoặc map
status). "Nhập từ Excel" = import (tính năng lớn riêng).

### 5b. Danh sách hàng hóa — xem KHỐI 2a.

---

## Ghi chú kỹ thuật chung
- Location tỉnh/quận/xã (ở dependent + bank branch): hiện text tự do, chưa có dataset hành chính
  VN. Nếu cần dropdown thật → thêm bảng địa giới (63 tỉnh/… — dataset lớn) hoặc dùng API ngoài.
- Ảnh sản phẩm (item image): upload R2 (FILES binding có sẵn, base64 như base contract).
- Nút "+"/tạo nhanh (ĐVT, Nhóm, Kho, TK) = LinkField pattern (quick-create inline) đã có mẫu.
- "Cất và Thêm" = lưu rồi reset form giữ mở (đã có mẫu ở EmployeeFormDialog/DependentFormDialog).
- Mọi migration ADD COLUMN nullable + bảng con → NON-DESTRUCTIVE, test đường ALTER local trước.
- Các phần ĐỤNG GL (3c Chuyển tài khoản) hoặc engine (2f wiring quy đổi vào nhập/xuất kho) cần
  review đối kháng như đã làm ở đa kho/dimension.
