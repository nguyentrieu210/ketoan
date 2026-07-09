import { SimpleLookupPage } from "@/components/kit/SimpleLookupPage";

/* ============================================================================
 * 13 màn Danh mục đơn giản — mỗi component chỉ truyền config cho SimpleLookupPage
 * (khớp 13 bảng lib/simpleLookup.ts). Tách file riêng để App.tsx gọn, dễ tìm theo tên.
 * ========================================================================== */

// Field "cha" cây phân cấp — dùng chung cho các nhóm danh mục (MISA đều là cây).
const parentField = { key: "parent_id", label: "Thuộc nhóm cha", kind: "parent" as const };

export const CustomerGroupsPage = () => (
  <SimpleLookupPage title="Nhóm khách hàng" crumb="Nhóm khách hàng" apiPath="/party-groups" queryKey="party-groups-customer" fixedValues={{ group_type: "customer" }} fields={[parentField]} />
);

export const SupplierGroupsPage = () => (
  <SimpleLookupPage title="Nhóm nhà cung cấp" crumb="Nhóm nhà cung cấp" apiPath="/party-groups" queryKey="party-groups-supplier" fixedValues={{ group_type: "supplier" }} fields={[parentField]} />
);

export const ItemGroupsPage = () => (
  <SimpleLookupPage title="Nhóm vật tư hàng hóa" crumb="Nhóm vật tư hàng hóa" apiPath="/item-groups" queryKey="item-groups" fields={[parentField]} />
);

export const WarehousesPage = () => (
  <SimpleLookupPage
    title="Kho" crumb="Kho" apiPath="/warehouses" queryKey="warehouses"
    fields={[
      parentField,
      { key: "gl_account_id", label: "Tài khoản kho", kind: "link", link: {
        api: "/accounts", params: { q: "15", limit: 500 },
        optionLabel: (o) => `${o.account_number ?? ""} - ${o.account_name ?? ""}`,
        filter: (o) => Number(o.is_group) === 0 && !o.deleted_at && String(o.account_number ?? "").startsWith("15"),
      } },
      { key: "address", label: "Địa chỉ", kind: "text" },
    ]}
    emptyHint="Danh mục kho — gắn Tài khoản kho ngầm định (152/155/156) để lên chứng từ nhập/xuất."
  />
);

export const CostCentersPage = () => (
  <SimpleLookupPage
    title="Đối tượng tập hợp chi phí" crumb="Đối tượng tập hợp chi phí" apiPath="/cost-centers" queryKey="cost-centers"
    fields={[
      parentField,
      { key: "object_type", label: "Loại đối tượng", kind: "select", options: [
        { value: "workshop", label: "Phân xưởng" }, { value: "product", label: "Sản phẩm" },
        { value: "stage", label: "Công đoạn" }, { value: "process", label: "Quy trình" },
      ] },
    ]}
    emptyHint="Dùng để gắn vào dòng chứng từ (cost_center) khi cần theo dõi chi phí theo bộ phận/dự án."
  />
);

export const ProjectTypesPage = () => (
  <SimpleLookupPage title="Loại công trình" crumb="Loại công trình" apiPath="/project-types" queryKey="project-types" />
);

export const BanksPage = () => (
  <SimpleLookupPage
    title="Ngân hàng" crumb="Ngân hàng" apiPath="/banks" queryKey="banks"
    fields={[{ key: "short_name", label: "Tên viết tắt", kind: "text", placeholder: "VCB, TCB…" }]}
  />
);

export const DepartmentsPage = () => (
  <SimpleLookupPage title="Phòng ban" crumb="Phòng ban" apiPath="/departments" queryKey="departments" />
);

export const FixedAssetCategoriesPage = () => (
  <SimpleLookupPage title="Loại tài sản cố định" crumb="Loại tài sản cố định" apiPath="/asset-categories" queryKey="asset-categories-fixed" fixedValues={{ category_type: "fixed_asset" }} />
);

export const ToolCategoriesPage = () => (
  <SimpleLookupPage title="Loại công cụ dụng cụ" crumb="Loại công cụ dụng cụ" apiPath="/asset-categories" queryKey="asset-categories-tool" fixedValues={{ category_type: "tool" }} />
);

export const PaymentTermsPage = () => (
  <SimpleLookupPage
    title="Điều khoản thanh toán" crumb="Điều khoản thanh toán" apiPath="/payment-terms" queryKey="payment-terms"
    fields={[
      { key: "net_days", label: "Số ngày công nợ", kind: "number", suffix: "ngày" },
      { key: "discount_days", label: "Số ngày hưởng chiết khấu", kind: "number", suffix: "ngày" },
      { key: "discount_rate", label: "Tỷ lệ chiết khấu (×100 = %, vd 150 = 1.5%)", kind: "number" },
    ]}
    emptyHint="Số ngày công nợ để tự tính hạn thanh toán; chiết khấu thanh toán sớm (tùy chọn)."
  />
);

export const StatisticsCodesPage = () => (
  <SimpleLookupPage title="Mã thống kê" crumb="Mã thống kê" apiPath="/statistics-codes" queryKey="statistics-codes" />
);

export const CashflowCategoriesPage = () => (
  <SimpleLookupPage
    title="Mục thu / chi" crumb="Mục thu / chi" apiPath="/cashflow-categories" queryKey="cashflow-categories"
    fields={[
      { key: "direction", label: "Chiều", kind: "select", required: true, options: [{ value: "in", label: "Thu" }, { value: "out", label: "Chi" }] },
      { key: "is_recurring", label: "Phát sinh định kỳ hàng tháng", kind: "checkbox" },
    ]}
  />
);

/* ---- Đợt 2 ---- */

export const UnitsPage = () => (
  <SimpleLookupPage
    title="Đơn vị tính" crumb="Đơn vị tính" apiPath="/units" queryKey="units" codeLabel="Mã ĐVT"
    emptyHint="Danh sách đơn vị tính (cái, kg, hộp, m2…). Hệ số quy đổi khai trên từng hàng hóa, không ở đây."
  />
);

export const ExpenseItemsPage = () => (
  <SimpleLookupPage
    title="Khoản mục chi phí" crumb="Khoản mục chi phí" apiPath="/expense-items" queryKey="expense-items" codeLabel="Mã khoản mục"
    fields={[
      parentField,
      { key: "cost_nature", label: "Tính chất", kind: "select", options: [{ value: "direct", label: "Trực tiếp" }, { value: "indirect", label: "Gián tiếp" }] },
      { key: "production_cost_type", label: "Loại CP sản xuất", kind: "select", options: [
        { value: "621", label: "621 - NVL trực tiếp" }, { value: "622", label: "622 - Nhân công TT" }, { value: "627", label: "627 - SX chung" },
      ] },
    ]}
    emptyHint="Phân loại chi phí phục vụ báo cáo quản trị (văn phòng phẩm, tiếp khách, xăng xe…) — khác tài khoản kế toán."
  />
);

/* ---- Cấu hình định khoản (doc 48 §4C.1) ---- */

const accountLink = (params: Record<string, unknown>, startPrefix?: string) => ({
  api: "/accounts", params: { limit: 1000, ...params },
  optionLabel: (o: Record<string, unknown>) => `${o.account_number ?? ""} - ${o.account_name ?? ""}`,
  filter: (o: Record<string, unknown>) =>
    Number(o.is_group) === 0 && !o.deleted_at && (!startPrefix || String(o.account_number ?? "").startsWith(startPrefix)),
});

const VOUCHER_TYPE_OPTIONS = [
  { value: "RV", label: "RV - Thu tiền mặt" }, { value: "PV", label: "PV - Chi tiền mặt" },
  { value: "BR", label: "BR - Thu tiền gửi" }, { value: "BP", label: "BP - Chi tiền gửi" },
  { value: "SA", label: "SA - Bán hàng" }, { value: "PU", label: "PU - Mua hàng" },
  { value: "IN", label: "IN - Nhập kho" }, { value: "OUT", label: "OUT - Xuất kho" },
  { value: "JV", label: "JV - Chứng từ nghiệp vụ khác" },
];

export const DefaultAccountsPage = () => (
  <SimpleLookupPage
    title="Tài khoản ngầm định" crumb="Tài khoản ngầm định" apiPath="/default-accounts" queryKey="default-accounts"
    fields={[
      { key: "voucher_type", label: "Loại chứng từ", kind: "select", options: VOUCHER_TYPE_OPTIONS },
      { key: "debit_account_id", label: "Tài khoản Nợ", kind: "link", link: accountLink({}) },
      { key: "credit_account_id", label: "Tài khoản Có", kind: "link", link: accountLink({}) },
    ]}
    emptyHint="Gợi ý TK Nợ/Có ngầm định theo loại chứng từ (để pre-fill khi lập). Bấm Thêm hoặc nạp bộ mặc định qua API /default-accounts/seed-defaults."
  />
);

export const TransferRulesPage = () => (
  <SimpleLookupPage
    title="Tài khoản kết chuyển" crumb="Tài khoản kết chuyển" apiPath="/transfer-rules" queryKey="transfer-rules"
    fields={[
      { key: "seq", label: "Thứ tự", kind: "number" },
      { key: "rule_type", label: "Loại kết chuyển", kind: "select", options: [
        { value: "income", label: "Doanh thu / thu nhập (→ 911)" },
        { value: "expense", label: "Chi phí (→ 911)" },
        { value: "result", label: "Lãi lỗ (911 → 4212)" },
      ] },
      { key: "source_prefixes", label: "Tiền tố TK nguồn", kind: "text", placeholder: "vd 5,7 hoặc 6,8 hoặc 911" },
      { key: "target_account_id", label: "Tài khoản đích", kind: "link", link: accountLink({}) },
    ]}
    emptyHint="Cấu hình kết chuyển cuối kỳ (5,7→911 · 6,8→911 · 911→4212). Bỏ trống = dùng mặc định. Nạp bộ chuẩn qua API /transfer-rules/seed-defaults."
  />
);

export const TimesheetSymbolsPage = () => (
  <SimpleLookupPage
    title="Ký hiệu chấm công" crumb="Ký hiệu chấm công" apiPath="/timesheet-symbols" queryKey="timesheet-symbols" codeLabel="Ký hiệu"
    fields={[
      { key: "pay_rate", label: "Tỷ lệ hưởng lương (%×100, vd 10000 = 100%)", kind: "number" },
      { key: "is_half_day", label: "Là nửa ngày", kind: "checkbox" },
      { key: "is_default", label: "Ký hiệu mặc định (đủ công)", kind: "checkbox" },
    ]}
    emptyHint="Ký hiệu chấm công (+, P, KL, Ô, H…) + tỷ lệ hưởng lương. Nạp bộ chuẩn qua API /timesheet-symbols/seed-defaults."
  />
);

export const CurrenciesPage = () => (
  <SimpleLookupPage
    title="Loại tiền" crumb="Loại tiền" apiPath="/currencies" queryKey="currencies" codeLabel="Mã tiền tệ"
    fields={[
      { key: "symbol", label: "Ký hiệu", kind: "text" },
      { key: "exchange_rate", label: "Tỷ giá (VND / 1 đơn vị)", kind: "number" },
      { key: "decimal_places", label: "Số chữ số thập phân", kind: "number" },
      { key: "read_as_vi", label: "Đọc là (VI)", kind: "text", placeholder: "đồng, đô la Mỹ…" },
    ]}
    emptyHint="Khai báo đơn vị tiền tệ và tỷ giá quy đổi về VND. VND để tỷ giá = 1."
  />
);
