import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowRightLeft, Calculator, Save, Loader2, TrendingUp, TrendingDown,
  AlertTriangle, Ban, Sparkles,
} from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatMoney, formatMoneyInput, parseMoney, formatDateVN, voucherErrorMessage } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock } from "@/components/kit/StateBlock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/* ===========================================================================
 * Kết chuyển lãi lỗ (doc 44 §G.1). Route: /ket-chuyen.
 * Chọn kỳ → "Lấy số liệu" (preview) → sửa số tiền dòng → "Cất — sinh chứng từ PA".
 * Chặn kỳ đã kết chuyển (PERIOD_ALREADY_ALLOCATED).
 * ========================================================================= */

type Period = {
  id: string;
  period_type: string;
  period_no: number;
  start_date: string;
  end_date: string;
  status: string;
};

/** Dòng kết chuyển từ server preview (backend trả *_id + *_number). */
type PreviewLine = {
  description: string;
  debit_account_id: string;
  debit_account_number: string | null;
  credit_account_id: string;
  credit_account_number: string | null;
  amount: number;
};

type PreviewResponse = {
  lines: PreviewLine[];
  already_allocated?: boolean;
  summary: { total_income: number; total_expense: number; profit: number };
};

/** Dòng grid (thêm key ổn định để React re-render đúng). */
type AllocLine = PreviewLine & { key: string };

const PERIOD_TYPE_LABELS: Record<string, string> = {
  month: "Tháng",
  quarter: "Quý",
  year: "Năm",
};

function periodLabel(p: Period): string {
  const t = PERIOD_TYPE_LABELS[p.period_type] ?? p.period_type;
  const range = p.start_date ? ` (${formatDateVN(p.start_date)}–${formatDateVN(p.end_date)})` : "";
  return `${t} ${p.period_no}${range}`;
}

/** Thông điệp lỗi tiếng Việt riêng cho kết chuyển. */
const ALLOC_ERRORS: Record<string, string> = {
  PERIOD_ALREADY_ALLOCATED: "Kỳ này đã kết chuyển lãi lỗ rồi. Muốn kết chuyển lại, hãy hủy chứng từ PA của kỳ trước.",
  PERIOD_NOT_FOUND: "Không tìm thấy kỳ kế toán đã chọn.",
  NO_ALLOCATION_DATA: "Kỳ này không có số phát sinh doanh thu / chi phí để kết chuyển.",
};
function allocErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code ?? "");
    if (ALLOC_ERRORS[code]) return ALLOC_ERRORS[code];
  }
  return voucherErrorMessage(err, fallback);
}

export default function AllocationPage() {
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);

  const [periodId, setPeriodId] = useState<string>("");
  const [lines, setLines] = useState<AllocLine[] | null>(null); // null = chưa lấy số liệu
  const [profit, setProfit] = useState<number>(0);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  /** Lỗi chặn (vd kỳ đã kết chuyển) — hiển thị banner đỏ. */
  const [blockerr, setBlockerr] = useState<string | null>(null);

  const periodsQuery = useQuery({
    queryKey: ["periods", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<{ items: Period[] }>("/periods"),
  });
  const periods = periodsQuery.data?.items ?? [];
  const selectedPeriod = periods.find((p) => p.id === periodId) ?? null;

  function resetPreview() {
    setLines(null);
    setProfit(0);
    setBlockerr(null);
  }

  async function loadPreview() {
    if (!periodId) { toast.error("Vui lòng chọn kỳ kết chuyển."); return; }
    setPreviewing(true);
    setBlockerr(null);
    try {
      const res = await api.post<PreviewResponse>("/period-allocation/preview", { period_id: periodId });
      setLines(res.lines.map((l, i) => ({ ...l, key: `pa_${i}` })));
      setProfit(res.summary?.profit ?? 0);
      if (res.already_allocated) {
        setBlockerr(ALLOC_ERRORS.PERIOD_ALREADY_ALLOCATED);
      }
    } catch (e) {
      setLines(null);
      const msg = allocErrorMessage(e, "Không lấy được số liệu kết chuyển.");
      setBlockerr(msg);
      toast.error(msg);
    } finally {
      setPreviewing(false);
    }
  }

  function updateAmount(key: string, raw: string) {
    const amount = parseMoney(raw);
    setLines((prev) => prev?.map((l) => (l.key === key ? { ...l, amount } : l)) ?? prev);
  }

  async function commit() {
    if (!periodId || !lines) return;
    // Sau khi sửa số tiền: TK 911 PHẢI triệt tiêu về 0 (mọi doanh thu/chi phí kết chuyển hết, lãi/lỗ
    // đã chốt sang 4212). Nếu lệch → chặn (nếu không sổ 911 còn số dư treo — doc review 2026-07-08).
    let net911 = 0;
    for (const l of lines) {
      if (l.amount <= 0) continue;
      if ((l.debit_account_number ?? "").startsWith("911")) net911 += l.amount;
      if ((l.credit_account_number ?? "").startsWith("911")) net911 -= l.amount;
    }
    if (net911 !== 0) {
      const msg = `Tài khoản 911 chưa cân (chênh ${formatMoney(Math.abs(net911))}). Kiểm lại số tiền các dòng để 911 kết chuyển hết về 4212.`;
      setBlockerr(msg);
      toast.error(msg);
      return;
    }
    setCommitting(true);
    setBlockerr(null);
    try {
      const payload = {
        period_id: periodId,
        lines: lines
          .filter((l) => l.amount > 0)
          .map((l) => ({
            description: l.description,
            debit_account_id: l.debit_account_id,
            credit_account_id: l.credit_account_id,
            amount: l.amount,
          })),
      };
      await api.post("/period-allocation/commit", payload);
      toast.success("Đã kết chuyển — sinh chứng từ PA và ghi sổ.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
      void qc.invalidateQueries({ queryKey: ["periods", currentId] });
      resetPreview();
    } catch (e) {
      const msg = allocErrorMessage(e, "Không cất được chứng từ kết chuyển.");
      setBlockerr(msg);
      toast.error(msg);
    } finally {
      setCommitting(false);
    }
  }

  const totalAmount = useMemo(() => (lines ?? []).reduce((s, l) => s + (l.amount || 0), 0), [lines]);
  const isProfit = profit >= 0;

  // Bảng dòng kết chuyển (desktop) / thẻ (mobile).
  const linesBody = lines && (
    isMobile ? (
      <div className="space-y-2">
        {lines.map((l, i) => (
          <Card key={l.key} className="space-y-2 p-3">
            <div className="flex items-start gap-2">
              <span className="mt-0.5 text-xs tabular-nums text-muted-foreground">{i + 1}</span>
              <span className="text-sm font-medium">{l.description}</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Nợ <b className="tabular-nums text-foreground">{l.debit_account_number}</b></span>
              <span>/</span>
              <span>Có <b className="tabular-nums text-foreground">{l.credit_account_number}</b></span>
            </div>
            <Input
              inputMode="numeric"
              value={formatMoneyInput(l.amount)}
              onChange={(e) => updateAmount(l.key, e.target.value)}
              className="text-right tabular-nums"
              placeholder="0"
            />
          </Card>
        ))}
      </div>
    ) : (
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="w-12">#</TableHead>
              <TableHead>Diễn giải bút toán</TableHead>
              <TableHead className="w-28">TK Nợ</TableHead>
              <TableHead className="w-28">TK Có</TableHead>
              <TableHead className="w-48 text-right">Số tiền</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l, i) => (
              <TableRow key={l.key}>
                <TableCell className="tabular-nums text-muted-foreground">{i + 1}</TableCell>
                <TableCell>{l.description}</TableCell>
                <TableCell className="font-semibold tabular-nums text-primary">{l.debit_account_number}</TableCell>
                <TableCell className="font-semibold tabular-nums text-primary">{l.credit_account_number}</TableCell>
                <TableCell>
                  <Input
                    inputMode="numeric"
                    value={formatMoneyInput(l.amount)}
                    onChange={(e) => updateAmount(l.key, e.target.value)}
                    className="h-8 text-right tabular-nums"
                    placeholder="0"
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    )
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Kết chuyển lãi lỗ"
        subtitle="Kết chuyển doanh thu / chi phí về 911 và lãi lỗ 4212 (doc 44 §G.1)"
        icon={<ArrowRightLeft />}
      />

      {/* Toolbar chọn kỳ + lấy số liệu */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1 space-y-1.5 sm:max-w-sm">
          <label className="text-sm font-medium">Kỳ kết chuyển</label>
          <Select
            value={periodId}
            onValueChange={(v) => { setPeriodId(v); resetPreview(); }}
            disabled={periodsQuery.isLoading || previewing || committing}
          >
            <SelectTrigger>
              <SelectValue placeholder={periodsQuery.isLoading ? "Đang tải kỳ…" : "Chọn kỳ kế toán"} />
            </SelectTrigger>
            <SelectContent>
              {periods.map((p) => (
                <SelectItem key={p.id} value={p.id}>{periodLabel(p)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={() => void loadPreview()} disabled={!periodId || previewing || committing}>
          {previewing ? <Loader2 className="size-4 animate-spin" /> : <Calculator className="size-4" />} Lấy số liệu
        </Button>
      </div>

      {/* Banner chặn (kỳ đã kết chuyển / lỗi) */}
      {blockerr && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-sm text-danger">
          <Ban className="mt-0.5 size-4 shrink-0" />
          <span>{blockerr}</span>
        </div>
      )}

      {/* Vùng số liệu */}
      {periodsQuery.isError ? (
        <StateBlock state="error" errorMessage="Không tải được danh sách kỳ." onRetry={() => void periodsQuery.refetch()} />
      ) : previewing ? (
        <Card className="p-4">
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
          </div>
        </Card>
      ) : !lines ? (
        // Empty-state dashed — chưa lấy số liệu
        <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-border px-6 py-12 text-center">
          <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground" aria-hidden>
            <Sparkles className="size-7" />
          </div>
          <p className="text-base font-semibold">Chưa có số liệu kết chuyển</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Chọn kỳ kế toán rồi bấm <b>Lấy số liệu</b> để hệ thống tổng hợp doanh thu (5/7) và chi phí (6/8) kết chuyển về TK 911.
          </p>
        </div>
      ) : lines.length === 0 ? (
        <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-border px-6 py-10 text-center">
          <AlertTriangle className="mb-3 size-8 text-warning" />
          <p className="text-base font-semibold">Không có bút toán kết chuyển</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Kỳ {selectedPeriod ? periodLabel(selectedPeriod) : ""} không phát sinh doanh thu / chi phí cần kết chuyển.
          </p>
        </div>
      ) : (
        <Card className="space-y-4 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">
              Bút toán kết chuyển {selectedPeriod ? `— ${periodLabel(selectedPeriod)}` : ""}
            </h2>
            <span className="text-xs text-muted-foreground">{lines.length} dòng · số tiền sửa được</span>
          </div>

          {linesBody}

          {/* Footer tổng lãi / lỗ */}
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
              <span className="text-muted-foreground">
                Tổng giá trị kết chuyển: <b className="tabular-nums text-foreground">{formatMoney(totalAmount)}</b>
              </span>
              <span className={cn("flex items-center gap-1.5 text-base font-bold", isProfit ? "text-success" : "text-danger")}>
                {isProfit ? <TrendingUp className="size-4" /> : <TrendingDown className="size-4" />}
                {isProfit ? "Lãi" : "Lỗ"}: {formatMoney(Math.abs(profit))} đ
              </span>
            </div>
            <Button onClick={() => void commit()} disabled={committing || lines.length === 0}>
              {committing ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Cất — sinh chứng từ PA
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
