import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Landmark, RefreshCw, Lock } from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatMoney, formatDateVN, todayIso } from "@/shared/format";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock } from "@/components/kit/StateBlock";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/* ===========================================================================
 * Ngân hàng (doc 44 §E). Core = số dư TK 112 (E.1) + bảng chứng từ tiền gửi (E.2,
 * suy từ GL 112). Đối chiếu ngân hàng (E.3) = design-ref → khung disable trung thực.
 * ========================================================================= */

type TbRow = { account_id: string; account_number: string | null; account_name: string; closing_debit: number; closing_credit: number };
type TbResp = { rows: TbRow[] };
type GlItem = {
  id: string; voucher_no: string; posting_date: string; account_number: string | null;
  party_id: string | null; description: string | null; debit: number; credit: number;
};
type GlResp = { items: GlItem[] };

export default function BankPage() {
  const currentId = useCompanyStore((s) => s.currentId);
  const asOf = todayIso();

  const tbQuery = useQuery({
    queryKey: ["bank-balances", currentId, asOf],
    enabled: !!currentId,
    queryFn: () => api.get<TbResp>("/trial-balance", { as_of: asOf, include_zero: "true" }),
  });
  const glQuery = useQuery({
    queryKey: ["bank-gl", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<GlResp>("/gl", { limit: 300 }),
  });

  // Số dư từng TK ngân hàng 112* (dư Nợ = closing_debit).
  const bankAccounts = useMemo(
    () => (tbQuery.data?.rows ?? []).filter((r) => (r.account_number ?? "").startsWith("112")),
    [tbQuery.data],
  );
  // Chứng từ chạm TK 112 (suy từ GL, đọc số hiệu qua join của endpoint /gl).
  const bankGl = useMemo(
    () => (glQuery.data?.items ?? []).filter((g) => (g.account_number ?? "").startsWith("112")),
    [glQuery.data],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Ngân hàng"
        subtitle="Số dư tài khoản 112 + chứng từ tiền gửi (doc 44 §E)"
        icon={<Landmark />}
      />

      {/* E.1 — Thẻ số dư tài khoản ngân hàng */}
      {tbQuery.isError ? (
        <StateBlock state="error" errorMessage="Không tải được số dư ngân hàng." onRetry={() => void tbQuery.refetch()} />
      ) : tbQuery.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
      ) : bankAccounts.length === 0 ? (
        <StateBlock
          state="empty-new"
          createIcon={<Landmark />}
          emptyTitle="Chưa có tài khoản ngân hàng"
          emptyDescription="Thêm tài khoản chi tiết 112 trong Danh mục → Hệ thống tài khoản."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {bankAccounts.map((a) => (
            <Card key={a.account_id} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{a.account_name}</span>
                <Badge variant="secondary" className="tabular-nums">{a.account_number}</Badge>
              </div>
              <div className="mt-2 text-xl font-semibold tabular-nums text-primary">{formatMoney(a.closing_debit)} đ</div>
              <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                đến {formatDateVN(asOf)} · sổ TK 112
                <button type="button" className="ml-auto rounded p-1 hover:bg-accent" onClick={() => void tbQuery.refetch()}>
                  <RefreshCw className="size-3.5" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* E.2 — Bảng chứng từ tiền gửi (suy từ GL 112) */}
      <Card className="p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-base font-semibold">Chứng từ tiền gửi (112)</h2>
          <span className="text-xs text-muted-foreground">{bankGl.length} phát sinh gần đây</span>
        </div>
        {glQuery.isLoading ? (
          <div className="p-4"><Skeleton className="h-40 w-full" /></div>
        ) : bankGl.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Chưa có phát sinh trên tài khoản 112.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead>Số CT</TableHead>
                  <TableHead>Ngày</TableHead>
                  <TableHead>TK</TableHead>
                  <TableHead>Diễn giải</TableHead>
                  <TableHead className="text-right">Thu</TableHead>
                  <TableHead className="text-right">Chi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bankGl.map((g) => (
                  <TableRow key={g.id}>
                    <TableCell className="font-medium text-primary">{g.voucher_no}</TableCell>
                    <TableCell>{formatDateVN(g.posting_date)}</TableCell>
                    <TableCell className="tabular-nums">{g.account_number}</TableCell>
                    <TableCell className="max-w-[280px] truncate">{g.description}</TableCell>
                    <TableCell className="text-right tabular-nums text-success">{g.debit ? formatMoney(g.debit) : ""}</TableCell>
                    <TableCell className="text-right tabular-nums">{g.credit ? formatMoney(g.credit) : ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      {/* E.3 — Đối chiếu ngân hàng (design-ref, phase sau) */}
      <Card className="flex items-center gap-3 border-dashed p-4 text-sm text-muted-foreground">
        <Lock className="size-4 shrink-0" />
        <span><b className="text-foreground">Đối chiếu ngân hàng</b> (mẫu I–VI) — sắp có ở phase sau, cần dữ liệu sao kê.</span>
      </Card>
    </div>
  );
}
