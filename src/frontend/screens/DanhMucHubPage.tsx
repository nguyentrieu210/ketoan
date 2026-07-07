import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ListTree, Users, ChevronRight, FolderTree } from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

type HubCardDef = {
  key: string;
  to: string;
  title: string;
  description: string;
  icon: ReactNode;
  tone: string;
  /** Số bản ghi (undefined = chưa nạp/không đếm). */
  count?: number;
  loading?: boolean;
  unit: string;
};

function HubCard({ def, onOpen }: { def: HubCardDef; onOpen: () => void }) {
  return (
    <Card className="p-0">
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-start gap-4 rounded-lg p-5 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl [&_svg]:size-6", def.tone)} aria-hidden>
          {def.icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate text-base font-semibold">{def.title}</h2>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{def.description}</p>
          <div className="mt-3 text-sm">
            {def.loading ? (
              <Skeleton className="h-5 w-24" />
            ) : def.count === undefined ? (
              <span className="text-muted-foreground">Mở để xem</span>
            ) : (
              <span className="font-medium tabular-nums">
                {def.count.toLocaleString("vi-VN")} <span className="font-normal text-muted-foreground">{def.unit}</span>
              </span>
            )}
          </div>
        </div>
      </button>
    </Card>
  );
}

/**
 * Danh mục (hub) — doc 44 §C. Trang điều hướng gom các danh mục dùng chung:
 * Hệ thống tài khoản (COA) và Đối tượng (KH/NCC). Mỗi thẻ kèm đếm nhanh nếu rẻ.
 */
export default function DanhMucHubPage() {
  const navigate = useNavigate();
  const currentId = useCompanyStore((s) => s.currentId);

  // Đếm tài khoản (GET /accounts trả items[]) — dùng items.length.
  const accountsQuery = useQuery({
    queryKey: ["accounts", "count", currentId],
    enabled: !!currentId,
    staleTime: 60_000,
    queryFn: () => api.get<{ items: unknown[] }>("/accounts"),
  });

  // Đếm đối tượng (GET /parties trả total).
  const partiesQuery = useQuery({
    queryKey: ["parties", "count", currentId],
    enabled: !!currentId,
    staleTime: 60_000,
    queryFn: () => api.get<{ total: number }>("/parties", { limit: 1 }),
  });

  const cards: HubCardDef[] = [
    {
      key: "accounts",
      to: "/danh-muc/tai-khoan",
      title: "Hệ thống tài khoản",
      description: "Danh mục tài khoản (COA) theo Thông tư — cây tài khoản Nợ/Có dùng để hạch toán.",
      icon: <ListTree />,
      tone: "bg-primary/12 text-primary",
      count: accountsQuery.data ? accountsQuery.data.items.length : undefined,
      loading: !!currentId && accountsQuery.isLoading,
      unit: "tài khoản",
    },
    {
      key: "parties",
      to: "/danh-muc/doi-tuong",
      title: "Đối tượng (KH / NCC)",
      description: "Khách hàng và nhà cung cấp — theo dõi công nợ phải thu 131 / phải trả 331.",
      icon: <Users />,
      tone: "bg-success/12 text-success",
      count: partiesQuery.data ? partiesQuery.data.total : undefined,
      loading: !!currentId && partiesQuery.isLoading,
      unit: "đối tượng",
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Danh mục"
        subtitle="Trung tâm danh mục dùng chung cho hạch toán (doc 44 §C)"
        icon={<FolderTree />}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((def) => (
          <HubCard key={def.key} def={def} onOpen={() => navigate(def.to)} />
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        Các danh mục khác (kho, khoản mục chi phí, bộ phận…) sẽ được bổ sung ở phase sau theo doc 44 §C.
      </p>
    </div>
  );
}
