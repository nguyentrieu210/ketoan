import { SimpleLookupPage } from "@/components/kit/SimpleLookupPage";

/* ============================================================================
 * 13 màn Danh mục đơn giản — mỗi component chỉ truyền config cho SimpleLookupPage
 * (khớp 13 bảng lib/simpleLookup.ts). Tách file riêng để App.tsx gọn, dễ tìm theo tên.
 * ========================================================================== */

export const CustomerGroupsPage = () => (
  <SimpleLookupPage title="Nhóm khách hàng" crumb="Nhóm khách hàng" apiPath="/party-groups" queryKey="party-groups-customer" fixedValues={{ group_type: "customer" }} />
);

export const SupplierGroupsPage = () => (
  <SimpleLookupPage title="Nhóm nhà cung cấp" crumb="Nhóm nhà cung cấp" apiPath="/party-groups" queryKey="party-groups-supplier" fixedValues={{ group_type: "supplier" }} />
);

export const ItemGroupsPage = () => (
  <SimpleLookupPage title="Nhóm vật tư hàng hóa" crumb="Nhóm vật tư hàng hóa" apiPath="/item-groups" queryKey="item-groups" />
);

export const WarehousesPage = () => (
  <SimpleLookupPage
    title="Kho" crumb="Kho" apiPath="/warehouses" queryKey="warehouses"
    fields={[{ key: "address", label: "Địa chỉ", kind: "text" }]}
    emptyHint="Danh mục kho — hiện Kho vẫn hạch toán chung 1 kho (MVP), gắn kho cụ thể sẽ bổ sung sau."
  />
);

export const CostCentersPage = () => (
  <SimpleLookupPage
    title="Đối tượng tập hợp chi phí" crumb="Đối tượng tập hợp chi phí" apiPath="/cost-centers" queryKey="cost-centers"
    emptyHint="Dùng để gắn vào dòng chứng từ (cost_center) khi cần theo dõi chi phí theo bộ phận/dự án."
  />
);

export const ProjectTypesPage = () => (
  <SimpleLookupPage title="Loại công trình" crumb="Loại công trình" apiPath="/project-types" queryKey="project-types" />
);

export const BanksPage = () => (
  <SimpleLookupPage title="Ngân hàng" crumb="Ngân hàng" apiPath="/banks" queryKey="banks" />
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
    fields={[{ key: "net_days", label: "Số ngày công nợ", kind: "number" }]}
  />
);

export const StatisticsCodesPage = () => (
  <SimpleLookupPage title="Mã thống kê" crumb="Mã thống kê" apiPath="/statistics-codes" queryKey="statistics-codes" />
);

export const CashflowCategoriesPage = () => (
  <SimpleLookupPage
    title="Mục thu / chi" crumb="Mục thu / chi" apiPath="/cashflow-categories" queryKey="cashflow-categories"
    fields={[{ key: "direction", label: "Chiều", kind: "select", required: true, options: [{ value: "in", label: "Thu" }, { value: "out", label: "Chi" }] }]}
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
    emptyHint="Phân loại chi phí phục vụ báo cáo quản trị (văn phòng phẩm, tiếp khách, xăng xe…) — khác tài khoản kế toán."
  />
);

export const CurrenciesPage = () => (
  <SimpleLookupPage
    title="Loại tiền" crumb="Loại tiền" apiPath="/currencies" queryKey="currencies" codeLabel="Mã tiền tệ"
    fields={[
      { key: "symbol", label: "Ký hiệu", kind: "text" },
      { key: "exchange_rate", label: "Tỷ giá (VND / 1 đơn vị)", kind: "number" },
    ]}
    emptyHint="Khai báo đơn vị tiền tệ và tỷ giá quy đổi về VND. VND để tỷ giá = 1."
  />
);
