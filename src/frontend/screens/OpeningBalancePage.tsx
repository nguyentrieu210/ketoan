import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Scale, ListChecks, CheckCircle2, XCircle, Pencil, FileSpreadsheet, Info } from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore, currentCompany } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { formatMoney } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { OpeningGroupCard } from "@/components/opening/OpeningGroupCard";
import { OpeningManualModal } from "@/components/opening/OpeningManualModal";
import { OpeningExcelWizard } from "@/components/opening/OpeningExcelWizard";
import type { OpeningStatus } from "@/components/opening/types";

/**
 * Số dư đầu kỳ (doc 44 §H.1) — khai trình số dư đầu kỳ theo nhóm TK, qua engine
 * riêng /opening (voucher đặc biệt is_opening=1, cân Nợ=Có bắt buộc để ghi sổ).
 * Header + 2 badge card (tiến độ + cân đối realtime) + lưới thẻ nhóm + 2 modal
 * (Nhập tay: `<JournalGrid>` · Excel: wizard 4 bước). Mọi số liệu từ REST thật.
 */
export default function OpeningBalancePage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const company = useCompanyStore(currentCompany);
  const perms = useAuthStore((s) => s.perms);

  const canView = can(perms, "Voucher", "view");
  const canWrite = can(perms, "Voucher", "create");

  const [manualOpen, setManualOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);

  const statusQuery = useQuery({
    queryKey: ["opening-status", currentId],
    enabled: !!currentId && canView,
    queryFn: () => api.get<OpeningStatus>("/opening/status"),
  });

  const status = statusQuery.data;

  const progress = useMemo(() => {
    const groups = status?.groups ?? [];
    const total = groups.length;
    const done = groups.filter((g) => g.status === "done").length;
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
  }, [status]);

  function afterWrite() {
    void qc.invalidateQueries({ queryKey: ["opening-status"] });
    setManualOpen(false);
    setExcelOpen(false);
  }

  // 6 trạng thái chuẩn cho lưới nhóm.
  const state: ViewState = !currentId
    ? "loading"
    : !canView
      ? "permission-denied"
      : statusQuery.isLoading
        ? "loading"
        : statusQuery.isError
          ? "error"
          : (status?.groups.length ?? 0) === 0
            ? "empty-new"
            : "success";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Số dư đầu kỳ"
        subtitle={company ? `${company.name} · ${company.base_currency}` : "Khai báo số dư đầu kỳ các tài khoản (doc 44 §H.1)"}
        icon={<Scale />}
        actions={
          canWrite && state === "success" ? (
            <>
              <Button variant="outline" onClick={() => setManualOpen(true)}>
                <Pencil className="size-4" /> Nhập tay
              </Button>
              <Button onClick={() => setExcelOpen(true)}>
                <FileSpreadsheet className="size-4" /> Nhập Excel
              </Button>
            </>
          ) : undefined
        }
      />

      {state !== "success" ? (
        <StateBlock
          state={state}
          loadingVariant="cards"
          errorMessage={statusQuery.error instanceof Error ? statusQuery.error.message : undefined}
          onRetry={() => void statusQuery.refetch()}
          emptyTitle="Chưa cấu hình nhóm tài khoản"
          emptyDescription="Không có nhóm tài khoản nào để khai số dư đầu kỳ."
        />
      ) : (
        <>
          {/* 2 badge card: tiến độ khai trình + cân đối realtime */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="space-y-3 p-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <ListChecks className="size-4 text-primary" /> Tiến độ khai trình
              </div>
              <div className="flex items-end justify-between">
                <span className="text-2xl font-semibold tabular-nums">
                  {progress.done}<span className="text-base text-muted-foreground">/{progress.total} nhóm</span>
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">{progress.pct}%</span>
              </div>
              <Progress value={progress.pct} />
            </Card>

            <BalanceCard totalDebit={status?.total_debit ?? 0} totalCredit={status?.total_credit ?? 0} balanced={!!status?.balanced} />
          </div>

          {/* Lưới thẻ nhóm TK */}
          <div className="grid gap-3 sm:grid-cols-2">
            {status?.groups.map((g) => (
              <OpeningGroupCard
                key={g.key}
                group={g}
                canWrite={canWrite}
                onManual={() => setManualOpen(true)}
                onExcel={() => setExcelOpen(true)}
              />
            ))}
          </div>

          {!canWrite && (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" />
              <span>Bạn chỉ có quyền xem số dư đầu kỳ. Cần quyền tạo chứng từ để nhập/ghi sổ.</span>
            </div>
          )}
        </>
      )}

      {/* Modal Nhập tay + Excel (dùng chung cho mọi thẻ nhóm) */}
      <OpeningManualModal open={manualOpen} onOpenChange={setManualOpen} onSaved={afterWrite} />
      <OpeningExcelWizard open={excelOpen} onOpenChange={setExcelOpen} onImported={afterWrite} />
    </div>
  );
}

/** Card "Cân đối realtime" — viền xanh khi Nợ=Có, đỏ khi lệch, trung tính khi chưa nhập (tokens §0). */
function BalanceCard({ totalDebit, totalCredit, balanced }: { totalDebit: number; totalCredit: number; balanced: boolean }) {
  const empty = totalDebit === 0 && totalCredit === 0;
  const diff = Math.abs(totalDebit - totalCredit);
  return (
    <Card
      className={cn(
        "space-y-3 p-4",
        empty ? "" : balanced ? "border-success bg-success/5" : "border-danger bg-danger/5",
      )}
    >
      <div className="flex items-center justify-between text-sm font-medium">
        <span className="flex items-center gap-2">
          <Scale className="size-4 text-primary" /> Cân đối realtime
        </span>
        {!empty && (
          <span className={cn("inline-flex items-center gap-1 text-xs font-semibold", balanced ? "text-success" : "text-danger")}>
            {balanced ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
            {balanced ? "Cân" : `Lệch ${formatMoney(diff)}`}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">Tổng dư Nợ</p>
          <p className="text-lg font-semibold tabular-nums">{formatMoney(totalDebit)}</p>
        </div>
        <span className={cn("text-xl font-semibold", empty ? "text-muted-foreground" : balanced ? "text-success" : "text-danger")}>
          {empty ? "=" : balanced ? "=" : "≠"}
        </span>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">Tổng dư Có</p>
          <p className="text-lg font-semibold tabular-nums">{formatMoney(totalCredit)}</p>
        </div>
      </div>
    </Card>
  );
}
