import { Construction } from "lucide-react";
import { PageHeader } from "@/components/kit/PageHeader";
import { Card } from "@/components/ui/card";

/** Màn placeholder "đang xây" cho các route CORE chưa dựng trong slice này. */
export default function PlaceholderPage({ title, note }: { title: string; note?: string }) {
  return (
    <div className="space-y-5">
      <PageHeader title={title} subtitle="Phân hệ đang được xây dựng" />
      <Card className="flex min-h-[300px] flex-col items-center justify-center gap-3 p-10 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-7">
          <Construction />
        </span>
        <div className="text-base font-semibold">Màn hình đang xây</div>
        <p className="max-w-md text-sm text-muted-foreground">
          {note ?? "Chức năng này sẽ được bổ sung theo blueprint doc 44. Hiện tại slice tập trung vào Danh mục tài khoản (COA)."}
        </p>
      </Card>
    </div>
  );
}
