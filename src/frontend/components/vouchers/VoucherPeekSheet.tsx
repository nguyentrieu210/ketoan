/**
 * Panel Xem nhanh chứng từ (doc 44 §D.3): Sheet phải ~420px. Header số phiếu +
 * pill trạng thái + icon khoá; banner khoá sổ; meta 2 cột; mini bảng định khoản
 * [Diễn giải | TK Nợ | TK Có | Số tiền] + dòng Tổng tiền; audit + lịch sử duyệt.
 * Footer: cancelled → "Lập bản đảo (reversal)"; else "Mở trang đầy đủ" + In.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Lock, ArrowRight, Printer, Undo2, History, Loader2, Check, X,
} from "lucide-react";
import { api } from "@/lib/apiClient";
import { formatMoney, formatDateVN, todayIso, voucherTypeLabel } from "@/shared/format";
import type { VoucherHeader } from "@/shared/vouchers";
import { cn } from "@/lib/utils";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatusBadge, approvalErrorMessage } from "./voucherHelpers";

/** Dòng định khoản trả từ GET /vouchers/:id (kèm số hiệu/tên TK). */
type PeekLine = {
  account_id: string;
  account_number: string | null;
  account_name: string | null;
  debit: number;
  credit: number;
  party_type: string | null;
  party_id: string | null;
  description: string | null;
  line_no: number;
};

type PeekApproval = {
  level: number;
  approver_role: string;
  approver_user_id: string;
  action: string;
  acted_at: string;
  note: string | null;
};

type PeekDetail = {
  item: VoucherHeader;
  lines: PeekLine[];
  approvals: PeekApproval[];
  attachments: unknown[];
  is_locked: number;
};

function MetaRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm font-medium">{value}</span>
    </div>
  );
}

export function VoucherPeekSheet({
  voucherId, onOpenChange, onOpenFull, onChanged, partyName,
}: {
  voucherId: string | null;
  onOpenChange: (open: boolean) => void;
  onOpenFull: (id: string) => void;
  /** Gọi sau khi lập bản đảo thành công → cha invalidate ["vouchers"]. */
  onChanged: () => void;
  partyName: (id: string | null) => string;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const [reversalOpen, setReversalOpen] = useState(false);
  const [reversalNote, setReversalNote] = useState("");
  const [reversing, setReversing] = useState(false);

  const detailQuery = useQuery({
    queryKey: ["voucher", voucherId],
    enabled: !!voucherId,
    queryFn: () => api.get<PeekDetail>(`/vouchers/${voucherId}`),
  });

  const detail = detailQuery.data;
  const item = detail?.item;
  const locked = detail?.is_locked === 1;
  const total = item ? item.total_debit || item.total_credit || 0 : 0;

  /** Lập bản đảo: tạo voucher REV (đảo Nợ/Có) trỏ về chứng từ gốc rồi ghi sổ. */
  async function doReversal() {
    if (!detail || !item) return;
    setReversing(true);
    let createdId: string | null = null; // theo dõi: đã tạo REV nháp chưa (2 request không nguyên tử)
    try {
      const revLines = detail.lines.map((l) => ({
        account_id: l.account_id,
        debit: l.credit,
        credit: l.debit,
        party_type: l.party_type,
        party_id: l.party_id,
        description: l.description,
      }));
      const created = await api.post<{ item: VoucherHeader }>("/vouchers", {
        voucher_type: "REV",
        posting_date: todayIso(),
        reversed_voucher_id: item.id,
        description: reversalNote.trim()
          ? `Bản đảo ${item.voucher_no ?? ""}: ${reversalNote.trim()}`
          : `Bản đảo chứng từ ${item.voucher_no ?? ""}`,
        lines: revLines,
      });
      createdId = created.item.id;
      await api.post(`/vouchers/${createdId}/post`);
      toast.success("Đã lập và ghi sổ bản đảo (reversal).");
      setReversalOpen(false);
      setReversalNote("");
      onChanged();
      onOpenChange(false);
    } catch (e) {
      if (createdId) {
        // Bản đảo đã TẠO (nháp) nhưng ghi sổ fail (duyệt/khóa kỳ) → báo rõ + refresh để user thấy nháp.
        toast.error(approvalErrorMessage(e, "Đã tạo bản đảo (nháp) nhưng chưa ghi sổ được — xem ở danh sách chứng từ để ghi sổ/gửi duyệt."));
        onChanged();
        setReversalOpen(false);
        onOpenChange(false);
      } else {
        toast.error(approvalErrorMessage(e, "Không lập được bản đảo."));
      }
    } finally {
      setReversing(false);
    }
  }

  return (
    <Sheet open={!!voucherId} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[420px]">
        {/* Header */}
        <SheetHeader className="space-y-0 border-b border-border p-4 pr-12 text-left">
          <div className="flex items-center gap-2">
            {locked && <Lock className="size-4 shrink-0 text-locked" />}
            <SheetTitle className="truncate text-base tabular-nums">
              {item?.voucher_no ?? (item ? "(nháp)" : "Chứng từ")}
            </SheetTitle>
            {item && <StatusBadge status={item.status} />}
          </div>
        </SheetHeader>

        {detailQuery.isLoading ? (
          <div className="grid min-h-40 place-items-center p-6 text-sm text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : detailQuery.isError || !detail || !item ? (
          <div className="space-y-3 p-6 text-center">
            <p className="text-sm text-muted-foreground">
              {detailQuery.error instanceof Error ? detailQuery.error.message : "Không tải được chứng từ."}
            </p>
            <Button variant="outline" size="sm" onClick={() => void detailQuery.refetch()}>Thử lại</Button>
          </div>
        ) : (
          <div className="space-y-4 p-4">
            {/* Banner khoá sổ */}
            {locked && (
              <div className="flex items-start gap-2 rounded-lg border border-locked/30 bg-locked/10 px-3 py-2 text-sm text-locked">
                <Lock className="mt-0.5 size-4 shrink-0" />
                <span>Chứng từ đã khoá sổ (kỳ đóng / rolling-date) — chỉ xem.</span>
              </div>
            )}

            {/* Meta 2 cột */}
            <div className="grid grid-cols-2 gap-3">
              <MetaRow label="Đối tượng" value={partyName(item.party_id)} />
              <MetaRow label="Ngày hạch toán" value={<span className="tabular-nums">{formatDateVN(item.posting_date)}</span>} />
              <MetaRow label="Loại" value={voucherTypeLabel(item.voucher_type)} />
              <MetaRow label="Diễn giải" value={item.remarks || "—"} />
            </div>

            {/* Mini bảng định khoản */}
            <div className="overflow-hidden rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead className="h-8">Diễn giải</TableHead>
                    <TableHead className="h-8">TK Nợ</TableHead>
                    <TableHead className="h-8">TK Có</TableHead>
                    <TableHead className="h-8 text-right">Số tiền</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.lines.map((l) => (
                    <TableRow key={l.line_no}>
                      <TableCell className="max-w-[10rem] truncate text-xs">
                        {l.description || <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-xs font-medium tabular-nums text-primary">
                        {l.debit > 0 ? l.account_number ?? "—" : ""}
                      </TableCell>
                      <TableCell className="text-xs font-medium tabular-nums text-primary">
                        {l.credit > 0 ? l.account_number ?? "—" : ""}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {formatMoney(l.debit || l.credit)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/30">
                    <TableCell className="text-xs font-semibold" colSpan={3}>Tổng tiền</TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums">{formatMoney(total)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>

            {/* Audit + lịch sử duyệt */}
            <div className="space-y-2 text-xs text-muted-foreground">
              <div>
                Tạo bởi {item.created_by || "—"} · {formatDateVN(item.created_at)}
                {item.posted_at ? ` · ghi sổ ${formatDateVN(item.posted_at)}` : ""}
              </div>
              {detail.approvals.length > 0 && (
                <button
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                  onClick={() => setShowHistory((s) => !s)}
                >
                  <History className="size-3.5" /> Lịch sử duyệt ({detail.approvals.length})
                </button>
              )}
              {showHistory && detail.approvals.length > 0 && (
                <ol className="space-y-1.5 border-l border-border pl-3">
                  {detail.approvals.map((a, i) => {
                    const rejected = a.action === "reject";
                    return (
                      <li key={`${a.level}_${a.acted_at}_${i}`} className="flex items-start gap-1.5">
                        <span className={cn("mt-0.5", rejected ? "text-danger" : "text-success")}>
                          {rejected ? <X className="size-3" /> : <Check className="size-3" />}
                        </span>
                        <span>
                          {rejected ? "Từ chối" : `Duyệt cấp ${a.level}`} · {a.approver_role || "—"} · {formatDateVN(a.acted_at)}
                          {a.note ? ` — ${a.note}` : ""}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            {/* Footer hành động */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
              {item.status === "cancelled" ? (
                <Button className="flex-1" onClick={() => setReversalOpen(true)}>
                  <Undo2 className="size-4" /> Lập bản đảo (reversal)
                </Button>
              ) : (
                <Button className="flex-1" variant="outline" onClick={() => onOpenFull(item.id)}>
                  Mở trang đầy đủ <ArrowRight className="size-4" />
                </Button>
              )}
              <Button variant="outline" size="icon" aria-label="In" onClick={() => window.print()}>
                <Printer className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </SheetContent>

      {/* Xác nhận lập bản đảo (kèm lý do) */}
      <AlertDialog open={reversalOpen} onOpenChange={(o) => { if (!o) { setReversalOpen(false); setReversalNote(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Lập bản đảo cho {item?.voucher_no ?? "chứng từ"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Hệ thống tạo chứng từ đảo (REV) với bút toán Nợ/Có hoán đổi và ghi sổ ngay. Nhập lý do (tuỳ chọn).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            value={reversalNote}
            onChange={(e) => setReversalNote(e.target.value)}
            placeholder="Lý do lập bản đảo…"
            rows={3}
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reversing}>Đóng</AlertDialogCancel>
            <AlertDialogAction disabled={reversing} onClick={(e) => { e.preventDefault(); void doReversal(); }}>
              {reversing ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />} Lập &amp; ghi sổ bản đảo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sheet>
  );
}
