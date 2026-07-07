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
import PlaceholderPage from "@/screens/PlaceholderPage";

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
        <Route path="/danh-muc/tai-khoan" element={<AccountsPage />} />
        <Route path="/chung-tu" element={<VouchersPage />} />
        <Route path="/chung-tu/moi" element={<VoucherFormPage />} />
        <Route path="/chung-tu/:id" element={<VoucherFormPage />} />
        <Route path="/so-cai" element={<PlaceholderPage title="Sổ cái" />} />
        <Route path="/bao-cao" element={<PlaceholderPage title="Báo cáo" />} />
        <Route path="/" element={<Navigate to="/tong-quan" replace />} />
        <Route path="*" element={<Navigate to="/tong-quan" replace />} />
      </Route>
    </Routes>
  );
}
