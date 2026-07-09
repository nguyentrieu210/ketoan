# Cách map MISA → KeToan (quy ước code để viết gap analysis đúng)

File này để Pha 2 (đối chiếu) và Pha 3 (BRD) bám đúng kiến trúc KeToan thật, không
nói chung chung. Đọc kèm các doc gốc: `docs/design/42_BRD_ACCOUNTING_CORE.md`,
`43_ACCOUNTING_CORE_DATA_MODEL.md`, `44_SCREEN_BLUEPRINT_FROM_MISA.md`,
`45_TECHNICAL_DESIGN_ACCOUNTING_CORE.md`, `47_misa_forms_1to1_backlog.md`.

## 1. Bố cục dự án
```
src/frontend/   React SPA (shadcn/ui + TanStack Table + RHF/Zod + Recharts)
  screens/      *Page.tsx (mỗi phân hệ 1 trang: InvoicesPage, KhoPage, VouchersPage...)
  components/forms/   *FormDialog.tsx (Sheet phải / Dialog form)
  components/kit/     SimpleLookupPage & LinkField (cơ chế danh mục + link field)
src/worker/     Hono REST API trên Cloudflare Worker
  routes/       1 file / nhóm nghiệp vụ (invoices.ts, inventory.ts, vouchers.ts,
                parties.ts, accounts.ts, lookups.ts, payroll.ts, assets.ts...)
  lib/          posting.ts, invoice-posting.ts, ledger.ts, simpleLookup.ts (factory
                CRUD danh mục), db.ts, validate.ts, permissions.ts, money.ts...
migrations/customer/   D1 schema khách hàng (0001..00NN) — CHỖ THÊM BẢNG/CỘT
migrations/platform/   D1 schema control-plane (ít đụng)
docs/design/    Nơi ghi BRD (đánh số NN_ tăng dần; hiện cao nhất 47)
```

## 2. Quy ước bảng D1 (customer DB)
Mọi bảng nghiệp vụ/danh mục theo khuôn:
- `id TEXT PRIMARY KEY` (sinh bằng `genId(prefix)`).
- `company_id TEXT NOT NULL REFERENCES companies(id)` — **mọi thứ scope theo company**.
- Danh mục "mã + tên": `code`, `name`, `status ('active'|'inactive')`, `note`,
  `deleted_at` (xóa mềm), `created_at`, `updated_at` (default `strftime('%Y-%m-%dT%H:%M:%fZ','now')`).
- `UNIQUE(company_id, code)` + `CREATE INDEX ... ON tbl(company_id)`.
- Tiền = **INTEGER** (đồng, không số thập phân) — cân Nợ=Có ép integer.
- Ngày lưu ISO string.
- Discriminator khi gộp nhiều loại vào 1 bảng: cột `*_type` + `CHECK(... IN (...))`
  (vd `parties.party_type`, `party_groups.group_type`, `asset_categories.category_type`).

## 3. Cơ chế LINK FIELD của KeToan (map trực tiếp mục "cơ chế link field" của BRD)
Đây là bản dịch của "danh mục + trường tham chiếu" MISA sang KeToan:

**Ở DB:** link field = cột FK `<x>_id TEXT REFERENCES <catalog_table>(id)` (thường
NULLABLE để migration non-destructive). Ví dụ:
`projects.project_type_id → project_types(id)`, `contracts.party_id → parties(id)`,
`warehouses.gl_account_id → accounts(id)`, `inventory_items.revenue_account_id → accounts(id)`.

**Ở API:** danh mục "mã+tên+trạng thái" đơn giản KHÔNG viết route riêng — dùng
**factory `createLookupRoutes()`** trong `src/worker/lib/simpleLookup.ts`
(GET list có `?q=` + `?status=` + phân trang, POST, PUT/:id, DELETE mềm/:id; thêm
cột scalar riêng qua `extra`, lọc phụ qua `extraFilters`). Danh mục phức tạp hơn
(parties, accounts, inventory_items) có route riêng (`parties.ts`, `accounts.ts`,
`inventory.ts`) nhưng cùng khuôn GET `?q=` để làm nguồn lookup.

**Ở FE:** 
- Danh mục đơn giản render bằng **`SimpleLookupPage`** (schema-driven, khai báo
  cột + field, `field kind "link"` để 1 danh mục trỏ danh mục khác).
- Link field trong form = **Combobox/`Command` searchable** gọi `GET /<catalog>?q=`;
  chọn xong `GET /<catalog>/:id` để **auto-fill** field liên quan.
- **Quick-create ("＋"/F9):** nút thêm nhanh mở `Dialog` nhỏ `POST /<catalog>` rồi
  chèn kết quả vào dropdown + auto chọn (mẫu ở `EmployeeFormDialog`,
  `QuickAddPartyModal`, `cash-form`).
- Link field **Tài khoản (COA):** picker `Popover`+`Command` list số hiệu + tên,
  nguồn `GET /accounts?is_group=0&status=active`; gợi ý TK theo tiền tố.
- Party tự gắn theo tiền tố TK trên dòng định khoản (131→Customer, 331→Supplier,
  141/334→Employee).

→ Trong BRD, **Bảng cơ chế link field** nên có đúng các cột:
`Field (MISA) | Danh mục MISA | Bảng D1 KeToan | Endpoint lookup | Quick-create? | Auto-fill field nào`.

## 4. Quy ước API (Hono)
- Route dùng `authMiddleware` + `resolveCompany` (đọc `X-Company-Id`) + `requirePermission(RESOURCE, action)`.
- Validate bằng **Zod** (`parseBody` / `parseQuery`). Trả qua `ok(c, data, status?)`.
- Lỗi ném `ApiError(code, httpStatus)` (vd `UNIQUE_CONFLICT` 409, `NOT_FOUND` 404,
  `CLOSING_DATE_BACKWARD` 422). Ghi bút toán qua `lib/posting.ts` / `invoice-posting.ts`.
- Resource quyền của module danh mục mới thường tái dùng `"Voucher"` (khỏi seed quyền riêng).

## 5. Bút toán / GL
- Sổ cái = `general_ledger_entries`; dòng chứng từ = `accounting_voucher_lines`
  (có sẵn cột dimension nullable: cost_center_id, project_id, contract_id... — MVP
  chưa wire hết). Chứng từ = `accounting_vouchers` (`voucher_type` JV/RV/PV/PA/REV...).
- Cân Nợ=Có bắt buộc để ghi sổ; số chứng từ cấp atomic lúc POST; chặn sửa khi
  `posting_date ≤ closing_date` (khóa sổ).
- Phần "đụng GL" (đổi TK hạch toán, engine giá vốn/giá thành, quy đổi ĐVT vào
  nhập/xuất kho) là **nhạy cảm** → trong gap analysis đánh dấu *"cần review đối kháng"*.

## 6. Pipeline triển khai (ghi vào mục "Kế hoạch" của BRD, KHÔNG tự chạy ở skill này)
Chuẩn KeToan (skill misa-recon chỉ *đề xuất*, việc chạy là của app-factory/dev):
```
migration (ADD COLUMN nullable + bảng con, NON-DESTRUCTIVE)
  → route (EXTRA_COLS / sub-resource) → FE → typecheck
  → migrate local (test đường ALTER) → verify browser
  → commit → migrate remote → deploy → bump APP_VERSION
```
- **Non-destructive tuyệt đối:** chỉ `ADD COLUMN` nullable + tạo bảng con mới; không
  DROP/đổi cột đang dùng. Test đường ALTER ở local trước.
- Đề xuất tên file migration kế tiếp: xem số lớn nhất trong `migrations/customer/`
  rồi +1 (vd `00NN_<module>_enrich.sql`).

## 7. Đánh số & phong cách doc
- File BRD mới: `docs/design/<NN+1>_<module-slug>_misa_360.md` (NN = số lớn nhất
  hiện có trong `docs/design/`).
- Giữ phong cách doc 44/47: có block "Nguồn thiết kế", map MISA→React/shadcn, nhắc
  "6 trạng thái" mỗi màn, design tokens MISA (primary `#1B4DFF`, khóa sổ tím
  `#7A5AF8`...), đánh dấu `[design-ref, phase sau]` cho phần ngoài core MVP.
- Liên kết doc bằng `[[tên]]` hoặc đường dẫn tương đối tới doc khác khi liên quan.
