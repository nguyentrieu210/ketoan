import type { ReactNode } from "react";
import {
  Wallet, Landmark, Users, Building2, Layers, Pencil, FileSpreadsheet, CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/shared/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { OpeningGroup, OpeningGroupKey } from "./types";

/** Icon + tông màu + nhãn ngắn (MISA) theo khóa nhóm; party=true → có cột đối tượng. */
const GROUP_META: Record<OpeningGroupKey, { icon: ReactNode; short: string; tone: string; party: boolean }> = {
  cash: { icon: <Wallet />, short: "Tiền mặt", tone: "bg-success/12 text-success", party: false },
  bank: { icon: <Landmark />, short: "Ngân hàng", tone: "bg-primary/12 text-primary", party: false },
  receivable_131: { icon: <Users />, short: "Phải thu KH (131)", tone: "bg-warning/15 text-warning", party: true },
  payable_331: { icon: <Building2 />, short: "Phải trả NCC (331)", tone: "bg-locked/15 text-locked", party: true },
  other: { icon: <Layers />, short: "TK khác", tone: "bg-muted text-muted-foreground", party: false },
};

export type OpeningGroupCardProps = {
  group: OpeningGroup;
  /** Có quyền tạo/ghi số dư đầu kỳ (khóa 2 nút khi không có quyền). */
  canWrite: boolean;
  onManual: () => void;
  onExcel: () => void;
};

/**
 * Thẻ nhóm TK khai trình (doc 44 §H.1): icon + tên + badge Hoàn tất/Chưa nhập +
 * phụ đề (số đối tượng · số dư ròng) + 2 nút [Nhập tay | Excel].
 */
export function OpeningGroupCard({ group, canWrite, onManual, onExcel }: OpeningGroupCardProps) {
  const meta = GROUP_META[group.key] ?? GROUP_META.other;
  const done = group.status === "done";

  // Phụ đề: nhóm có đối tượng (131/331) hiện số đối tượng trước; luôn kèm số dư ròng.
  const parts: string[] = [];
  if (meta.party) parts.push(`${group.party_count} đối tượng`);
  parts.push(`Số dư ròng ${formatMoney(group.net_balance)}`);

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg [&_svg]:size-5", meta.tone)} aria-hidden>
            {meta.icon}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium">{meta.short}</p>
            <p className="truncate text-xs text-muted-foreground">{group.label}</p>
          </div>
        </div>
        <Badge
          className={cn(
            "shrink-0 gap-1 border-transparent",
            done ? "bg-success/12 text-success" : "bg-muted text-muted-foreground",
          )}
        >
          {done && <CheckCircle2 className="size-3.5" />}
          {done ? "Hoàn tất" : "Chưa nhập"}
        </Badge>
      </div>

      <p className="text-sm tabular-nums text-muted-foreground">{parts.join(" · ")}</p>

      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" disabled={!canWrite} onClick={onManual}>
          <Pencil className="size-4" /> Nhập tay
        </Button>
        <Button variant="outline" size="sm" className="flex-1" disabled={!canWrite} onClick={onExcel}>
          <FileSpreadsheet className="size-4" /> Excel
        </Button>
      </div>
    </Card>
  );
}
