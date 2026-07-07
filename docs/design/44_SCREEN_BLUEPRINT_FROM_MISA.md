# 44 — Screen Blueprint (nhân bản UX MISA, dựng lại React/shadcn)

> **Nguồn thiết kế (design reference):** FE Vue của app Frappe **MISA AMIS / `vn_accounting`** (`C:\Toka\vn_accounting\frontend`). Chỉ lấy **ý tưởng bố cục / luồng / UX** — KHÔNG port code Vue, KHÔNG dùng Frappe.
> **Stack thực thi:** **React SPA + shadcn/ui + TanStack Table + RHF/Zod + Recharts** (chuẩn AppWeb) trên backend **REST Cloudflare Worker (Hono) + D1 + R2** sạch (xem BRD `42_BRD_ACCOUNTING_CORE.md` Mục 6 & 12.1 cho endpoint).
> **Quan hệ tài liệu:** file này là bản chi tiết màn hình cho **Mục 7** của BRD 42. Khi mâu thuẫn phạm vi/nghiệp vụ → **BRD 42 (Mục 12) là thẩm quyền cuối**. MISA rộng hơn core; các màn ngoài core MVP được đánh dấu **[design-ref, phase sau]**.
> **Nguyên tắc vàng:** *"Giữ nguyên UX MISA (bố cục, luồng, vocabulary Nợ/Có), viết lại 100% bằng React/shadcn; mọi lời gọi `frappe.*` / `getDoc` / `query_report.run` thay bằng REST endpoint D1."*

---

## 0. Quy ước dựng lại (áp cho mọi màn)

**Map thư viện Vue → React/shadcn:**

| MISA (Vue) | AppWeb (React/shadcn) |
|---|---|
| Bảng danh sách sticky, custom | **TanStack Table** + `Table`/`Badge`/`Checkbox` shadcn; sticky cột đầu/cuối bằng CSS `position:sticky` |
| Side-panel phải 380/396/400/520px (`popIn`) | **`Sheet` side="right"** (width tuỳ biến qua class) |
| Modal overlay center | **`Dialog`** (nghiệp vụ) / **`AlertDialog`** (xác nhận phá huỷ) |
| Thanh tab ngang `ModuleWorkspace` | **`Tabs`** (`TabsList` cuộn ngang) + `DropdownMenu` 2 cột cho "Khác" |
| Command palette Ctrl+K | **`Command` (cmdk)** `CommandDialog` |
| Split-button "Thu/Chi tiền ▾" | `Button` + `DropdownMenu` |
| Toast `useToast` | **`Sonner`/`Toaster`** |
| Filter "chip pill" | `<FilterChip>` bọc `Select`/`DatePicker` |
| Form field | **RHF + Zod**; input readonly nền `muted` |
| Sparkline / donut / bar | **Recharts** (`ComposedChart`/`PieChart`/`AreaChart`) |
| `data-theme` + tokens.css | **`next-themes`** class trên `<html>`; token MISA → CSS variables shadcn |

**Design tokens (giữ từ MISA, map sang shadcn):** primary `#1B4DFF` (`--primary`), **khoá sổ tím `#7A5AF8`** (`--locked`, cố định để nhận diện), success emerald `#12B76A`, warning amber `#F79009`, danger red `#F04438`, info sky. Card radius 10px / control 7px, border 1px, badge trạng thái = **pill có chấm tròn currentColor**. Số tiền `tabular-nums`, âm bọc ngoặc `(1.234)` màu đỏ. Ngày hiển thị dd/MM/yyyy, lưu ISO.

**6 trạng thái bắt buộc mỗi màn** (chuẩn AppWeb, mở rộng 3-state MISA): `loading` skeleton · `empty-chưa-có` (CTA tạo) · `empty-lọc-không-ra` · `error` (tiếng Việt + nút Thử lại) · `permission-denied` · `success-toast`. **Không bao giờ mock** — mọi số liệu gọi REST thật.

**Ngữ cảnh toàn cục (thay `toka:company` event của MISA):** company hiện hành qua **company switcher** trên Topbar → set header `X-Company-Id`; đổi công ty → invalidate query (TanStack Query) reload theo company. Năm tài chính chọn tương tự. Lưu `localStorage` + React context, không dùng CustomEvent.

**Trạng thái chứng từ (5, giữ vocabulary MISA, khớp BRD Mục 4B):** Nháp (`draft`, xám) · Chờ duyệt (`pending_approval`, amber) · Đã duyệt (`approved`, sky) · Đã ghi sổ (`posted`, emerald) · Đã huỷ (`cancelled`, đỏ gạch ngang) · **Đã khoá sổ** (overlay tím `locked` khi `posting_date ≤ closing_date` hoặc kỳ `closed`). Badge luôn pill + dot.

---

## Nhóm A — Shell / Navigation

### A.1 App Shell (khung layout gốc)
- **Nguồn Vue:** `src/App.vue`, `main.js`, `styles/tokens.css`.
- **Bố cục:** flex ngang 100vh overflow hidden. Trái `<AppSidebar>` 234px (thu gọn 64px). Phải cột dọc: `<AppTopbar>` cao 52px (flex:none) → `<main>` flex:1 overflow auto chứa router outlet + `<CommandPalette>` + `<Toaster>`. `@media print` ẩn shell, chỉ in `<main>`.
- **Component:** `SidebarProvider` shadcn hoặc grid CSS 2 cột; theme `next-themes`; tokens.css → CSS variables.
- **Thao tác/nút:** Ctrl/Cmd+K mở Command Palette; Esc đóng overlay; toggle sidebar (lưu `localStorage`); toggle theme 3 chế độ (sáng/tối/hệ thống).
- **Luồng:** shell sở hữu context `{company, fiscalYear, theme, sidebarCollapsed}`; mọi màn con đọc context này để gọi API.

### A.2 Sidebar điều hướng (core rút gọn)
- **Nguồn Vue:** `AppSidebar.vue`, `nav.js` (18 mục MISA).
- **Bố cục:** `<aside>` dọc, header logo "Toka Kế toán" 52px, `<nav>` scroll, mỗi mục cao 31px icon 17px + label; active nền `--primary-soft` chữ primary; footer nút thu gọn. Component: `Sidebar` + `SidebarMenuButton`, `isActive` khớp exact `/` hoặc prefix.
- **Menu CORE (cắt còn theo BRD 42, bỏ mục ngoài scope kho/lương/TSCĐ...):** Tổng quan `/` · Chứng từ `/accounting/vouchers` · Tiền mặt & Tiền gửi `/accounting/cash` · Sổ cái `/accounting/gl` · Kết chuyển & Khoá sổ `/accounting/period-allocation` · Danh mục `/accounting/masters` (hub COA + đối tượng) · Số dư đầu kỳ `/accounting/opening` · Báo cáo `/accounting/reports` · Quản trị `/accounting/admin`. Giữ **icon + thứ tự nhóm** kiểu MISA; các mục MISA ngoài core (Mua/Bán/Kho/Lương/Thuế/Giá thành) **không render ở MVP** — chừa chỗ phase sau.
- **Thao tác:** click → `navigate(path)`; tooltip = label khi thu gọn.

### A.3 Topbar
- **Nguồn Vue:** `AppTopbar.vue`.
- **Bố cục:** header 52px flex. Trái: **Company switcher** (nút toà nhà + tên công ty + caret → `DropdownMenu` list `companies` user được gán, tick công ty hiện hành) + divider + **chọn Năm tài chính** (`FiscalYear`). Spacer. Ô search `Command` trigger (Ctrl K). Nút theme. Chuông thông báo (`DropdownMenu`, badge dot). Avatar `Avatar` + menu (Hồ sơ, Đổi mật khẩu, Phân quyền, Đăng xuất).
- **Component:** `DropdownMenu`/`Popover`, `Avatar`, `Badge`.
- **Thao tác/luồng:** chọn công ty → set `X-Company-Id` + `localStorage` + invalidate mọi query. Chọn FY → filter kỳ. Chuông → GET `/notifications` (in-app). Đăng xuất → POST `/auth/logout` → `/login`. **Khác MISA:** không gọi `frappe logout`; dùng session HttpOnly.

### A.4 Command Palette (Ctrl+K)
- **Nguồn Vue:** `CommandPalette.vue`.
- **Bố cục:** `CommandDialog` (cmdk) center 620px; nhóm **Màn hình** / **Tạo chứng từ** / **Hành động**; item icon + label + hint phải; footer hint phím; empty state.
- **Thao tác:** ↑↓ chọn, Enter chạy, Esc đóng; tìm bỏ dấu (normalize NFD). Danh sách: điều hướng các route core + "Lập phiếu thu/chi", "Lập chứng từ NVK", "Khoá sổ", "Kết chuyển", "Nhập số dư đầu kỳ". Triết lý MISA: *không giấu tính năng trong menu Khác*.

### A.5 Toast Host
- **Nguồn Vue:** `ToastHost.vue` + `useToast`.
- **Bố cục/Component:** `Sonner` góc phải dưới, border-left 3px theo loại (success/warning/danger/info). Dùng cho mọi kết quả cất/ghi sổ/lỗi.

---

## Nhóm B — Dashboard

### B.1 Dashboard Tổng quan
- **Nguồn Vue:** `DashboardPage.vue` + `dashboard/{DashKpiCard,DashChart,DashAgingCard,DashDonutCard,DashChecklist}.vue`.
- **Bố cục:** container max-w 1440. Header: h1 "Tổng quan" + subtitle (công ty · năm) + **segmented kỳ** `['Tháng này','Quý này','Năm nay','Tuỳ chọn']` (`ToggleGroup`; "Tuỳ chọn" hiện 2 `DatePicker` + Áp dụng) + nút refresh "Số liệu tính đến HH:MM".
  - **Hàng KPI:** grid auto-fit minmax(225px). 4 `Card`: mỗi card label + badge delta% + value 23px tabular + note + **sparkline Recharts** (`AreaChart` mini).
  - **Hàng 2:** trái `DashChart` (doanh thu–chi phí–lợi nhuận 12 tháng, Recharts `ComposedChart` bar+line); phải 2 `DashAgingCard` (aging công nợ AR/AP, thanh stacked theo bucket tuổi nợ).
  - **Hàng 3:** 2 `DashDonutCard` (cơ cấu doanh thu / chi phí, `PieChart`).
  - `DashChecklist`: `Popover` nổi góc phải dưới "Thiết lập ban đầu · done/total" + `Progress` + list bước tick.
- **Cột/field KPI (core-hoá theo BRD):** Số voucher nháp · Tổng phát sinh kỳ · Lãi/lỗ tạm tính · Ngày khoá sổ hiện hành (thay các KPI bán/mua hàng của MISA). Chart doanh thu/chi phí suy từ GL loại 5/7 vs 6/8.
- **Thao tác/luồng:** đổi kỳ → reload song song các section. Endpoint REST (thay `dashboard.get_*` của Frappe): `GET /dashboard/kpis`, `/dashboard/revenue-expense-series?months=12`, `/dashboard/breakdown`, `/dashboard/aging?party_type=`, `/dashboard/setup-checklist` — tất cả kèm `X-Company-Id` + khoảng kỳ. Mỗi block đủ 6 trạng thái. Empty CTA → màn Chứng từ / Số dư đầu kỳ.

---

## Nhóm C — Masters (Danh mục + COA)

### C.1 Danh mục — Hub
- **Nguồn Vue:** `masters/MasterHub.vue`, `masterConfig.js`.
- **Bố cục:** container 1280. Grid 3 cột `Card` nhóm chủ đề (**core:** Đối tượng công nợ [Party/KH/NCC], Tài khoản [COA], Khác [đơn vị tính, khoản mục nếu bật]); mỗi card list `Button` ghost (tên danh mục + số đếm tabular + caret). Dưới: `Table` "Quy tắc đánh số chứng từ" (naming series, chỉ xem) 5 cột: Loại CT, Tiền tố, Số tiếp theo, Format, Xem trước. **Cắt** các nhóm MISA ngoài core (vật tư/kho/cơ cấu tổ chức/tài sản) khỏi MVP.
- **Thao tác/luồng:** click item → mở danh sách tương ứng (COA có trang cây riêng C.3; Party dùng generic C.2). Đếm số qua `GET /<doctype>/count`. Naming series đọc từ cấu hình `accounting_sequences` (format `{TYPE}-{YYYY}-{NNNN}`).

### C.2 Danh mục generic (bảng + form Sheet)
- **Nguồn Vue:** `masters/MasterGenericList.vue`, `masterConfig.js` (GENERIC_TYPES).
- **Bố cục:** breadcrumb "Danh mục / {label}" + nút "Thêm {addLabel}" (primary). Thanh bulk (khi có cột trạng thái): "x/y chọn" + Chọn tất cả + "Ngừng theo dõi hàng loạt". **TanStack Table**: cột động từ config (cột đầu Mã màu primary click sửa; cột trạng thái = `Badge` pill; `Checkbox` chọn dòng). `Sheet` phải 380px: field theo config (`text/select/check`, `lockOnEdit` khoá field cấu thành mã), footer Huỷ + Cất. RHF + Zod.
- **Đối tượng core:** Party (Customer/Supplier — TK 131/331), Đơn vị tính, Khoản mục chi phí (nếu bật dimension — hiện NULLABLE theo BRD Mục 11).
- **Thao tác/luồng:** `GET /<doctype>` map cột; add/edit → `POST`/`PATCH /<doctype>/:id`; bulk disable = soft-delete (`deleted_at`) qua PATCH. Config JS giữ nguyên tư tưởng MISA (schema-driven: một component phục vụ N danh mục).

### C.3 Chart of Accounts (COA — cây)
- **Nguồn Vue:** `masters/MasterGenericList.vue` (Hệ thống TK) — nâng thành **tree table**.
- **Bố cục:** container 1280. Breadcrumb "Danh mục / Hệ thống tài khoản" + nút "Thêm tài khoản". **TanStack Table dạng cây** (expand/collapse theo `parent_account_id`): checkbox → STT → **số hiệu** (`account_number`) → tên TK → loại (`account_type`/`root_type` suy từ tiền tố 1–9) → is_group (badge) → trạng thái → hành động. Filter `root_type` / `is_group` giữ qua URL. Mobile: card list theo nhóm loại.
  - `Sheet`/`FormDrawer`: link-field **`parent_account`** (`Combobox` searchable), số hiệu, tên, loại, is_group toggle, trạng thái.
- **Thao tác/luồng:** `GET /accounts` (lọc `company_id`), tree build client. Thêm/sửa `POST/PATCH /accounts/:id` — **chặn sửa số hiệu nếu TK đã có GL** (server 409). Không hạch toán vào TK group/inactive. Seed COA TT99 theo từng company.

---

## Nhóm D — Chứng từ (Tiền mặt / Tiền gửi + Form phiếu thu/chi)

> Đây là **cụm màn lõi**. MISA tách Tiền mặt (JE Cash Entry) và Tiền gửi (Payment Entry + JE Bank Entry); ở core ta gộp thành **phân hệ Chứng từ** dùng chung `accounting_vouchers` (voucher_type JV/RV/PV), phân biệt tiền mặt 111 / tiền gửi 112 bằng TK trên dòng — GIỮ UX MISA (workspace tab + list + form 2 header card + grid Nợ/Có + footer).

### D.1 Workspace Chứng từ (shell + tab)
- **Nguồn Vue:** `CashPage.vue` + `workspace/ModuleWorkspace.vue`.
- **Bố cục:** `Tabs` ngang: **Quy trình · Thu, chi tiền · Dự báo dòng tiền · Báo cáo** (bỏ menu "Khác" — MISA CA/BA style). Note phải "Đơn vị: Đồng (VND)". Body render theo tab.
- **Thao tác:** bulk action bar nổi (fixed bottom-center khi chọn ≥1): "{n} đã chọn" | Ghi sổ | Huỷ | In | Xoá (đỏ, `AlertDialog` xác nhận) | X. Esc đóng theo thứ tự. Tab Báo cáo → link `/accounting/reports?sel=<code>`.

### D.2 Danh sách Thu/Chi (MÀN LÕI)
- **Nguồn Vue:** `cash/CashListTab.vue` + `cashStore.js`.
- **Bố cục:** max-w 1440.
  1. **3 thẻ chỉ số** (`Card` grid-3): Tổng thu kỳ · Tổng chi kỳ · Tồn quỹ/số dư TK 111+112 (as-of + ↻).
  2. **Toolbar:** split-button "Thu tiền ▾" (primary, menu loại thu) · split-button "Chi tiền ▾" (outline, menu loại chi + "Trả theo hoá đơn" + "Quyết toán tạm ứng" **[design-ref]**) · nút "Thêm bằng AI" viền gradient · divider · dropdown **Kỳ** (Tháng này/trước/Quý/Năm/Tuỳ chọn) · dropdown **Trạng thái** (5 trạng thái + dot) · ô search 250px (F3) · Xuất Excel · nút ẩn/hiện cột (`Popover` checkbox).
  3. **Dải bulk** khi chọn: Ghi sổ/Huỷ/In/Xoá (enable theo trạng thái hợp lệ: Ghi sổ chỉ `draft`, Huỷ chỉ `posted`, Xoá chỉ `draft`).
  4. **Bảng (TanStack Table)** sticky, min-w 1150: `[checkbox sticky-left]` `[Số phiếu sticky-left, badge lock nếu khoá, màu primary]` `[Ngày HT]` `[Đối tượng]` `[Diễn giải]` `[Loại lý do]` `[Thu (phải, xanh)]` `[Chi (phải)]` `[Trạng thái sticky-right pill]` `[Actions sticky-right hiện khi hover]`. Header sticky nền muted.
  5. **Footer:** "{N} chứng từ · kỳ X" + "Tải thêm (còn N)" | Tổng thu / Tổng chi / Chênh lệch.
- **6 trạng thái** tbody: skeleton 6 dòng / error+Thử lại / empty-chưa-có (CTA +Thu tiền) / empty-lọc / permission-denied / data.
- **Thao tác/luồng:** row click → `Sheet` xem nhanh (D.3). Row actions (hover): Xem nhanh / Sửa (chặn nếu khoá → toast) / Ghi sổ↔Huỷ / In. Split "Thu/Chi" → mở Form (D.5) `?mode=pt|pc&loai=`. Bulk: `POST /vouchers/:id/post|cancel` tuần tự (idempotency-key), `AlertDialog` cho Xoá. Kỳ/Trạng thái → reload server (`GET /vouchers?type=&status=&from=&to=&limit_start=`); search = lọc client. Xuất Excel = CSV BOM UTF-8. **Khác MISA:** post/cancel qua REST endpoint BRD, chặn khoá sổ server-side.

### D.3 Panel Xem nhanh chứng từ (Sheet)
- **Nguồn Vue:** `cash/CashPeekPanel.vue`.
- **Bố cục:** `Sheet` right 400px. Header: (icon lock nếu khoá) + số phiếu + pill trạng thái + X. Banner khoá sổ (nền `locked-soft`) nếu locked. Body: grid 2 cột (Đối tượng/Ngày/Loại/Lý do) + **mini table định khoản** 4 cột `[Diễn giải | TK Nợ | TK Có | Số tiền]` dựng từ `accounting_voucher_lines`, dòng cuối "Tổng tiền" đậm. Dòng audit "Tạo bởi X · sửa lần cuối…".
- **Thao tác:** footer — nếu `cancelled` → "Lập bản đảo (reversal) →" (tạo voucher `REV`, `reversal_of`); else "Mở trang đầy đủ →" (Form D.5) + In. Link "Lịch sử" → `GET /vouchers/:id/audit`. Esc đóng.

### D.4 Tab Quy trình + Dự báo dòng tiền
- **Nguồn Vue:** `cash/CashProcessTab.vue`, `cash/CashFlowForecast.vue`.
- **Quy trình:** `Card` sơ đồ node Thu → Quỹ (tồn TK 111/112 thật) ← Chi + node Khoá sổ / Sổ quỹ; sidebar phải danh mục + báo cáo hay dùng. Node = `Button` outline hover ring primary → chuyển tab / điều hướng.
- **Dự báo [design-ref, phase sau]:** 3 `Card` số dư + bảng bucket tuần (Dự kiến thu/chi/thuần/số dư cuối + mini-bar). Chỉ đọc, `GET /cashflow/forecast`. **Ngoài core MVP** (cần hạn thanh toán hoá đơn) — dựng khung, disable trung thực nếu chưa có data.

### D.5 FORM lập Phiếu thu/chi (MÀN LÕI) — full page
- **Nguồn Vue:** `CashVoucherFormPage.vue` + `cash-form/voucherFormStore.js`.
- **Route:** `/accounting/vouchers/:id?` (hoặc `?mode=pt|pc`). Bố cục full-height:
  - **Topbar:** back + breadcrumb (Chứng từ / Thu-chi / [Phiếu chi PV-2026-0001]) + nút Lịch sử + **badge trạng thái phải** (NHÁP/CHỜ DUYỆT/ĐÃ DUYỆT/ĐÃ GHI SỔ/ĐÃ HUỶ/ĐÃ KHOÁ SỔ). Banner khoá (nền `locked-soft`) nếu locked → nút "Đi tới Bỏ khoá sổ".
  - **Thân** max-w 1280 scroll: `<VoucherHeaderCards>` (D.6) + `<VoucherGrid>` (D.7) + `<VoucherFooter>` (D.8) sticky bottom. Khi locked: `pointer-events:none opacity .55`.
- **Thao tác:** Ctrl+S = save; F9 = thêm nhanh đối tượng. Init theo `:id` (sửa) hoặc `mode` (mới, prefill AI qua query). Rời trang khi dirty → `AlertDialog` (Tiếp tục/Bỏ/Cất). Save: validate dòng có tiền + đủ TK Nợ/Có + **cân Nợ=Có** (chặn nếu lệch, disable nút Post), cảnh báo âm quỹ khi chi. `POST /vouchers` (mới) / `PATCH /vouchers/:id` (draft) rồi upload đính kèm R2. Post riêng qua `POST /vouchers/:id/post`. **Khác MISA:** cân bằng ép integer; nếu tới ngưỡng `approval_rules` → nút đổi thành "Gửi duyệt" + hiện timeline duyệt.

### D.6 Form — 2 Header Cards
- **Nguồn Vue:** `cash-form/VoucherHeaderCards.vue`.
- **Bố cục:** grid 2 cột (1fr / 300px). **Card trái:** Mã đối tượng (`Combobox` lookup Party + nút +thêm nhanh F9) → Tên (readonly tự điền) → Người nộp/nhận → Địa chỉ (readonly) → ô Nhân viên (chỉ hiện khi có dòng TK 141/334) → Loại phiếu (`Select` → tự sinh định khoản mặc định) → Lý do → Kèm theo. **Card phải:** Ngày hạch toán + Ngày chứng từ (`DatePicker`) + Số phiếu (tự sinh, sửa được) + hint "Format PV-{YYYY}-{NNNN} · tiếp theo…".
- **Thao tác:** gõ mã → dropdown lookup (`GET /parties?q=`); chọn → điền tên/địa chỉ (`GET /parties/:id`); +/F9 → `Dialog` thêm nhanh Party (`POST /parties`). Chọn loại phiếu → set định khoản dòng 1. Mọi input `mark()` dirty (RHF `isDirty`). Số phiếu **chỉ cấp thật lúc POST** (atomic, BRD Mục 4B) — form chỉ preview.

### D.7 Form — Lưới hạch toán Nợ/Có
- **Nguồn Vue:** `cash-form/VoucherGrid.vue`.
- **Bố cục:** `Card` "Hạch toán" + `Switch` "Hiển thị tài khoản" + hint (Enter thêm dòng · F9 danh mục). **Editable Table:** `[# | Diễn giải | TK Nợ (input số hiệu + Popover account picker) | TK Có (+picker) | Số tiền (phải, format nghìn) | Đối tượng | (Khoản mục CP nếu bật) | xoá dòng hover]`. Account picker = `Popover`+`Command` list số hiệu badge + tên, filter bỏ dấu. Dưới: "Thêm dòng" (dashed) + "Thêm ghi chú" + "Xoá hết".
- **Thao tác:** nhập tiền chỉ số + format tabular; Enter dòng cuối → addRow; focus TK → picker (`GET /accounts?is_group=0&status=active`). Party tự gắn theo tiền tố TK (131→Customer, 331→Supplier, 141/334→Employee). Mọi thao tác mark dirty. **Đây là `<JournalGrid>` dùng chung** với NVK (F.2) & Số dư đầu kỳ (H.1).

### D.8 Form — Footer (đính kèm + tổng + Cất)
- **Nguồn Vue:** `cash-form/VoucherFooter.vue`.
- **Bố cục:** sticky bottom. Trái: dropzone kéo-thả tệp (≤25MB) + chip file (đã lưu / chờ upload) — 6 trạng thái. Giữa/phải: "Tổng tiền" 24px + "Bằng chữ: …" (`amount_in_words`). Phải: nút Huỷ + split-button "Cất Ctrl+S ▾" (Cất và Thêm / Cất và In / Cất và Đóng).
- **Thao tác:** upload → R2 (`POST /vouchers/:id/attachments`, base64/multipart theo base). Save variant reset/print/close. "Bằng chữ" — sinh **server lúc POST** (BRD: `amount_in_words` sinh khi post), form dùng fallback client debounce. Nút disable khi saving/locked.

### D.9 Form — Modal phụ (rời trang + thêm nhanh Party)
- **Nguồn Vue:** `cash-form/LeaveModal.vue`, `QuickAddPartyModal.vue`.
- **Component:** `AlertDialog` cảnh báo rời trang (Tiếp tục/Bỏ/Cất) + `Dialog` thêm nhanh Party (1 input Tên, Enter lưu → `POST /parties` → unshift + auto điền).

### D.10 Modal Trả/Thu theo hoá đơn · Quyết toán tạm ứng **[design-ref, phase sau]**
- **Nguồn Vue:** `cash-form/PayByInvoiceModal.vue`, `AdvanceSettleModal.vue`.
- **Ghi chú scope:** phụ thuộc hoá đơn bán/mua (BRD Mục 8 — ngoài core). Dựng **khung `Dialog`** đúng bố cục MISA (segmented NCC/KH + bảng hoá đơn còn nợ tick + phân bổ / bảng dòng chi phí + số dư 141) nhưng **disable trung thực** ("Chưa khả dụng — cần module Bán/Mua hàng") ở MVP.

---

## Nhóm E — Ngân hàng + Đối chiếu

> Ở core, "Tiền gửi" = chứng từ có TK 112 (JV/RV/PV) — đã gộp vào Nhóm D. Nhóm E giữ **UX riêng của MISA cho tài khoản ngân hàng + đối chiếu** như một *view chuyên biệt*; phần lõi (thẻ số dư 112, bảng chứng từ 112) là core, **đối chiếu online** là [design-ref].

### E.1 Thẻ số dư tài khoản ngân hàng
- **Nguồn Vue:** `bank/BankAccountCards.vue`.
- **Bố cục:** grid 3 `Card`: tên NH + số TK · số dư 20px primary · "đến HH:MM ↻ · sổ TK 112". 6 trạng thái (skeleton/error/empty "Chưa có TK ngân hàng" CTA mở danh mục).
- **Luồng:** `GET /accounts/bank-balances` (suy từ GL các TK con 112). ↻ → refetch.

### E.2 Bảng chứng từ tiền gửi
- **Nguồn Vue:** `bank/BankTable.vue`.
- **Bố cục:** `Table` sticky, cột `[Số CT (badge lock) | Ngày | TK ngân hàng | Đối tượng | Diễn giải | Thu (xanh) | Chi | Trạng thái pill]`. Footer Tổng thu/chi. Component thuần trình bày.
- **Luồng:** thực chất là D.2 lọc `account like '112%'` — **tái dùng bảng chứng từ**, không viết mới. Row click → `Sheet` chi tiết (D.3).

### E.3 Đối chiếu ngân hàng (offline mẫu I–VI) **[design-ref, phase sau]**
- **Nguồn Vue:** `bank/BankReconcile.vue`.
- **Bố cục:** thanh lọc (TK ngân hàng + từ/đến ngày + nút Đối chiếu). Kết quả: (1) bảng chỉ tiêu I–VI (I số dư sổ TK112 · II/III khoản thu/chi sổ chưa có sao kê · IV=I+II−III · V input số dư sao kê · VI=IV−V chênh lệch) + badge Đã khớp/Còn chênh lệch. (2) bảng chi tiết chứng từ kỳ (checkbox "đang chuyển"). Banner đối chiếu online (disable trung thực).
- **Luồng:** thuần tính toán client từ `GET /gl?account=112x&from=&to=`; **không ghi DB**. Đưa vào phase sau (không có trong BRD Mục 6) — dựng khung, đánh dấu công cụ tra cứu.

---

## Nhóm F — GL / Sổ cái (Tổng hợp)

### F.1 Workspace Tổng hợp / Sổ cái
- **Nguồn Vue:** `GeneralLedgerPage.vue` + `ModuleWorkspace.vue`.
- **Bố cục:** `Tabs`: **Quy trình · Chứng từ nghiệp vụ khác (NVK) · Kết chuyển lãi lỗ · Khoá sổ · Báo cáo**. Menu "Khác" → link Sổ cái/Bảng cân đối/BCTC (đều là entry của Report Center — Nhóm I). Mỗi tab remount theo company (key).
- **Thao tác:** deep-link `?tab=`; CTA báo cáo → `/accounting/reports?sel=<code>`.

### F.2 Chứng từ nghiệp vụ khác (NVK — Journal Entry tự do)
- **Nguồn Vue:** `gl/NvkTab.vue`.
- **Bố cục:** toolbar "Lập chứng từ NVK" (primary) + Tải lại. `Table` list JE: `[Số CT (link primary) | Ngày | Diễn giải | Số tiền (phải) | Trạng thái pill]`, footer đếm. **Modal lập** (`Dialog` 1320px): 2 hàng field (Ngày HT | Diễn giải) + (Hạn TT | Tham chiếu); **`<JournalGrid>`** 8 cột (TK `Select` "số — tên", Nợ, Có, Đối tượng 131/331, [Khoản mục CP], [Đối tượng THCP], [Mã thống kê], xoá) — *các cột dimension ẩn ở MVP (BRD Mục 11 NULLABLE)*; nút "+ Thêm dòng"; hàng tổng Nợ/Có/Chênh lệch (đỏ khi lệch). Footer: Đóng + "Cất và ghi sổ" (disable tới khi cân).
- **Thao tác/luồng:** `GET /vouchers?type=JV`; save = `POST /vouchers` (voucher_type JV) → `POST /vouchers/:id/post` (hoặc gửi duyệt nếu tới ngưỡng). Validate ≥2 dòng, cân Nợ=Có integer, party bắt buộc TK 131/331.

### F.3 Sổ cái / Nhật ký chung / Bảng cân đối TK
- **Ghi chú kiến trúc (MISA):** các báo cáo sổ sách **KHÔNG phải màn riêng** — đều là entry catalog chạy qua **Report Viewer generic** (Nhóm I). Ở core ta có endpoint riêng cho GL + Trial Balance (BRD Mục 6) nhưng vẫn render qua **cùng khung bảng data-driven**:
  - **Sổ cái (GL)** — Route `/accounting/gl?account=&from=&to=`. Filter chip TK + khoảng ngày; bảng phát sinh sticky, phân trang server "X-Y/Z"; Export. `GET /gl`.
  - **Trial Balance** — Route `/accounting/trial-balance?from=&to=`. Bảng `TK | tên | PS Nợ | PS Có | số dư` + dòng tổng kiểm Nợ=Có; Export. `GET /trial-balance`.

---

## Nhóm G — Kết chuyển + Khoá sổ

### G.1 Kết chuyển lãi lỗ
- **Nguồn Vue:** `gl/AllocationTab.vue`.
- **Route:** `/accounting/period-allocation`. **Bố cục:** toolbar dropdown "Kỳ kết chuyển" (Tháng trước/Quý trước[mặc định]/6 tháng/Cả năm) + nút "Lấy số liệu". Empty-state dashed khi chưa lấy. Khi loaded: `Card` + `Table` 7 cột `[# | Diễn giải bút toán | TK Nợ | TK Có | Số tiền (INPUT sửa, phải) | Số dư trước | Số dư sau]`. Footer (nền muted): Tổng doanh thu / Tổng chi phí / **Lãi (xanh) hoặc Lỗ (đỏ)** + nút "Cất — sinh chứng từ".
- **Thao tác/luồng:** đổi kỳ → reset. "Lấy số liệu" → `GET /period-allocation/preview?from=&to=` (server tổng hợp 5/7 Có−Nợ, 6/8 Nợ−Có, loại dòng chạm 911; đích 911/4212 theo tiền tố). Sửa số tiền dòng. "Cất" → `POST /period-allocation` (sinh voucher `PA` + post). **Chặn kỳ đã kết chuyển** (409 `PERIOD_ALREADY_ALLOCATED`). Actor chief_accountant.

### G.2 Kỳ kế toán + Khoá sổ
- **Nguồn Vue:** `gl/ClosingTab.vue` (+ `VatClosingModal.vue` — VAT [ngoài core, bỏ]).
- **Route:** `/accounting/periods` + `/accounting/books-closing`. **Bố cục** lưới 2 cột (1fr / 320px):
  - **Trái (a) Card khoá sổ rolling-date:** timeline trực quan (chấm "Đang khoá đến {date}" — pill "{n} chứng từ sẽ khoá" — chấm "Ngày khoá mới" + `DatePicker`); banner cảnh báo quyền Kế toán trưởng; hàng nút: "Khoá sổ đến {ngày}" (đỏ-khoá icon ổ khoá) + "Bỏ khoá…" (**bắt buộc lý do**) — dùng **xác nhận 2 bước inline** (dải confirm bung cạnh nút, không dialog riêng).
  - **Trái (b) Card lịch sử:** `Table` `books_closing_log` `[Thời điểm | Người | Hành động badge | Khoá đến | Lý do]`.
  - **Trái — Bảng kỳ (`accounting_periods`):** tháng/quý theo niên độ, status open/closed + nút **Đóng/Mở kỳ** (mở kỳ bắt buộc lý do).
  - **Phải (c) Card khoá tự động:** `Switch` + field Chu kỳ (disabled "Hàng ngày") + Trễ N ngày (`Input`) + dòng trạng thái.
  - **Phải (d) Card breakdown:** "{n} chứng từ trong kỳ sẽ khoá" thanh bar theo nhóm + "Kỳ khoá: from — to".
- **Thao tác/luồng:** `GET/POST /books-closing` (set `closing_date`, chỉ dời tiến — 422 `CLOSING_DATE_BACKWARD`); `POST /books-closing/unlock` (reason bắt buộc → log `unlock`); toggle auto-close (`auto_close_enabled`/`offset_days`). `POST /periods/:id/close|open`. `GET /books-closing/log`. Đếm chứng từ bị khoá qua `GET /vouchers/count?to_date=`. Actor chief_accountant. **Bỏ VAT closing** (ngoài core BRD Mục 8).

---

## Nhóm H — Số dư đầu kỳ

### H.1 Số dư ban đầu
- **Nguồn Vue:** `OpeningBalancePage.vue` + `opening/{OpeningItemCard,OpeningManualModal,OpeningExcelModal}.vue`.
- **Route:** `/accounting/opening`. **Bố cục:** header + 2 badge card: "Tiến độ khai trình" (x/n nhóm + `Progress`) và **"Cân đối realtime"** (Nợ … = / ≠ Có … ✓/✗, viền xanh/đỏ). Lưới 2 cột `Card` nhóm TK (**core:** Tiền mặt, Ngân hàng, Phải thu KH 131, Phải trả NCC 331, TK khác — *bỏ Kho/TSCĐ ngoài core*): icon + tên + badge Hoàn tất/Chưa nhập + phụ đề (số đối tượng · số dư ròng) + 2 nút [Nhập tay | Excel]. 6 trạng thái.
  - **Modal Nhập tay** (`Dialog` 960): field Ngày mở sổ + Diễn giải; **`<JournalGrid>`** cột `[TK | Nợ | Có | Đối tượng (131/331 → Party) | xoá]`; tổng Nợ/Có/lệch; footer Đóng | "Cất (nháp)" | "Cất & Ghi sổ" (bật khi cân). Prefill theo nhóm card.
  - **Modal Excel** (`Dialog` 860): **wizard 4 bước** (`Tệp → Ghép cột → Kiểm tra → Ghi sổ`) với stepper, tải file mẫu, map cột→trường, bảng lỗi, thống kê Nợ/Có, ghi sổ + Hoàn tác.
- **Thao tác/luồng:** `GET /opening/status` (total_debit/credit, balanced, groups[]); Nhập tay → `POST /vouchers` (voucher đầu kỳ, cờ opening) draft/post; Excel → validate → import → undo. Mỗi modal saved → reload. **Bút toán mở sổ = voucher đặc biệt** (không phá bất biến; cân Nợ=Có bắt buộc để post).

---

## Nhóm I — Báo cáo (Report Center + Viewer generic)

> **Điểm mấu chốt tái dựng (từ MISA):** Sổ cái / Nhật ký chung / Bảng cân đối TK / BCTC B01/B02 **KHÔNG code từng màn riêng** — tất cả là **entry trong catalog** chạy qua **1 Report Viewer generic**, bảng dựng động từ `columns/rows` server trả về. Ở core, thay `frappe query_report.run` bằng REST `GET /reports/:code` trả `{columns, rows, summary}`.

### I.1 Trung tâm báo cáo (master-detail)
- **Nguồn Vue:** `ReportCenterPage.vue` + `reports/{ReportListPanel,ReportViewer}.vue` + `reportCatalog.js`.
- **Route:** `/accounting/reports?sel=<code>`. **Bố cục:** thanh trên: tab (Tất cả · Đã lưu · Lịch gửi [design-ref] · Trợ lý AI [design-ref]) + ô tìm kiếm phải. Tab "Tất cả" = **2 cột**: `ReportListPanel` trái (I.2) + `ReportViewer` phải (I.3, remount theo code).
- **Thao tác:** chọn báo cáo · toggle ⭐ (localStorage) · tìm bỏ dấu · deep-link `?sel=`. Mặc định core: Sổ cái, Trial Balance, B01 (CĐKT), B02 (KQKD).

### I.2 Danh mục báo cáo (cột trái)
- **Nguồn Vue:** `reports/ReportListPanel.vue`, `reportCatalog.js`.
- **Bố cục:** panel 348px scroll, nhóm heading uppercase (nhóm "Yêu thích" đầu). Item = `Button`: badge **mã** (S03b, B01…) + tên (truncate) + ⭐ toggle; item chưa có backend = badge "sắp có" disable. Active nền primary-soft.
- **Catalog core (rút gọn):** Sổ kế toán (Sổ cái, Nhật ký chung, Sổ chi tiết TK) · BCTC (B01 CĐKT, B02 KQKD) · Bảng cân đối phát sinh (Trial Balance). Cấu trúc item giữ từ MISA: `{code, name, endpoint, needsAccount?, asOfOnly?, needsParty?, presetFilters?}` — 1 viewer tham số hoá phủ nhiều mẫu.

### I.3 Report Viewer (khung generic — nơi sổ cái/BCTC thực sự render)
- **Nguồn Vue:** `reports/ReportViewer.vue`.
- **Bố cục:** header badge mã + tên + nút [Lưu bộ lọc · Xuất Excel · In]. **Filter bar chip pill** (`<FilterChip>`): Công ty (context) · Kỳ (from→to) hoặc "Đến ngày" nếu `asOfOnly` · Tài khoản (nếu `needsAccount`) · Đối tượng (nếu `needsParty`) · "Số liệu tính đến {asOf} ↻". **Bảng kết quả** (`#print-area`, sticky header): **cột dựng động từ `columns`** — text trái, số (Currency/Float/Int/Percent) phải + tabular-nums + âm bọc ngoặc đỏ; **cột 0 thụt lề `indent*16px`** (drill-down cây). 6 trạng thái. Footer: `summary` (label:value) nếu có.
- **Thao tác/luồng:** build filters → `GET /reports/:code?company=&from=&to=&account=…` → `{columns, rows, summary}` → dựng bảng. Lưu bộ lọc (localStorage). **Xuất Excel** client (HTML table → Blob `.xls`). **In** `window.print` (@media print chỉ `#print-area`). PDF disabled (chưa có print format). **BCTC B01/B02** render qua chính viewer này từ FSTemplate (BRD Mục 5.5) — B02 loại chứng từ chạm 911.

### I.4 Tab Đã lưu / Lịch gửi / Trợ lý AI
- **Đã lưu:** list `Card` bộ lọc đã lưu (localStorage) — mở lại 1 click. Core.
- **Lịch gửi định kỳ [design-ref]:** cần email scheduler — MVP disable trung thực ("Chưa cấu hình email").
- **Trợ lý AI [design-ref]:** nhận định rule-based từ GL — MVP để khung + disable input hỏi đáp.

---

## Phụ lục — Phân tích tài chính **[design-ref, phase sau]**
- **Nguồn Vue:** `AnalysisPage.vue`. Bộ chỉ số CSTC dạng `Card` hero (badge ngưỡng An toàn/Chú ý/Rủi ro) + bảng theo nhóm. **Ngoài core BRD** (BCTC cố định B01/B02) — dựng sau khi có đủ dữ liệu; render qua Report Viewer với catalog entry "CSTC".

---

## Bản đồ màn core ↔ BRD 42 (đối chiếu nhanh)

| Nhóm blueprint | Màn core | Route (BRD 12.1) | Nguồn Vue MISA |
|---|---|---|---|
| A Shell/Nav | Shell, Sidebar, Topbar, Ctrl+K, Toast | (khung) | App.vue, AppSidebar, AppTopbar, CommandPalette |
| B Dashboard | Tổng quan | `/` | DashboardPage.vue |
| C Masters | COA (cây), Party, Hub danh mục | `/accounting/accounts`, `/accounting/masters` | MasterHub, MasterGenericList |
| D Chứng từ | List thu/chi, Form phiếu (header+grid+footer), Peek | `/accounting/vouchers` | CashListTab, CashVoucherFormPage, CashPeekPanel |
| E Ngân hàng | Thẻ số dư 112, bảng CT 112, đối chiếu[ref] | `/accounting/vouchers?account=112`, `/gl` | BankAccountCards, BankTable, BankReconcile |
| F GL/Sổ cái | Workspace, NVK, Sổ cái, Trial Balance | `/accounting/gl`, `/accounting/trial-balance` | GeneralLedgerPage, NvkTab, ReportViewer |
| G Kết chuyển+Khoá sổ | Kết chuyển lãi lỗ, Kỳ+Khoá sổ | `/accounting/period-allocation`, `/accounting/periods`, `/accounting/books-closing` | AllocationTab, ClosingTab |
| H Số dư đầu kỳ | Số dư ban đầu | `/accounting/opening` | OpeningBalancePage |
| I Báo cáo | Report Center + Viewer, BCTC B01/B02 | `/accounting/reports`, `/accounting/financial-statements` | ReportCenterPage, ReportListPanel, ReportViewer |

> **Nhắc lại:** đây là **giữ UX MISA, code lại bằng React/shadcn** trên REST/D1 sạch. Mọi màn tuân **6 trạng thái** + desktop/mobile + design tokens ở Mục 0. Màn `[design-ref]` = giữ bố cục MISA làm chuẩn nhưng **ngoài core MVP** — dựng khung disable trung thực, bật ở phase sau.
