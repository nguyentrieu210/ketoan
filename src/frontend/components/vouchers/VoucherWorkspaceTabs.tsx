/**
 * Workspace Chứng từ (doc 44 §D.1): Tabs ngang "Quy trình · Thu, chi tiền ·
 * Dự báo dòng tiền [design-ref] · Báo cáo" + note đơn vị tiền. Body Thu-chi
 * do màn cha truyền vào (children).
 */
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight, ArrowLeftRight, Wallet, ArrowDownToLine, ArrowUpFromLine, Lock, BarChart3,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

/** 1 node trong sơ đồ Quy trình — Button outline hover ring primary → điều hướng. */
function ProcessNode({
  icon, label, hint, tone = "default", onClick,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  tone?: "default" | "success" | "danger" | "locked";
  onClick: () => void;
}) {
  const toneClass =
    tone === "success" ? "text-success"
      : tone === "danger" ? "text-danger"
        : tone === "locked" ? "text-locked"
          : "text-primary";
  return (
    <Button
      variant="outline"
      onClick={onClick}
      className="h-auto min-w-36 flex-col items-start gap-1 rounded-lg px-4 py-3 text-left hover:ring-2 hover:ring-primary/40"
    >
      <span className={`flex items-center gap-2 font-semibold ${toneClass} [&_svg]:size-4`}>
        {icon} {label}
      </span>
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
    </Button>
  );
}

export function VoucherWorkspaceTabs({ children }: { children: ReactNode }) {
  const navigate = useNavigate();

  return (
    <Tabs defaultValue="thu-chi" className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList className="flex-wrap">
          <TabsTrigger value="quy-trinh">Quy trình</TabsTrigger>
          <TabsTrigger value="thu-chi">Thu, chi tiền</TabsTrigger>
          <TabsTrigger value="du-bao" disabled title="Cần module dự báo dòng tiền (phase sau)">
            Dự báo dòng tiền
          </TabsTrigger>
          <TabsTrigger value="bao-cao">Báo cáo</TabsTrigger>
        </TabsList>
        <span className="text-xs text-muted-foreground">Đơn vị: Đồng (VND)</span>
      </div>

      {/* Tab Thu, chi tiền — nội dung lõi do màn cha truyền */}
      <TabsContent value="thu-chi" className="mt-4 space-y-4">
        {children}
      </TabsContent>

      {/* Tab Quy trình — sơ đồ node Thu → Quỹ ← Chi + Khoá sổ */}
      <TabsContent value="quy-trinh" className="mt-4">
        <Card className="p-6">
          <h2 className="text-base font-semibold">Quy trình tiền mặt &amp; tiền gửi</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Chọn một bước để lập chứng từ hoặc mở màn liên quan.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <ProcessNode
              icon={<ArrowDownToLine />}
              label="Thu tiền"
              hint="Lập phiếu thu (RV)"
              tone="success"
              onClick={() => navigate("/chung-tu/moi?type=RV&mode=pt")}
            />
            <ArrowRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <ProcessNode
              icon={<Wallet />}
              label="Quỹ / Tồn 111 · 112"
              hint="Xem sổ cái tiền"
              onClick={() => navigate("/so-cai")}
            />
            <ArrowLeftRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <ProcessNode
              icon={<ArrowUpFromLine />}
              label="Chi tiền"
              hint="Lập phiếu chi (PV)"
              tone="danger"
              onClick={() => navigate("/chung-tu/moi?type=PV&mode=pc")}
            />
            <ArrowRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <ProcessNode
              icon={<Lock />}
              label="Khoá sổ"
              hint="Kỳ kế toán"
              tone="locked"
              onClick={() => navigate("/ky-ke-toan")}
            />
          </div>
        </Card>
      </TabsContent>

      {/* Tab Báo cáo — link Trung tâm báo cáo */}
      <TabsContent value="bao-cao" className="mt-4">
        <Card className="flex flex-col items-start gap-3 p-6">
          <div className="flex items-center gap-2 text-base font-semibold">
            <BarChart3 className="size-5 text-primary" /> Báo cáo tiền &amp; chứng từ
          </div>
          <p className="text-sm text-muted-foreground">
            Sổ quỹ, sổ tiền gửi, tổng hợp thu chi… mở tại Trung tâm báo cáo.
          </p>
          <Button onClick={() => navigate("/bao-cao")}>
            Mở Trung tâm báo cáo <ArrowRight className="size-4" />
          </Button>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
