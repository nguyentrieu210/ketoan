import { FileText, TrendingUp, Lock, ListTree } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useCompanyStore, currentCompany } from "@/stores/company";
import { PageHeader } from "@/components/kit/PageHeader";
import { StatCard } from "@/components/kit/StatCard";
import { Card } from "@/components/ui/card";

/** Tổng quan — placeholder KPI tĩnh (doc 44 §B.1). Số liệu thật nối ở phase sau. */
export default function DashboardPage() {
  const navigate = useNavigate();
  const company = useCompanyStore(currentCompany);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tổng quan"
        subtitle={company ? `${company.name} · ${company.accounting_regime} · ${company.base_currency}` : "Chọn công ty để bắt đầu"}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Chứng từ nháp" value="—" tone="primary" icon={<FileText />} hint="Đang xây" />
        <StatCard label="Tổng phát sinh kỳ" value="—" tone="success" icon={<TrendingUp />} hint="Đang xây" />
        <StatCard label="Lãi/lỗ tạm tính" value="—" tone="warning" icon={<TrendingUp />} hint="Đang xây" />
        <StatCard label="Ngày khoá sổ" value="—" tone="locked" icon={<Lock />} hint="Đang xây" />
      </div>

      <Card className="p-5">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-semibold">Bắt đầu với Danh mục tài khoản</div>
            <p className="mt-1 text-sm text-muted-foreground">
              Xem và tra cứu hệ thống tài khoản (COA) theo Thông tư 99 của công ty hiện hành.
            </p>
          </div>
          <button
            onClick={() => navigate("/danh-muc/tai-khoan")}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <ListTree className="size-4" /> Mở Hệ thống tài khoản
          </button>
        </div>
      </Card>

      <p className="text-xs text-muted-foreground">
        Bảng điều khiển đầy đủ (KPI, biểu đồ doanh thu–chi phí, công nợ) sẽ được bổ sung ở phase sau theo doc 44 §B.
      </p>
    </div>
  );
}
