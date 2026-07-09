import { useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { toast } from "sonner";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAuthStore } from "@/stores/auth";
import { AppShell } from "@/components/kit/AppShell";
import LoginPage from "@/screens/LoginPage";
import DashboardPage from "@/screens/DashboardPage";
import AccountsPage from "@/screens/AccountsPage";
import VouchersPage from "@/screens/VouchersPage";
import VoucherFormPage from "@/screens/VoucherFormPage";
import SoCaiPage from "@/screens/SoCaiPage";
import BaoCaoPage from "@/screens/BaoCaoPage";
import PeriodsPage from "@/screens/PeriodsPage";
import AllocationPage from "@/screens/AllocationPage";
import DanhMucHubPage from "@/screens/DanhMucHubPage";
import PartiesPage from "@/screens/PartiesPage";
import CompaniesPage from "@/screens/CompaniesPage";
import OpeningBalancePage from "@/screens/OpeningBalancePage";
import BankPage from "@/screens/BankPage";
import AdminApprovalRulesPage from "@/screens/AdminApprovalRulesPage";
import InvoicesPage from "@/screens/InvoicesPage";
import InvoiceFormPage from "@/screens/InvoiceFormPage";
import ThuePage from "@/screens/ThuePage";
import CongNoPage from "@/screens/CongNoPage";
import SoSachPage from "@/screens/SoSachPage";
import PrepaidPage from "@/screens/PrepaidPage";
import AssetsPage from "@/screens/AssetsPage";
import KhoPage from "@/screens/KhoPage";
import TamUngPage from "@/screens/TamUngPage";
import PayrollPage from "@/screens/PayrollPage";
import ChamCongPage from "@/screens/ChamCongPage";
import GiaThanhPage from "@/screens/GiaThanhPage";
import QuanLyHoaDonPage from "@/screens/QuanLyHoaDonPage";
import NganSachPage from "@/screens/NganSachPage";
import PhanTichPage from "@/screens/PhanTichPage";
import ChiPhiTheoKhoanMucPage from "@/screens/ChiPhiTheoKhoanMucPage";
import ProjectsPage from "@/screens/ProjectsPage";
import ContractsPage from "@/screens/ContractsPage";
import BankAccountsPage from "@/screens/BankAccountsPage";
import {
  CustomerGroupsPage, SupplierGroupsPage, ItemGroupsPage, WarehousesPage, CostCentersPage,
  ProjectTypesPage, BanksPage, DepartmentsPage, FixedAssetCategoriesPage, ToolCategoriesPage,
  PaymentTermsPage, StatisticsCodesPage, CashflowCategoriesPage,
  UnitsPage, ExpenseItemsPage, CurrenciesPage,
  DefaultAccountsPage, TransferRulesPage, TimesheetSymbolsPage,
} from "@/screens/danhMucLookupScreens";

export default function App() {
  const { user, ready } = useCurrentUser();
  const sessionExpired = useAuthStore((s) => s.sessionExpired);

  useEffect(() => {
    if (sessionExpired) toast.error("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.");
  }, [sessionExpired]);

  if (!ready) {
    return <div className="grid min-h-dvh place-items-center text-sm text-muted-foreground">Đang tải…</div>;
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/tong-quan" replace /> : <LoginPage />} />
      <Route element={user ? <AppShell /> : <Navigate to="/login" replace />}>
        <Route path="/tong-quan" element={<DashboardPage />} />
        <Route path="/danh-muc" element={<DanhMucHubPage />} />
        <Route path="/danh-muc/tai-khoan" element={<AccountsPage />} />
        <Route path="/danh-muc/doi-tuong" element={<PartiesPage />} />
        <Route path="/danh-muc/nhom-khach-hang" element={<CustomerGroupsPage />} />
        <Route path="/danh-muc/nhom-nha-cung-cap" element={<SupplierGroupsPage />} />
        <Route path="/danh-muc/nhom-vat-tu" element={<ItemGroupsPage />} />
        <Route path="/danh-muc/kho" element={<WarehousesPage />} />
        <Route path="/danh-muc/doi-tuong-chi-phi" element={<CostCentersPage />} />
        <Route path="/danh-muc/loai-cong-trinh" element={<ProjectTypesPage />} />
        <Route path="/danh-muc/cong-trinh" element={<ProjectsPage />} />
        <Route path="/danh-muc/ngan-hang" element={<BanksPage />} />
        <Route path="/danh-muc/phong-ban" element={<DepartmentsPage />} />
        <Route path="/danh-muc/loai-tai-san-co-dinh" element={<FixedAssetCategoriesPage />} />
        <Route path="/danh-muc/loai-cong-cu-dung-cu" element={<ToolCategoriesPage />} />
        <Route path="/danh-muc/dieu-khoan-thanh-toan" element={<PaymentTermsPage />} />
        <Route path="/danh-muc/ma-thong-ke" element={<StatisticsCodesPage />} />
        <Route path="/danh-muc/muc-thu-chi" element={<CashflowCategoriesPage />} />
        <Route path="/danh-muc/hop-dong" element={<ContractsPage />} />
        <Route path="/danh-muc/don-vi-tinh" element={<UnitsPage />} />
        <Route path="/danh-muc/khoan-muc-chi-phi" element={<ExpenseItemsPage />} />
        <Route path="/danh-muc/loai-tien" element={<CurrenciesPage />} />
        <Route path="/danh-muc/tai-khoan-ngan-hang" element={<BankAccountsPage />} />
        <Route path="/danh-muc/tai-khoan-ngam-dinh" element={<DefaultAccountsPage />} />
        <Route path="/danh-muc/tai-khoan-ket-chuyen" element={<TransferRulesPage />} />
        <Route path="/chung-tu" element={<VouchersPage />} />
        <Route path="/chung-tu/moi" element={<VoucherFormPage />} />
        <Route path="/chung-tu/:id" element={<VoucherFormPage />} />
        <Route path="/ban-hang" element={<InvoicesPage direction="sales" />} />
        <Route path="/mua-hang" element={<InvoicesPage direction="purchase" />} />
        <Route path="/hoa-don" element={<QuanLyHoaDonPage />} />
        <Route path="/hoa-don/moi" element={<InvoiceFormPage />} />
        <Route path="/hoa-don/:id" element={<InvoiceFormPage />} />
        <Route path="/thue" element={<ThuePage />} />
        <Route path="/cong-no" element={<CongNoPage />} />
        <Route path="/so-sach" element={<SoSachPage />} />
        <Route path="/cong-cu-dung-cu" element={<PrepaidPage />} />
        <Route path="/tai-san-co-dinh" element={<AssetsPage />} />
        <Route path="/kho" element={<KhoPage />} />
        <Route path="/tam-ung" element={<TamUngPage />} />
        <Route path="/tien-luong" element={<PayrollPage />} />
        <Route path="/cham-cong" element={<ChamCongPage />} />
        <Route path="/danh-muc/ky-hieu-cham-cong" element={<TimesheetSymbolsPage />} />
        <Route path="/gia-thanh" element={<GiaThanhPage />} />
        <Route path="/ngan-sach" element={<NganSachPage />} />
        <Route path="/phan-tich-tai-chinh" element={<PhanTichPage />} />
        <Route path="/chi-phi-theo-khoan-muc" element={<ChiPhiTheoKhoanMucPage />} />
        <Route path="/ket-chuyen" element={<AllocationPage />} />
        <Route path="/ky-ke-toan" element={<PeriodsPage />} />
        <Route path="/so-du-ban-dau" element={<OpeningBalancePage />} />
        <Route path="/ngan-hang" element={<BankPage />} />
        <Route path="/so-cai" element={<SoCaiPage />} />
        <Route path="/bao-cao" element={<BaoCaoPage />} />
        <Route path="/cong-ty" element={<CompaniesPage />} />
        <Route path="/quan-tri" element={<AdminApprovalRulesPage />} />
        <Route path="/" element={<Navigate to="/tong-quan" replace />} />
        <Route path="*" element={<Navigate to="/tong-quan" replace />} />
      </Route>
    </Routes>
  );
}
