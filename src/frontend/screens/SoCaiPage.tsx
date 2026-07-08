import { ReportViewer } from "@/components/reports/ReportViewer";
import { GL_ENTRY } from "@/components/reports/reportCatalog";

/* ---------------------------------------------------------------------------
 * Sổ cái — wrapper mỏng quanh Report Viewer generic (preset entry=GL): chọn 1
 * tài khoản → phát sinh + số dư luỹ kế (cột "Số dư" do báo cáo GL trả về). Dùng
 * chung viewer / bảng / lọc / xuất / in với Trung tâm báo cáo để nhất quán 1:1.
 * Design Toka: inline-style + --tk-*, base 13.5px. Giữ route /so-cai.
 * ------------------------------------------------------------------------- */

export default function SoCaiPage() {
  return (
    <div style={{ padding: "18px 24px 48px", maxWidth: 1100, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
      <ReportViewer entry={GL_ENTRY} />
    </div>
  );
}
