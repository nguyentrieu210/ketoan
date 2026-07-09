# 48 — Phân hệ DANH MỤC (MISA AMIS 360° → KeToan)

> **Nguồn nghiệp vụ:** MISA AMIS Kế toán bản web (`actapp.misa.vn`), phân hệ **Danh mục**
> (`/app/DI`), công ty demo **TOKA HOLDING**, chụp **2026-07-09** (skill `misa-recon`).
> **Đích thực thi:** KeToan (React/shadcn + Cloudflare Worker/D1). Xem [[44_SCREEN_BLUEPRINT_FROM_MISA]]
> (quy ước màn), [[43_ACCOUNTING_CORE_DATA_MODEL]] (data model), [[47_misa_forms_1to1_backlog]]
> (đã bóc form Nhân viên / VTHH / COA / Kho), [[46_danhmuc_misa_gap_analysis]] (gap trước đó).
> **Nguyên tắc:** giữ nghiệp vụ + UX MISA, viết lại React/shadcn trên REST/D1; migration
> **non-destructive** (ADD COLUMN nullable + bảng con). Phần **CORE** vs **[phase sau]**.
> **Trạng thái tài liệu:** ĐÃ đào sâu **Khách hàng** (mục 4). Các danh mục còn lại: xem
> bản đồ (mục 3) + tồn kho (mục 9) — sẽ đào sâu ở các lượt tiếp theo cùng khuôn này.

---

## 1. Tổng quan phân hệ
Danh mục = kho **master data** của toàn bộ app kế toán: mọi chứng từ/nghiệp vụ ở các phân
hệ khác (Bán hàng, Mua hàng, Quỹ, Kho, GL...) đều **tham chiếu (link field)** vào đây. Vì
vậy Danh mục là **nền của cơ chế link field**: đối tượng công nợ, hàng hóa, tài khoản, kho,
nhân viên, khoản mục chi phí... đều là danh mục. Actor: kế toán viên (tạo/sửa danh mục),
kế toán trưởng (danh mục nhạy cảm như COA, TK ngầm định).

## 2. Điều hướng / truy cập (ghi nhận vận hành)
- App kế toán ở **`actapp.misa.vn`** (SSO từ `amis.misa.vn`; đăng nhập sẵn → vào thẳng).
- Hub danh mục: **`/app/DI`**. Mỗi danh mục con có route riêng, vd Khách hàng = `/app/DI/DICustomer`.
- Sidebar trái là **phân hệ nghiệp vụ** (Tổng quan, Tiền mặt, Tiền gửi, Mua hàng, Bán hàng,
  Quản lý hóa đơn, Kho, CCDC, TSCĐ...), KHÔNG phải danh mục — danh mục truy cập qua hub `/app/DI`.

## 3. Bản đồ phân hệ Danh mục (Lớp 0 — mục lục đầy đủ, ảnh `01_hub_danhmuc.png`)
10 nhóm / 28 danh mục con:

| Nhóm | Danh mục con |
|---|---|
| **Đối tượng** | Khách hàng · Nhà cung cấp · Nhân viên · Nhóm khách hàng, nhà cung cấp |
| **Vật tư hàng hóa** | Vật tư hàng hóa · Kho · Nhóm vật tư, hàng hóa, dịch vụ · Đơn vị tính |
| **Tài khoản** | Hệ thống tài khoản (COA) · Tài khoản kết chuyển · Tài khoản ngầm định |
| **Chi phí** | Đối tượng tập hợp chi phí · Khoản mục chi phí · Công trình · Loại công trình |
| **Ngân hàng** | Ngân hàng · Tài khoản ngân hàng |
| **Chi nhánh, phòng ban** | Cơ cấu tổ chức |
| **Tài sản** | Loại công cụ dụng cụ · Loại tài sản cố định |
| **Thuế** | Biểu thuế tiêu thụ đặc biệt · Biểu thuế tài nguyên |
| **Tiền lương** | Ký hiệu chấm công · Biểu tính thuế thu nhập |
| **Khác** | Điều khoản thanh toán · Mục thu/chi · Mã thống kê · Loại tiền · Loại chứng từ |

---

## 4. ĐÀO SÂU: Khách hàng (`/app/DI/DICustomer`) — danh mục mẫu

### 4.1 Màn danh sách (Lớp 2, ảnh `02_kh_list.png`)
- **3 KPI tile:** Nợ quá hạn · **Tổng nợ phải thu** · Đã thanh toán (30 ngày gần đây). Mỗi tile
  có "Số liệu tính đến HHhmm" + refresh + filter.
- **Cột bảng:** ☐ · Mã khách hàng · Tên khách hàng · Địa chỉ · Công nợ · Mã số thuế/CCCD chủ hộ · Chức năng.
- **Chức năng trên dòng:** split-button **"Lập CT bán hàng ▾"** (tạo chứng từ bán từ KH — liên
  kết sang phân hệ Bán hàng).
- **Footer:** Tổng số N bản ghi · "20 bản ghi trên 1 trang ▾" · phân trang Trước/1/Sau.

### 4.2 Kiểm kê nút bấm màn danh sách (Lớp Quy tắc Vàng, ảnh `03–06`)
| Nhãn / icon | Vị trí | Loại | Bấm ra gì | Tính năng | KeToan đã có? |
|---|---|---|---|---|---|
| Thực hiện hàng loạt ▾ | toolbar | menu (cần chọn dòng) | *chưa mở được (render glitch)* — thường: Xóa / Ngừng theo dõi hàng loạt | bulk action | Một phần (soft-delete) |
| Lọc ▾ | toolbar | panel | Loại · **Nhóm** · Tình trạng công nợ · Trạng thái · **Tỉnh/TP · Quận/Huyện · Xã/Phường** + Đặt lại/Lọc | lọc danh sách | Một phần (thiếu lọc địa giới) |
| Tìm kiếm | toolbar | ô tìm | lọc theo mã/tên | search | ✓ |
| ↻ refresh | toolbar | icon | tải lại | — | ✓ |
| Excel (xanh) | toolbar | icon | **Xuất Excel** (tải file) | export | Một phần (CSV) |
| ⚙ gear | toolbar | icon | ẩn/hiện & sắp cột | column config | ✓ |
| Cập nhật địa chỉ | toolbar | button | công cụ cập nhật địa chỉ hàng loạt | bulk address | ✗ |
| Tiện ích ▾ | toolbar | menu | **Gộp khách hàng tự động** · Đồng bộ/Chuẩn hóa với AMIS Hệ thống · Cập nhật địa chỉ mới nhất · **Chuẩn hóa địa chỉ giao hàng bằng AI** · **Cập nhật mã khách hàng** | tiện ích | ✗ (phần AMIS/AI = [phase sau]; Gộp KH & Cập nhật mã = nên có) |
| Thêm (chính) | toolbar | button | mở **form Thêm khách hàng** (mục 4.3) | tạo KH | ✓ |
| Thêm ▾ (caret) | toolbar | menu | **Nhập từ Excel** | import KH | ✗ (tính năng lớn) |
| Loại (trong Lọc) | filter | dropdown | **Tổ chức / Cá nhân** | phân loại KH | ✓ (is_organization) |

### 4.3 Form "Thông tin khách hàng" — field-by-field (Lớp 3–4, ảnh `07–13`)

**Header:** radio **Tổ chức / Cá nhân** (đổi bộ field định danh) · checkbox **Là nhà cung cấp**
(1 bản ghi kiêm cả KH & NCC) · "?" trợ giúp · X đóng.

**Khối field trên — biến đổi theo Loại:**

| Field | Tổ chức | Cá nhân | Kiểu | Ghi chú |
|---|---|---|---|---|
| Định danh | **Mã số thuế/CCCD chủ hộ** (＋icon tra cứu) | **Số CCCD** (＋icon) · **Ngày cấp** · **Nơi cấp** | text/lookup/date | icon = tra cứu MST/CCCD auto-fill từ cơ quan thuế/CSDL |
| Mã số ĐVQHNS | ✓ | – | text | đơn vị quan hệ ngân sách (khối HCSN) |
| Mã số thuế | (chính là ô định danh) | ✓ (ô riêng) | text | |
| Mã khách hàng* | ✓ (auto KHxxxxx) | ✓ | text, required | tự sinh, sửa được |
| Điện thoại · Website | ✓ | (điện thoại ẩn/khác) | text | |
| Tên khách hàng* | 1 ô | **Xưng hô** (dropdown) + **Họ và tên** | text, required | cá nhân tách xưng hô + tên |
| Nhóm khách hàng | ✓ | ✓ | **link + ▾** | quick-create (mục 4.5) |
| Địa chỉ | ✓ | ✓ | textarea | placeholder gợi ý |
| Nhân viên bán hàng | ✓ | ✓ | **link + ▾** | → danh mục Nhân viên |
| ☐ Là Đối tượng nội bộ | ✓ | ✓ | checkbox | hợp nhất/loại trừ nội bộ |
| ☐ Tổng công ty/Chi nhánh | ✓ | – | checkbox | cây tổng công ty–chi nhánh |

**6 tab dưới:**
- **Thông tin liên hệ:** Người liên hệ (Xưng hô · Họ tên · Email · SĐT) · Người nhận hóa đơn
  điện tử (Họ tên · Email nhiều ";" · SĐT) · **Đại diện theo PL**.
- **Điều khoản thanh toán:** **Điều khoản thanh toán** (link ＋) · Số ngày được nợ · **Số nợ
  tối đa** (hạn mức) · **Tài khoản công nợ phải thu** (link, mặc định **131**).
- **Tài khoản ngân hàng:** **lưới nhiều dòng** [Số tài khoản · Tên ngân hàng · Chi nhánh ·
  Tỉnh/TP của ngân hàng · 🗑] + Thêm dòng / Xóa hết dòng.
- **Địa chỉ khác:** Vị trí địa lý (**Quốc gia → Tỉnh/TP → Quận/Huyện → Xã/Phường** cascade) ·
  **Địa chỉ giao hàng** nhiều dòng (checkbox "Giống địa chỉ khách hàng" + Thêm/Xóa dòng).
- **Ghi chú:** textarea ghi chú.
- **Thông tin bổ sung:** **5 trường mở rộng** (nhãn đổi tên được qua icon bút + ô giá trị) — custom fields.

**Footer:** Hủy · Cất · **Cất và Thêm** · hint **F9 - Thêm nhanh**.

### 4.4 Cơ chế LINK FIELD của form Khách hàng (⭐)
| Field (MISA) | Danh mục MISA | Bảng D1 KeToan | Endpoint lookup | Quick-create? | Auto-fill |
|---|---|---|---|---|---|
| Nhóm khách hàng | Nhóm KH/NCC | `party_groups` (group_type=customer) | `GET /party-groups?q=&type=customer` | ✓ (mục 4.5) | – |
| Nhân viên bán hàng | Nhân viên | `parties` (party_type=employee) | `GET /parties?q=&type=employee` | ✓ | – |
| Điều khoản thanh toán | Điều khoản TT | `payment_terms` | `GET /payment-terms?q=` | ✓ | Số ngày được nợ |
| TK công nợ phải thu | Hệ thống TK | `accounts` | `GET /accounts?is_group=0` | – | (mặc định 131) |
| Vị trí địa lý (Tỉnh/Quận/Xã) | Địa giới hành chính | *(chưa có)* | *(cần dataset 63 tỉnh)* | – | cascade |

### 4.5 Quick-create (Lớp 4, ảnh `12`)
Bấm **＋** cạnh "Nhóm khách hàng" → dialog **"Thêm Nhóm khách hàng, nhà cung cấp"**: **Mã*** ·
**Tên*** · **Thuộc** (nhóm cha → cây) · Diễn giải · Hủy/Cất/Cất và Thêm. → Map đúng pattern
quick-create KeToan (`POST /party-groups`), chèn vào dropdown + auto chọn.

---

## 4B. ĐÀO SÂU: Nhà cung cấp (`/app/DI/DIVendor`) — "song sinh" của Khách hàng
Form & list **gần 1:1 Khách hàng** (cùng bảng `parties`, chỉ khác vai). Ghi **delta**:

**Danh sách (ảnh `14`):**
- KPI: Nợ quá hạn · **Tổng nợ phải trả** · Đã thanh toán (30 ngày) — "phải trả" thay "phải thu".
- Cột: Mã NCC · Tên NCC · Địa chỉ · **Số tiền nợ** · Mã số thuế/CCCD · **Rủi ro về hóa đơn** ·
  Chức năng (row action **"Lập CT mua hàng ▾"** / "Trả tiền ▾"). Cột **"Rủi ro về hóa đơn"** là
  đặc thù NCC (cảnh báo rủi ro thuế/hóa đơn của NCC) — KeToan **chưa có** [phase sau, cần nguồn dữ liệu rủi ro].

**Form "Thông tin nhà cung cấp" (ảnh `15–16`)** — khác Khách hàng ở:
| Điểm | Khách hàng | Nhà cung cấp |
|---|---|---|
| Dual-role checkbox | "Là nhà cung cấp" | **"Là khách hàng"** |
| Nhân viên phụ trách | Nhân viên **bán hàng** | Nhân viên **mua hàng** |
| TK công nợ mặc định | **131** (phải thu, `ar_account_id`) | **331** (phải trả, `ar`→`ap_account_id`) |
| Tab liên hệ | có **"Người nhận hóa đơn điện tử"** | **không** (chỉ Người liên hệ + Đại diện theo PL) |
| Mã | KHxxxxx | NCCxxxxx |

Còn lại **giống hệt**: Tổ chức/Cá nhân, MST/ĐVQHNS, Nhóm NCC (link ＋), 6 tab (liên hệ, điều
khoản TT, **TK ngân hàng lưới**, địa chỉ khác + cascade, ghi chú, 5 trường mở rộng).

**Gap NCC:** dùng chung toàn bộ gap Khách hàng (mục 6) vì **chung bảng `parties`** — các bảng
con `party_bank_accounts` / `party_shipping_addresses`, cột mở rộng, cây nhóm... áp cho cả 2 vai.
Riêng NCC: `ap_account_id` (331) **đã có** sẵn (0016); cần thêm "Nhân viên mua hàng"
(`purchaser_id` — hoặc tái dùng `salesperson_id` đổi nghĩa theo vai). "Rủi ro về hóa đơn" = [phase sau].

> **Ghép migration:** vì KH & NCC chung `parties`, làm **1 migration parties chung** (mục 7) phủ
> cả hai vai — không tách. `is_customer`/`is_supplier` cho phép 1 bản ghi kiêm 2 vai (dual-role).

---

## 4C. ĐÀO HÀNG LOẠT — 21 danh mục còn lại (đã quét list + cấu trúc, 2026-07-09)

### 4C.1 Danh mục CẤU HÌNH / NGHIỆP VỤ (giá trị mới — KeToan thiếu hoặc hardcode)
| Danh mục | Route | Cột / cấu trúc MISA | KeToan hiện có | Gap / cần bổ sung | Ưu tiên |
|---|---|---|---|---|---|
| **Tài khoản ngầm định** | `DIAccountDefaultNew` | lọc Loại chứng từ · **Loại \| TK Nợ \| TK Có** | định khoản **hardcode** trong posting.ts | bảng `default_accounts` (voucher_type→TK Nợ/Có) cho cấu hình | **Cao** |
| **Tài khoản kết chuyển** | `DIAccountTransfer` | Thứ tự · Mã · **Kết chuyển từ→đến** · Bên · Loại · Diễn giải | kết chuyển 5/6/7/8→911→4212 **hardcode** (allocation.ts) | bảng `transfer_rules` cấu hình | **Cao** |
| **Tài khoản ngân hàng** | `DIBankAccount` | Số TK · Tên NH · Chi nhánh · Chủ TK · đơn vị · Trạng thái + nút **"TK ngân hàng ngầm định"** + banner e-banking | `bank_accounts` (0014: bank_id, gl_account_id 112x, currency) ✓ | cờ mặc định per company; kết nối Ngân hàng điện tử [phase sau] | Trung |
| **Cơ cấu tổ chức** | `DIOrganizationalStructure` | **cây** Mã/Tên đơn vị · Địa chỉ · **Cấp tổ chức** (Tổng công ty/Chi nhánh/Phòng ban) · Trạng thái | `departments` (0013) + parent_id (0015) | ADD `org_level` (tổng cty/chi nhánh/phòng ban); FE cây | Trung |
| **Loại chứng từ** | `DIVoucherType` | Mã · Tên (36 loại: BHCTT, CKTM, CPL, GBC, KCCPSX, KHTSCĐ, MHCTT, NKCCDC...) | enum voucher_type **hardcode** + naming series | catalog `voucher_types` (gắn naming series + default account) | Trung |
| **Biểu tính thuế thu nhập** | `DIPersonalIncomeTaxRate` | radio phiên bản **theo năm** · Bậc · ngưỡng tháng/năm (Từ/Đến) · **Thuế suất %** (2026 = 5 bậc 5/10/20/30/35) | payroll tính TNCN **hardcode** | bảng `pit_brackets` (year, level, from, to, rate) cấu hình | Trung (nếu làm payroll thật) |
| **Ký hiệu chấm công** | `DITimeSheetSign` | Ký hiệu · Diễn giải · **Tỷ lệ hưởng lương %** · mặc định · **nửa ngày** (29 dòng: +, -, Ô, H, KL, LĐ, LT...) | ✗ | bảng `timesheet_symbols` (nếu làm chấm công) | Thấp [phase sau] |
| **Biểu thuế TTĐB** | `DISpecialConsumptionTaxTable` | cây · Tên nhóm HHDV · ĐVT · **Thuế suất %** (158 dòng seed pháp lý) | ✗ | seed reference table | Thấp [phase sau] |
| **Biểu thuế tài nguyên** | `DIResourcesTaxTable` | cây · Tên · ĐVT · Thuế suất % · **Ngày hiệu lực từ/đến** · Giá tối thiểu BTC (939 dòng seed) | ✗ | seed reference table | Thấp [phase sau] |

### 4C.2 Danh mục "mã+tên" ĐƠN GIẢN (đã có ở KeToan qua factory `simpleLookup`)
> Đều khớp khuôn `createLookupRoutes`/`SimpleLookupPage` — chỉ cần đối chiếu cột phụ.

| Danh mục | Route | Cột đặc thù MISA | KeToan (bảng) | Trạng thái |
|---|---|---|---|---|
| Nhóm khách hàng, NCC | `DIAccountObjectGroup` | Mã · Tên · **Thuộc** (cây) · Diễn giải | `party_groups` (+parent_id 0015) | ✓ đủ |
| Nhóm vật tư, HH, DV | `DIInventoryItemCategory` | Mã · Tên · Thuộc (cây) | `item_groups` (+parent_id 0015) | ✓ đủ |
| Đơn vị tính | `DIUnit` | ĐVT · **Mô tả** · Trạng thái (37 dòng) | `units` (0014) | ✓ đủ |
| Đối tượng tập hợp chi phí | `DIJobList` | mã+tên (empty-state) | `cost_centers` (0013)+line 0018 | ✓ đủ |
| Khoản mục chi phí | `DIExpenseItem` | mã+tên+cây (empty-state) | `expense_items` (0014)+line 0018 | ✓ đủ |
| Công trình | `DIProjectWork` | mã+tên (+loại CT) | `projects` (0013, FK project_type) | ✓ đủ |
| Loại công trình | `DIProjectWorkCategory` | mã+tên | `project_types` (0013) | ✓ đủ |
| Ngân hàng | `DIBank` | **Logo** · Tên viết tắt · Tên đầy đủ (32 seed) | `banks` (0013, short_name 0015) | ✓ (gap: logo ảnh) |
| Loại công cụ dụng cụ | `DISupplyCategory` | mã+tên | `asset_categories` type=tool (0013) | ✓ đủ |
| Loại tài sản cố định | `DIFixedAssetCategory` | mã+tên | `asset_categories` type=fixed_asset (0013) | ✓ đủ |
| Điều khoản thanh toán | `DIPaymentTerm` | mã+tên+số ngày (empty-state) | `payment_terms` (0013, discount 0015) | ✓ đủ |
| Mục thu/chi | `DIBudgetItem` | Mã · Tên · **Loại thu/chi** · **Phát sinh định kỳ** (42 seed) | `cashflow_categories` (direction 0013, is_recurring 0015) | ✓ đủ |
| Mã thống kê | `DIListItem` | mã+tên | `statistics_codes` (0013) | ✓ đủ |
| Loại tiền | `DICurrency` | Mã · Tên · **Tỷ giá quy đổi** (169 seed) | `currencies` (0014, symbol+rate) | ✓ (KeToan seed ít hơn) |

> **Kết luận hàng loạt:** 14/21 danh mục còn lại **KeToan đã có đủ** (factory simpleLookup). **7 danh mục cấu hình** là phần giá trị mới — trong đó **Tài khoản ngầm định + Tài khoản kết chuyển** đáng làm nhất (biến logic hardcode → cấu hình được), phần thuế/chấm công để [phase sau] theo nhu cầu.

---

## 4D. ĐÀO SÂU LIVE: Vật tư hàng hóa (`/app/DI/DIInventoryItems`) — deep, thay spec [[47]] khối 2
> Bổ sung/chỉnh so với doc 47 (vốn từ ảnh help-center). Ảnh live `17–22`.

**Danh sách (ảnh `17`):** 2 KPI clickable **SẮP HẾT HÀNG** (cam, qty<min) · **HẾT HÀNG** (đỏ, qty=0);
cột Tên · Mã · **Giảm thuế theo quy định** (badge) · **Tính chất** · Số lượng tồn · Giá trị tồn ·
Sửa▾; toolbar có thêm **icon barcode** + Excel▾. Row action Sửa▾.

**Bấm Thêm → picker "Chọn tính chất hàng hóa dịch vụ" (ảnh `18`)** = right-sheet 6 lựa chọn
(icon+tên+mô tả): **Hàng hóa · Dịch vụ · Nguyên vật liệu · Thành phẩm · Công cụ dụng cụ · Combo
sản phẩm**. Trong form có link **"Thay đổi tính chất"** quay lại picker. (khớp doc 47 khối 2b)

**Form "Thông tin vật tư, hàng hóa, dịch vụ" — loại Hàng hóa (ảnh `19–22`):** right-sheet cuộn dài.
- **Phần trên:** Tên* · Mã* (VT00001) · **Nhóm VTHH** (multi-tag "HH ×" + ＋ + ▾ — chọn NHIỀU nhóm) ·
  **Đơn vị tính chính** (link ＋ ▾ → units, quick-create) · **Giảm thuế theo quy định** (dropdown +
  link "Tra cứu giảm thuế") · **ảnh sản phẩm** (upload, icon sửa/xóa) · Thời hạn bảo hành (số + đơn
  vị Tháng/Năm/Ngày) · Số lượng tồn tối thiểu · Nguồn gốc · Mô tả · **Diễn giải khi mua** · **Diễn
  giải khi bán** · **Loại hàng hóa đặc trưng** (?).
- **▸ Thông tin ngầm định** (lưới 4 cột, có AI "Trợ lý số AVA gợi ý Thuế suất GTGT"):
  | Cột 1 (TK) | Cột 2 (TK) | Cột 3 (đơn giá) | Cột 4 (thuế) |
  |---|---|---|---|
  | Kho ngầm định (link ＋) | TK giảm giá **5213** | Đơn giá mua cố định (+picker …) | **Thuế suất GTGT %** (AI) |
  | Tài khoản kho **156** | TK trả lại **5212** | Đơn giá mua gần nhất (…) | Thuế suất thuế NK % |
  | TK doanh thu **5111** | TK Chi phí **632** | **Đơn giá bán** (…) | Thuế suất thuế XK % |
  | TK chiết khấu **5211** | Tỷ lệ CKMH % | — | **Nhóm HHDV chịu thuế TTĐB** (link → Biểu thuế TTĐB) |
- **▸ Chiết khấu bán hàng:** dropdown mode ("Không chiết khấu" / theo SL) + lưới [Số lượng từ ·
  Số lượng đến · % chiết khấu] + Thêm/Xóa dòng. (item_discount_tiers)
- **▸ Đơn vị chuyển đổi:** lưới [Đơn vị chuyển đổi · **Tỷ lệ chuyển đổi** · **Phép tính (Phép nhân/Phép
  chia)** · Mô tả · 🗑] + Thêm/Xóa dòng. **⚠ Mới so doc 47:** có cột **Phép tính nhân/chia** (không chỉ
  ratio). VD "1 tạ = 100kg, 1 két = 20 chai".
- **▸ Công thức tính số lượng ⚠ (SECTION MỚI — doc 47 CHƯA có):** thiết lập công thức tính SL trên
  chứng từ. **Dựa trên cách tính** (dropdown) + **Công thức** (textarea) + **formula builder**: biến
  **Chiều dài · Chiều rộng · Chiều cao · Bán kính · Lượng** + toán tử **+ − * / ( )** + **Kiểm tra công
  thức**. → tính SL theo kích thước (vd vật liệu tấm/ống). KeToan ✗ → [phase sau, niche].
- **▸ Thông tin bổ sung:** **5 trường mở rộng** (custom fields). KeToan ✗.

**Khác biệt theo loại** (doc 47 khối 2h, giữ nguyên): Dịch vụ bỏ kho/bảo hành/min-stock (track=0);
NVL/Thành phẩm/CCDC có kho; **Combo** thêm section **"Mặt hàng chi tiết"** [Mã hàng · Tên · ĐVT · SL]
(combo_details). 

**Gap so hiện trạng KeToan (doc 47 khối 2 đã làm migration 0024 phủ phần lớn):** đã có nhóm multi-tag,
6 tính chất, lưới TK ngầm định, chiết khấu bậc, đơn vị chuyển đổi, combo. **CÒN THIẾU (mới phát hiện
live):** (a) cột **"Phép tính" nhân/chia** trên đơn vị chuyển đổi (`item_uom_conversions` +`operation`);
(b) **Công thức tính số lượng** (bảng `item_qty_formula`: based_on, formula, + biến kích thước); (c) **5
trường mở rộng** item; (d) **link Nhóm HHDV chịu thuế TTĐB** → cần danh mục Biểu thuế TTĐB (phase sau);
(e) ảnh sản phẩm R2 (doc 47 đã bỏ qua). Ưu tiên: (a)(c) dễ & hữu ích; (b)(d) phase sau.

---

## 4E. ĐÀO SÂU LIVE: Nhân viên (`/app/DI/DIEmployee`) — xác nhận [[47]] khối 1 (đã triển khai)
> Ảnh live `23–26`. Kết luận: form khớp doc 47 và **KeToan đã làm đủ** (0020/0021/0023) — không gap mới.

**Danh sách:** cột Mã · Tên · **Chức danh** · **Trạng thái người dùng** (Đang hoạt động / Chờ quản trị
phê duyệt) · **Tên đơn vị** · **Số tài khoản** · Chức năng (Sửa▾ / **Gửi email/SMS kích hoạt▾**); toolbar
có **"Nhập từ Excel▾"** đứng riêng. → "Trạng thái người dùng" + "Gửi email/SMS kích hoạt" + Email/SĐT
tài khoản = **tạo tài khoản đăng nhập AMIS** cho NV — **ngoài scope KeToan** (KeToan không quản user AMIS).

**Form "Thông tin nhân viên":** header checkbox **Là khách hàng / Là nhà cung cấp** (dual-role, không có
Tổ chức/Cá nhân). Field chung: Mã* · Tên* · Ngày sinh · Giới tính (Nam/Nữ) · **Đơn vị*** (dropdown org,
required) · Số CMND · Ngày cấp · Nơi cấp · **Số hộ chiếu** · **Chức danh*** (required). **4 tab:**
- **Thông tin liên hệ:** Địa chỉ · Email · ĐTDĐ · ĐT cố định + khối **THÔNG TIN TÀI KHOẢN** (Email/SĐT
  tài khoản → tạo login AMIS — ngoài scope).
- **Thông tin tiền lương:** Lương thỏa thuận · Hệ số lương · Lương đóng bảo hiểm · MST · **Loại hợp đồng***
  (phân loại TNCN) · Số người phụ thuộc. → KeToan 0020 ✓.
- **Tài khoản ngân hàng:** lưới [Số TK · Tên NH · Chi nhánh · Tỉnh/TP · 🗑] + Thêm dòng/Xóa tất cả → `employee_bank_accounts` 0023 ✓.
- **Thông tin người phụ thuộc [Mới]:** lưới [Họ tên · Quan hệ · Ngày sinh · MST · **Loại giấy tờ** · **Số
  giấy tờ** · Bắt đầu tính giảm trừ] + Thêm người phụ thuộc/Xóa tất cả → `employee_dependents` 0021 ✓.

**Gap Nhân viên:** không có mới. Duy nhất ngoài scope: **tạo user AMIS** (trạng thái người dùng, kích hoạt
email/SMS) — KeToan không làm quản lý tài khoản đăng nhập AMIS.

---

## 4F. ĐÀO SÂU LIVE: Hệ thống tài khoản / COA (`/app/DI/DIAccount`) — xác nhận [[47]] khối 3
> Ảnh live `27–28`. Kết luận: khớp doc 47, KeToan đã làm 3a/3b (0025/0026). Còn 3c + 3d.

**Danh sách (206 TK — TT200 đầy đủ):** cây; cột **Số TK · Tên · Tính chất (Dư Nợ/Dư Có/Lưỡng tính) ·
Tên tiếng Anh · Diễn giải · Trạng thái · Sửa▾**; toolbar: search · **Mở rộng** (expand all) · Excel · gear ·
**Chuyển tài khoản hạch toán** · Thêm▾. (131/138 = Lưỡng tính, có tên tiếng Anh)

**Form "Thêm Tài khoản":** Số TK* · Tên* · **Tài khoản tổng hợp** (parent) · **Tính chất*** (Dư Nợ / Dư
Có / Lưỡng tính / **Không có số dư**) · Diễn giải · ☐ **Có hạch toán ngoại tệ**.
- **▼ Theo dõi chi tiết theo — 11 dimension** (mỗi cái checkbox + **dropdown giá trị mặc định/mức**):
  Đối tượng · Đối tượng THCP · Đơn đặt hàng · Hợp đồng mua · Đơn vị · Mục thu/chi · Tài khoản ngân hàng ·
  Công trình · Hợp đồng bán · Khoản mục CP · Mã thống kê.
- **▼ Tên tài khoản theo ngôn ngữ:** nút **"Dịch từ tên Tiếng Việt"** + Tên tiếng Anh · Trung · Hàn.

→ Khớp KeToan: `accounts.nature` (Dư Nợ/Có/Lưỡng tính/none) + 11 cờ `track_*` + `track_config` JSON
(mode dropdown) + english/chinese/korean_name (migration 0025 + 0026). ✓

**Gap COA (còn lại từ doc 47, ĐỀU đụng/nhạy cảm):**
- **3c "Chuyển tài khoản hạch toán"** (toolbar) — di chuyển GL/voucher_lines/số dư/danh mục từ TK cũ→mới.
  **⚠ ĐỤNG GL** → cần review đối kháng. Chưa làm.
- **3d Seed đủ TT200 (206 TK)** — KeToan seed ~29 TK (TT99 tối giản). Tùy chọn (migration seed cho company mới).

---

## 4G. ĐÀO SÂU LIVE: Kho (`/app/DI/DIStock`) — xác nhận [[47]] khối 4 (đã triển khai)
> Ảnh live `29`. Danh sách kho = **empty-state** (Thêm / Nhập từ Excel / Xem danh sách chứng từ).
> **Modal "Thêm Kho":** **Mã*** · **Tên*** · **Tài khoản kho** (dropdown → accounts, thường 156/152/155) ·
> **Địa chỉ** (textarea) + Hủy / Cất / Cất và Thêm. → khớp KeToan `warehouses` (0013) + `gl_account_id`
> (0022) ✓. **Không gap mới.**

## 4H. TỔNG KẾT ĐÀO SÂU 4 FORM GIÀU (so với doc 47)
| Form | doc 47 | Live re-dig | Gap còn lại |
|---|---|---|---|
| **Vật tư hàng hóa** | khối 2 (0024) | **thêm 3 phát hiện mới** | (a) Đơn vị chuyển đổi **cột Phép tính nhân/chia**; (b) **Công thức tính số lượng** (builder kích thước); (c) **5 trường mở rộng** item; (d) link Nhóm TTĐB; (e) ảnh SP R2 |
| **Nhân viên** | khối 1 (0020/0021/0023) | xác nhận đủ | không (trừ tạo user AMIS — ngoài scope) |
| **Hệ thống TK (COA)** | khối 3 (0025/0026) | xác nhận đủ | **3c Chuyển TK hạch toán** (⚠ đụng GL); **3d seed TT200 206 TK** |
| **Kho** | khối 4 (0022) | xác nhận đủ | không |

> **Kết luận:** doc 47 chính xác cho Nhân viên/COA/Kho (đã triển khai). **VTHH có 3 chi tiết doc 47 bỏ
> sót** — nên bổ sung (a)(c) dễ làm; (b)(d) phase sau. Việc "đào lại live" giúp bắt đúng phần thiếu này.

---

## 5. Liên kết chéo (Khách hàng/NCC → phân hệ khác của KeToan)
- **Bán hàng / Quản lý hóa đơn / Công nợ phải thu:** KH là đối tượng chính; `ar_account_id`
  (131) + `credit_limit` + `payment_days` chi phối định khoản & cảnh báo hạn mức/hạn nợ.
- **Quỹ / Ngân hàng:** phiếu thu chọn KH (đối trừ công nợ 131).
- **Báo cáo:** công nợ phải thu theo KH, tuổi nợ (aging) dùng `parties` + GL 131.
- **Nhân viên bán hàng:** link `salesperson_id` → thống kê doanh số theo NV.

## 6. Gap analysis Khách hàng (đối chiếu `parties` thật — migrations 0002 + 0016)
> KeToan `parties` ĐÃ có: is_organization, group_id, salesperson_id, credit_limit, payment_days,
> payment_term_id, ar_account_id/ap_account_id, tax_code, website, invoice_email, id_number,
> is_internal, contact_person, foreign_name, bank_account(text đơn). → phần lớn field phẳng ĐÃ đủ.

| Hạng mục | MISA có | KeToan hiện có | Cần bổ sung | Đụng GL? |
|---|---|---|---|---|
| Tổ chức/Cá nhân | ✓ | `is_organization` | – (FE render 2 biến thể field) | – |
| Nhóm KH (cây "Thuộc") | ✓ | `group_id`, bảng `party_groups` **phẳng** | ADD `party_groups.parent_id` (cây) | – |
| NV bán hàng | ✓ | `salesperson_id` | – | – |
| Hạn mức / số ngày nợ / điều khoản / TK 131 | ✓ | credit_limit, payment_days, payment_term_id, ar_account_id | – | – |
| CCCD chi tiết | ✓ (số/ngày/nơi cấp) | `id_number` (chỉ số) | ADD `id_issue_date`, `id_issue_place` | – |
| Mã số ĐVQHNS | ✓ | ✗ | ADD `budget_unit_code` | – |
| Người liên hệ có cấu trúc | ✓ (xưng hô/tên/email/sđt) | `contact_person` (text đơn) | ADD `contact_title/…` hoặc bảng `party_contacts` | – |
| Đại diện theo PL | ✓ | ✗ | ADD `legal_rep` | – |
| **TK ngân hàng nhiều dòng** | ✓ (lưới) | `bank_account` (1 text) | **bảng con `party_bank_accounts`** (mirror `employee_bank_accounts` 0023) | – |
| **Địa chỉ giao hàng nhiều dòng** | ✓ (lưới) | ✗ | **bảng con `party_shipping_addresses`** | – |
| **Vị trí địa lý (Tỉnh/Quận/Xã)** | ✓ (cascade) | address text đơn | dataset địa giới VN + cột `province/district/ward` | – |
| **Là nhà cung cấp** (1 bản ghi 2 vai) | ✓ | party_type đơn (customer HOẶC supplier) | cờ `is_customer`/`is_supplier` (hoặc quan hệ) | – |
| Tổng công ty/Chi nhánh (cây KH) | ✓ | ✗ | ADD `parent_party_id` | – |
| 5 trường mở rộng | ✓ | ✗ | ADD `ext_field_1..5` + `ext_label_1..5` (hoặc JSON) | – |
| Nhập từ Excel | ✓ | ✗ | wizard import (tính năng lớn, [phase sau]) | – |
| Tra cứu MST/CCCD auto-fill | ✓ | ✗ | API tra cứu ngoài ([phase sau]) | – |
| Tiện ích: Gộp KH / Cập nhật mã KH | ✓ | ✗ | công cụ merge + bulk recode | ⚠ Gộp đụng tham chiếu GL/HĐ → review |
| Tiện ích: đồng bộ/chuẩn hóa AMIS, AI địa chỉ | ✓ | ✗ | [phase sau] (ngoài hệ sinh thái) | – |

> **✅ DOC 48 CORE ĐÃ XONG 2026-07-09:** §4/§6/§7 Khách hàng/NCC (v0.29.0, mig 0027) ·
> §4D VTHH ĐVT nhân/chia + 5 trường mở rộng item (v0.30.0, mig 0028) · §4C.1 Cấu hình
> định khoản default_accounts + transfer_rules, engine kết chuyển đọc config fallback
> hardcode (v0.31.0, mig 0029). **Còn lại đều [phase sau]:** dataset địa giới VN, import
> Excel, tra cứu MST/CCCD, biểu thuế TTĐB/tài nguyên, seed TT200 206 TK, §3c Chuyển TK
> hạch toán (⚠ đụng GL). Chi tiết §6/§7 bên dưới.
>
> **✅ TRẠNG THÁI 2026-07-09 (v0.29.0, migration 0027):** ĐÃ TRIỂN KHAI phần lõi §6/§7
> — ADD COLUMN parties (budget_unit_code, legal_rep, parent_party_id, contact_title/email/phone,
> note, ext_label/value_1..5) + bảng con `party_shipping_addresses`; TK ngân hàng lưới DÙNG LẠI
> `employee_bank_accounts` (key party_id). Form KH/NCC mới `CustomerFormDialog.tsx` 6 tab 1:1 MISA
> (Tổ chức/Cá nhân, dual-role, điều khoản TT auto-fill ngày nợ, lưới bank/địa chỉ giao hàng, 5
> trường mở rộng). Smoke 14/14 pass. **CHƯA làm (phase sau):** dataset địa giới VN (cascade
> Tỉnh/Quận/Xã còn text), tra cứu MST/CCCD auto-fill, Nhập từ Excel, Gộp KH/Cập nhật mã (tiện ích).

## 7. Kế hoạch migration (non-destructive) cho Khách hàng
- `migrations/customer/00NN_parties_customer_enrich.sql`: ADD COLUMN `id_issue_date`,
  `id_issue_place`, `budget_unit_code`, `legal_rep`, `parent_party_id`, `is_customer`,
  `is_supplier`, `ext_field_1..5`, `ext_label_1..5`, (province/district/ward nếu làm địa giới).
- Bảng con: `party_bank_accounts`, `party_shipping_addresses` (khuôn giống `employee_bank_accounts`).
- `party_groups`: ADD `parent_id` (cây).
- Route: mở rộng `parties.ts` (EXTRA_COLS + sub-resource bank/shipping, replace-all).
- FE: nâng form KH (`components/forms/*`) theo 6 tab + 2 biến thể Tổ chức/Cá nhân.
- **Skill misa-recon KHÔNG chạy pipeline** — bàn giao `app-factory`.

---

## 8. Ghi nhận vận hành (bài học lúc chạy — để cập nhật skill)
- MISA render Vue custom → **cây a11y nghèo nhãn**; sweep nút phải dựa **ảnh + tọa độ**, và
  click bằng **`find`→ref** vì **zoom trang dao động** làm tọa độ cố định trượt.
- Renderer thỉnh thoảng **freeze** → `Page.captureScreenshot` timeout; **chụp lại** là được.
- App ở `actapp.misa.vn` (không phải `amis.misa.vn` — trang đó là marketing).

## 9. Trạng thái toàn phân hệ Danh mục (cập nhật 2026-07-09 — đã quét 28/28)
> **Đã đào xong toàn bộ 28 danh mục.** Chi tiết: Khách hàng (mục 4) · Nhà cung cấp (mục 4B) ·
> 21 danh mục còn lại (mục 4C: 14 đơn giản đã có ở KeToan + 7 cấu hình giá trị mới). Các form
> giàu Nhân viên/VTHH/COA/Kho có spec riêng ở [[47_misa_forms_1to1_backlog]]. Bảng dưới là bản
> đồ ưu tiên tổng (chi tiết cột/gap xem mục 4C).

| Danh mục | Độ phức tạp dự kiến | KeToan hiện có | Ưu tiên |
|---|---|---|---|
| Nhà cung cấp | ✅ **ĐÃ đào (mục 4B)** — song sinh KH, TK 331 | `parties` supplier | Làm cùng KH (1 migration) |
| Nhân viên | Cao — **đã bóc ở 47 (khối 1)** | `parties` employee + sub-tables | Đã có spec |
| Nhóm KH/NCC | Thấp (mã/tên/thuộc/diễn giải) | `party_groups` (thiếu cây) | Trung |
| Vật tư hàng hóa | Rất cao — **đã bóc ở 47 (khối 2)** | `inventory_items` | Đã có spec |
| Kho | Thấp — **đã bóc ở 47 (khối 4)** | `warehouses` | Đã có spec |
| Nhóm VTHH · Đơn vị tính | Thấp | `item_groups`, `units` | Thấp |
| Hệ thống TK (COA) | Cao — **đã bóc ở 47 (khối 3)** | `accounts` | Đã có spec |
| Tài khoản kết chuyển · ngầm định | Trung (cấu hình TK mặc định) | một phần | Trung |
| Đối tượng tập hợp CP · Khoản mục CP · Công trình · Loại công trình | Thấp–Trung | `cost_centers`, `projects`, `project_types` | Trung |
| Ngân hàng · Tài khoản ngân hàng | Trung | `banks` (thiếu "TK ngân hàng" = 112) | Trung |
| Cơ cấu tổ chức | Trung (cây phòng ban) | `departments` (phẳng) | Trung |
| Loại CCDC · Loại TSCĐ | Thấp | `asset_categories` | Thấp |
| Biểu thuế TTĐB · Tài nguyên | Trung (biểu suất) | ✗ | Thấp |
| Ký hiệu chấm công · Biểu tính thuế TNCN | Trung | một phần payroll | Thấp |
| Điều khoản TT · Mục thu/chi · Mã thống kê · Loại tiền · Loại chứng từ | Thấp | payment_terms, cashflow_categories, statistics_codes, (loại tiền ✗), (loại chứng từ = naming series) | Thấp |

## 10. Album screenshot (bằng chứng, thư mục `misa-recon/danh-muc/screenshots/`)
> Ảnh chụp trong phiên (ID nội bộ); nếu cần lưu file kèm repo sẽ export ở lượt sau.
| # | Chứng minh |
|---|---|
| 01 | Hub Danh mục — bản đồ 10 nhóm / 28 danh mục |
| 02 | Danh sách Khách hàng (KPI + cột + row action) |
| 03–05 | Sweep nút: Thêm▾ (Nhập Excel), Tiện ích menu, Lọc panel |
| 06 | Loại KH = Tổ chức/Cá nhân |
| 07 | Form KH — Thông tin liên hệ |
| 08 | Tab Điều khoản thanh toán (TK 131, hạn mức) |
| 09 | Tab Tài khoản ngân hàng (lưới nhiều dòng) |
| 10 | Tab Địa chỉ khác (cascade địa giới + giao hàng) |
| 11 | Tab Thông tin bổ sung (5 trường mở rộng) |
| 12 | Quick-create Nhóm KH (Mã/Tên/Thuộc/Diễn giải) |
| 13 | Form KH — biến thể Cá nhân (CCCD/ngày/nơi cấp) |
| 14 | Danh sách NCC (KPI phải trả + cột "Rủi ro về hóa đơn") |
| 15 | Form NCC (dual-role "Là khách hàng", NV mua hàng) |
| 16 | Tab Điều khoản TT của NCC — TK công nợ phải trả 331 |
