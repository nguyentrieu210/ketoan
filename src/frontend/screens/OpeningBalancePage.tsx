import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BookCheck, Loader2, Scale, Info, RotateCcw } from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore, currentCompany } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatMoney, todayIso, voucherErrorMessage } from "@/shared/format";
import type { VoucherHeader, VoucherWritePayload, VoucherDetailResponse } from "@/shared/vouchers";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import {
  JournalGrid, sumJournal, emptyLine, type JournalLine, type AccountOption,
} from "@/components/kit/JournalGrid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

type AccountsResponse = { items: AccountOption[] };

/**
 * Loại chứng từ cho bút toán SỐ DƯ ĐẦU KỲ.
 * LƯU Ý: enum voucher_type ở backend (routes/vouchers.ts) hiện là
 * JV|RV|PV|SI|PI|PA|REV — CHƯA có 'OB'. Vì thế số dư đầu kỳ đi qua 'JV'
 * (chứng từ chung) — đúng bản chất một bút toán khai báo đầu kỳ và chạy được
 * ngay hôm nay. Khi backend bổ sung 'OB' vào enum, đổi hằng số này thành 'OB'.
 */
const OB_VOUCHER_TYPE = "JV";

/**
 * Số dư đầu kỳ (doc 44 §C) — nhập số dư Nợ/Có từng tài khoản chi tiết rồi gom
 * thành 1 chứng từ cân (tổng Nợ = tổng Có) qua ENGINE chứng từ: POST /vouchers
 * → POST /vouchers/:id/post. Chặn ghi khi chưa cân.
 */
export default function OpeningBalancePage() {
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);
  const company = useCompanyStore(currentCompany);
  const perms = useAuthStore((s) => s.perms);

  const canCreate = can(perms, "Voucher", "create");
  const canPost = can(perms, "Voucher", "post");

  const [obDate, setObDate] = useState<string>(todayIso());
  const [lines, setLines] = useState<JournalLine[]>(() => [emptyLine(), emptyLine()]);
  /** id chứng từ nháp đã lưu (retry sau khi ghi sổ lỗi → PATCH, tránh tạo trùng). */
  const [draftId, setDraftId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Tài khoản chọn được (is_group=0, active) — seed cho picker trong lưới.
  const accountsQuery = useQuery({
    queryKey: ["accounts", "postable", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<AccountsResponse>("/accounts", { is_group: "0", status: "active" }),
  });
  const accounts = accountsQuery.data?.items ?? [];

  const sums = useMemo(() => sumJournal(lines), [lines]);
  const filledCount = useMemo(() => lines.filter((l) => l.account_id && (l.debit > 0 || l.credit > 0)).length, [lines]);

  function buildPayload(): VoucherWritePayload {
    const payloadLines = lines
      .filter((l) => l.account_id)
      .map((l) => ({ account_id: l.account_id, debit: l.debit, credit: l.credit, description: l.description || null }));
    return {
      voucher_type: OB_VOUCHER_TYPE,
      voucher_date: obDate,
      description: `Số dư đầu kỳ ngày ${obDate}`,
      lines: payloadLines,
    };
  }

  /** POST (lần đầu) hoặc PATCH (đã có nháp) → trả id chứng từ. */
  async function ensureSaved(payload: VoucherWritePayload): Promise<string> {
    if (draftId) {
      const res = await api.patch<VoucherDetailResponse>(`/vouchers/${draftId}`, payload);
      return res.item.id;
    }
    const res = await api.post<VoucherDetailResponse>("/vouchers", payload);
    setDraftId(res.item.id);
    return res.item.id;
  }

  async function onPost() {
    if (!sums.balanced) {
      toast.error("Số dư đầu kỳ chưa cân (tổng Nợ phải bằng tổng Có và > 0).");
      return;
    }
    const payload = buildPayload();
    if (payload.lines.length === 0) {
      toast.error("Cần ít nhất 1 dòng có chọn tài khoản.");
      return;
    }
    setBusy(true);
    try {
      const vid = await ensureSaved(payload);
      const res = await api.post<{ item: VoucherHeader }>(`/vouchers/${vid}/post`);
      toast.success(`Đã ghi số dư đầu kỳ${res.item.voucher_no ? ` (${res.item.voucher_no})` : ""}.`);
      // Reset để nhập đợt khác (nếu cần) — nháp đã thành posted.
      setDraftId(null);
      setLines([emptyLine(), emptyLine()]);
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không ghi được số dư đầu kỳ."));
    } finally {
      setBusy(false);
    }
  }

  function resetGrid() {
    setLines([emptyLine(), emptyLine()]);
    setDraftId(null);
  }

  const state: ViewState = !currentId
    ? "loading"
    : !canCreate
      ? "permission-denied"
      : "success";

  if (state !== "success") {
    return (
      <div className="space-y-4">
        <PageHeader title="Số dư đầu kỳ" subtitle="Khai báo số dư đầu kỳ các tài khoản (doc 44 §C)" icon={<Scale />} />
        <StateBlock state={state} loadingVariant="table" />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-40 lg:pb-28">
      <PageHeader
        title="Số dư đầu kỳ"
        subtitle={company ? `${company.name} · ${company.base_currency}` : "Khai báo số dư đầu kỳ các tài khoản"}
        icon={<Scale />}
        actions={
          <div className="flex items-center gap-2">
            <label htmlFor="ob-date" className="text-sm text-muted-foreground">Ngày</label>
            <Input id="ob-date" type="date" value={obDate} onChange={(e) => setObDate(e.target.value)} className="w-40" />
          </div>
        }
      />

      {/* Badge cân đối realtime (Nợ = Có) */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
            <span className="text-muted-foreground">
              Tổng dư Nợ: <b className="tabular-nums text-foreground">{formatMoney(sums.totalDebit)}</b>
            </span>
            <span className="text-muted-foreground">
              Tổng dư Có: <b className="tabular-nums text-foreground">{formatMoney(sums.totalCredit)}</b>
            </span>
          </div>
          <Badge
            className={cn(
              "gap-1.5 border-transparent px-3 py-1 text-sm font-medium",
              sums.balanced ? "bg-success/12 text-success" : "bg-danger/12 text-danger",
            )}
          >
            <Scale className="size-4" />
            {sums.balanced
              ? "Cân đối — Nợ = Có"
              : sums.totalDebit === 0 && sums.totalCredit === 0
                ? "Chưa nhập số dư"
                : `Lệch: ${formatMoney(Math.abs(sums.diff))}`}
          </Badge>
        </div>
      </Card>

      {/* Hướng dẫn ngắn */}
      <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        <span>
          Mỗi dòng chọn 1 tài khoản chi tiết và nhập số dư ở cột Nợ HOẶC Có. Tổng dư Nợ phải bằng tổng dư Có mới ghi được.
          Hệ thống gom thành 1 chứng từ khai báo đầu kỳ rồi ghi sổ.
        </span>
      </div>

      {/* Lưới nhập số dư đầu kỳ (tái dùng JournalGrid: TK is_group=0 + ô Nợ/Có) */}
      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Số dư đầu kỳ theo tài khoản</h2>
          <span className="text-xs text-muted-foreground">{filledCount} dòng có số dư</span>
        </div>
        <JournalGrid
          lines={lines}
          onChange={setLines}
          accounts={accounts}
          accountsLoading={accountsQuery.isLoading}
          mobile={isMobile}
        />
      </Card>

      {/* Footer sticky: cân đối + hành động */}
      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <span className="text-muted-foreground">Nợ: <b className="tabular-nums text-foreground">{formatMoney(sums.totalDebit)}</b></span>
            <span className="text-muted-foreground">Có: <b className="tabular-nums text-foreground">{formatMoney(sums.totalCredit)}</b></span>
            <span className={cn("font-medium", sums.balanced ? "text-success" : "text-danger")}>
              {sums.balanced ? "Cân ✓" : `Chênh lệch: ${formatMoney(Math.abs(sums.diff))}`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" disabled={busy} onClick={resetGrid}>
              <RotateCcw className="size-4" /> Nhập lại
            </Button>
            <Button disabled={busy || !sums.balanced || !canPost} onClick={() => void onPost()}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <BookCheck className="size-4" />} Ghi số dư đầu kỳ
            </Button>
          </div>
        </div>
        {!canPost && (
          <p className="mx-auto mt-1 max-w-6xl text-right text-xs text-muted-foreground">
            Bạn không có quyền ghi sổ — cần quyền Ghi sổ chứng từ.
          </p>
        )}
      </div>
    </div>
  );
}
