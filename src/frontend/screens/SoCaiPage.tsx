import { BookOpen } from "lucide-react";
import { PageHeader } from "@/components/kit/PageHeader";
import { ReportViewer } from "@/components/reports/ReportViewer";
import { GL_ENTRY } from "@/components/reports/reportCatalog";

/* ---------------------------------------------------------------------------
 * Sổ cái (doc 44 §F.3) — KHÔNG còn là màn riêng: chỉ là wrapper mỏng mount
 * Report Viewer generic preset code=GL (chọn 1 TK → phát sinh + số dư luỹ kế,
 * cột "Số dư" do chính báo cáo GL trả về). Giữ nguyên route /so-cai; mọi kiểu
 * bảng/lọc/xuất/in dùng chung với Trung tâm báo cáo để nhất quán.
 * ------------------------------------------------------------------------- */

export default function SoCaiPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Sổ cái"
        subtitle="Sổ cái / Nhật ký chung — chọn tài khoản để xem phát sinh & số dư luỹ kế (doc 44 §F.3)"
        icon={<BookOpen />}
      />
      <ReportViewer entry={GL_ENTRY} />
    </div>
  );
}
