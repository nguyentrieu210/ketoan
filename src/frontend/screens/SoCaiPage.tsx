import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, RefreshCw, X, Download, FileText } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatMoney, formatDateVN } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { LinkField } from "@/components/kit/LinkField";
import { AccountFormDialog, renderAccountOption, type AccountLite } from "@/components/forms/AccountFormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/* ---------------------------------------------------------------------------
 * Sổ cái / GL (doc 44 §F.3). Chọn 1 TK → /reports/general-ledger (có số dư đầu,
 * luỹ kế, số dư cuối); không chọn → /gl toàn bộ (không có số dư luỹ kế).
 * ------------------------------------------------------------------------- */

type GlItem = {
  voucher_no: string | null;
  posting_date: string;
  account_id?: string;
  account_code?: string | null;
  account_name?: string | null;
  debit: number;
  credit: number;
  description?: string | null;
  /** Số dư luỹ kế — CHỈ có ở /reports/general-ledger (xem 1 TK). */
  balance?: number;
};

/** GET /gl (toàn bộ sổ) — không có số dư luỹ kế, chỉ tổng phát sinh. */
type GlResponse = { items: GlItem[]; sum_debit: number; sum_credit: number };

/**
 * GET /reports/general-ledger (1 TK) — shape thật (worker/routes/reports.ts):
 * rows[] (mỗi dòng có `balance` luỹ kế), opening_balance / closing_balance,
 * total_debit / total_credit.
 */
type GeneralLedgerResponse = {
  account: { id: string; account_number: string | null; account_name: string; root_type: string | null };
  opening_balance: number;
  rows: GlItem[];
  closing_balance: number;
  total_debit: number;
  total_credit: number;
};

/** Kết quả đã chuẩn hoá chung cho 2 endpoint. */
type Normalized = {
  single: boolean;
  items: GlItem[];
  opening: number | null;
  closing: number | null;
  sumDebit: number;
  sumCredit: number;
};

function sumField(items: GlItem[], key: "debit" | "credit"): number {
  return items.reduce((s, i) => s + (i[key] || 0), 0);
}

/** Tiền có dấu: âm → đỏ, bọc ngoặc (doc 44 §I.3). 0 → "0" mờ. */
function SignedMoney({ value, className }: { value: number | null | undefined; className?: string }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
  const neg = value < 0;
  return (
    <span className={cn("tabular-nums", neg && "text-danger", value === 0 && "text-muted-foreground", className)}>
      {neg ? `(${formatMoney(Math.abs(value))})` : formatMoney(value)}
    </span>
  );
}

/** Ô phát sinh Nợ/Có: 0 để trống cho dễ đọc sổ. */
function AmountCell({ value }: { value: number }) {
  return value ? <span className="tabular-nums">{formatMoney(value)}</span> : <span className="text-muted-foreground/50">·</span>;
}

export default function SoCaiPage() {
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);

  const [account, setAccount] = useState<AccountLite | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const accountId = account?.id ?? null;
  const single = !!accountId;
  const filtersActive = !!accountId || from !== "" || to !== "";

  const query = useQuery({
    queryKey: ["so-cai", currentId, accountId, from, to],
    enabled: !!currentId,
    queryFn: async (): Promise<Normalized> => {
      if (accountId) {
        const r = await api.get<GeneralLedgerResponse>("/reports/general-ledger", {
          account_id: accountId,
          from: from || undefined,
          to: to || undefined,
        });
        const rows = r.rows ?? [];
        return {
          single: true,
          items: rows,
          opening: r.opening_balance ?? 0,
          closing: r.closing_balance ?? 0,
          sumDebit: r.total_debit ?? sumField(rows, "debit"),
          sumCredit: r.total_credit ?? sumField(rows, "credit"),
        };
      }
      const r = await api.get<GlResponse>("/gl", { from: from || undefined, to: to || undefined });
      return {
        single: false,
        items: r.items ?? [],
        opening: null,
        closing: null,
        sumDebit: r.sum_debit ?? 0,
        sumCredit: r.sum_credit ?? 0,
      };
    },
  });

  const data = query.data;
  const items = useMemo(() => data?.items ?? [], [data]);

  function clearFilters() {
    setAccount(null);
    setFrom("");
    setTo("");
  }

  const state: ViewState = !currentId
    ? "loading"
    : query.isLoading
      ? "loading"
      : query.isError
        ? "error"
        : items.length === 0
          ? (filtersActive ? "empty-filtered" : "empty-new")
          : "success";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Sổ cái"
        subtitle="Sổ cái / Nhật ký chung — phát sinh & số dư luỹ kế (doc 44 §F.3)"
        icon={<BookOpen />}
        actions={
          <Button variant="outline" onClick={() => toast.info("Xuất Excel sẽ được bổ sung ở phase sau.")}>
            <Download className="size-4" /> Xuất
          </Button>
        }
      />

      {/* Toolbar lọc: tài khoản + khoảng ngày */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1 space-y-1 sm:max-w-sm">
          <label className="text-xs font-medium text-muted-foreground">Tài khoản</label>
          <LinkField<AccountLite>
            resource="accounts"
            value={accountId}
            onChange={(id, rec) => setAccount(id ? rec ?? null : null)}
            params={{ status: "active" }}
            seedRecords={account ? [account] : undefined}
            renderOption={renderAccountOption}
            placeholder="Tất cả tài khoản (toàn bộ sổ)"
            searchPlaceholder="Tìm số hiệu / tên tài khoản…"
            emptyText="Không thấy tài khoản."
            allowCreate={false}
            createForm={() => <AccountFormDialog onSaved={() => {}} />}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Từ ngày</label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Đến ngày</label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        </div>
        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X className="size-4" /> Xóa lọc
          </Button>
        )}
        <Button variant="outline" size="icon" onClick={() => void query.refetch()} aria-label="Tải lại" className="ml-auto">
          <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} />
        </Button>
      </div>

      {/* Chip TK đang xem + mode */}
      {single && account && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-accent/40 px-3 py-2 text-sm">
          <FileText className="size-4 text-primary" />
          <span>
            Sổ cái tài khoản{" "}
            <b className="tabular-nums text-primary">{account.account_number ?? account.account_code}</b> — {account.account_name}
          </span>
        </div>
      )}

      <StateBlock
        state={state}
        loadingVariant="table"
        errorMessage={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        emptyTitle="Chưa có phát sinh"
        emptyDescription={
          single
            ? "Tài khoản này chưa có phát sinh trong khoảng thời gian đã chọn."
            : "Chưa có chứng từ nào được ghi sổ. Ghi sổ chứng từ để lên sổ cái."
        }
        onClearFilter={clearFilters}
      >
        {isMobile ? (
          <div className="space-y-2">
            {single && (
              <Card className="flex items-center justify-between bg-muted/40 p-3 text-sm">
                <span className="font-medium">Số dư đầu kỳ</span>
                <SignedMoney value={data?.opening ?? 0} className="font-semibold" />
              </Card>
            )}
            {items.map((it, i) => (
              <Card key={`${it.voucher_no ?? "x"}-${i}`} className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold tabular-nums text-primary">{it.voucher_no ?? "—"}</span>
                    <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">{formatDateVN(it.posting_date)}</div>
                  </div>
                  {!single && (
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{it.account_code}</span>
                  )}
                </div>
                <div className="mt-1 line-clamp-2 text-sm">{it.description || <span className="text-muted-foreground">—</span>}</div>
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    Nợ <b className="tabular-nums text-foreground">{it.debit ? formatMoney(it.debit) : "·"}</b>
                    {"  ·  "}Có <b className="tabular-nums text-foreground">{it.credit ? formatMoney(it.credit) : "·"}</b>
                  </span>
                  {single && it.balance !== undefined && <SignedMoney value={it.balance} className="font-medium" />}
                </div>
              </Card>
            ))}
            <Card className="flex flex-col gap-1 bg-muted/40 p-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium">Tổng phát sinh</span>
                <span className="tabular-nums">
                  Nợ {formatMoney(data?.sumDebit ?? 0)} · Có {formatMoney(data?.sumCredit ?? 0)}
                </span>
              </div>
              {single && (
                <div className="flex items-center justify-between">
                  <span className="font-medium">Số dư cuối kỳ</span>
                  <SignedMoney value={data?.closing ?? 0} className="font-semibold" />
                </div>
              )}
            </Card>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="w-28">Ngày</TableHead>
                  <TableHead className="w-32">Số phiếu</TableHead>
                  {!single && <TableHead className="w-40">Tài khoản</TableHead>}
                  <TableHead>Diễn giải</TableHead>
                  <TableHead className="text-right">Nợ</TableHead>
                  <TableHead className="text-right">Có</TableHead>
                  {single && <TableHead className="text-right">Số dư</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Số dư đầu kỳ (chỉ khi xem 1 TK) */}
                {single && (
                  <TableRow className="bg-muted/30">
                    <TableCell colSpan={3} className="font-medium italic text-muted-foreground">
                      Số dư đầu kỳ
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground/50">·</TableCell>
                    <TableCell className="text-right text-muted-foreground/50">·</TableCell>
                    <TableCell className="text-right">
                      <SignedMoney value={data?.opening ?? 0} className="font-semibold" />
                    </TableCell>
                  </TableRow>
                )}

                {items.map((it, i) => (
                  <TableRow key={`${it.voucher_no ?? "x"}-${i}`}>
                    <TableCell className="tabular-nums">{formatDateVN(it.posting_date)}</TableCell>
                    <TableCell className="font-medium tabular-nums text-primary">{it.voucher_no ?? "—"}</TableCell>
                    {!single && (
                      <TableCell>
                        <span className="tabular-nums font-medium text-primary">{it.account_code}</span>
                        <span className="ml-1 text-xs text-muted-foreground">{it.account_name}</span>
                      </TableCell>
                    )}
                    <TableCell className="max-w-[26rem]">
                      <span className="line-clamp-1">{it.description || <span className="text-muted-foreground">—</span>}</span>
                    </TableCell>
                    <TableCell className="text-right"><AmountCell value={it.debit} /></TableCell>
                    <TableCell className="text-right"><AmountCell value={it.credit} /></TableCell>
                    {single && (
                      <TableCell className="text-right">
                        <SignedMoney value={it.balance} />
                      </TableCell>
                    )}
                  </TableRow>
                ))}

                {/* Tổng phát sinh + số dư cuối kỳ */}
                <TableRow className="border-t-2 border-border bg-muted/40 font-semibold">
                  <TableCell colSpan={single ? 3 : 4}>Cộng phát sinh</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(data?.sumDebit ?? 0)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(data?.sumCredit ?? 0)}</TableCell>
                  {single && (
                    <TableCell className="text-right">
                      <SignedMoney value={data?.closing ?? 0} className="font-semibold" />
                    </TableCell>
                  )}
                </TableRow>
                {single && (
                  <TableRow className="bg-primary/5 font-semibold">
                    <TableCell colSpan={5} className="italic">Số dư cuối kỳ</TableCell>
                    <TableCell className="text-right">
                      <SignedMoney value={data?.closing ?? 0} className="font-semibold" />
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}

        <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <BookOpen className="size-3.5" />
          {items.length} dòng phát sinh
          {single ? " · sổ cái 1 tài khoản (có số dư luỹ kế)" : " · toàn bộ sổ (chọn 1 TK để xem số dư luỹ kế)"}
        </div>
      </StateBlock>
    </div>
  );
}
