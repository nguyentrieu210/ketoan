import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BookCheck, Loader2, Save, Scale } from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatMoney, todayIso, voucherErrorMessage } from "@/shared/format";
import { cn } from "@/lib/utils";
import {
  JournalGrid, sumJournal, emptyLine, type JournalLine, type AccountOption,
} from "@/components/kit/JournalGrid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";

type AccountsResponse = { items: AccountOption[] };

export type OpeningManualModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gọi sau khi lưu/ghi sổ thành công → nơi gọi invalidate ["opening-status"] + đóng. */
  onSaved: () => void;
};

/**
 * Modal Nhập tay số dư đầu kỳ (doc 44 §H.1) — Ngày mở sổ + Diễn giải + `<JournalGrid>`
 * (tái dùng nguyên trạng: TK | Nợ | Có | Diễn giải | xóa). Tổng Nợ/Có/lệch realtime.
 * Footer: Đóng | Cất (nháp) POST /opening post:false | Cất & Ghi sổ POST /opening post:true.
 */
export function OpeningManualModal({ open, onOpenChange, onSaved }: OpeningManualModalProps) {
  const currentId = useCompanyStore((s) => s.currentId);
  const isMobile = useIsMobile();

  const [obDate, setObDate] = useState<string>(todayIso());
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<JournalLine[]>(() => [emptyLine(), emptyLine()]);
  /** null = rảnh · "draft"/"post" = đang gửi (khóa nút + không cho đóng modal). */
  const [busy, setBusy] = useState<null | "draft" | "post">(null);

  // TK chọn được (is_group=0, active) — seed cho picker trong lưới; chỉ tải khi mở.
  const accountsQuery = useQuery({
    queryKey: ["accounts", "postable", currentId],
    enabled: open && !!currentId,
    queryFn: () => api.get<AccountsResponse>("/accounts", { is_group: "0", status: "active" }),
  });
  const accounts = accountsQuery.data?.items ?? [];

  const sums = useMemo(() => sumJournal(lines), [lines]);

  function reset() {
    setLines([emptyLine(), emptyLine()]);
    setRemarks("");
    setObDate(todayIso());
  }

  async function submit(post: boolean) {
    const payloadLines = lines
      .filter((l) => l.account_id)
      .map((l) => ({
        account_id: l.account_id, debit: l.debit, credit: l.credit,
        party_type: l.party_type || undefined, party_id: l.party_id || undefined,
        description: l.description || undefined,
      }));
    if (payloadLines.length === 0) {
      toast.error("Cần ít nhất 1 dòng có chọn tài khoản.");
      return;
    }
    if (post && !sums.balanced) {
      toast.error("Số dư chưa cân (tổng Nợ phải bằng tổng Có và > 0) — không thể ghi sổ.");
      return;
    }
    setBusy(post ? "post" : "draft");
    try {
      await api.post("/opening", {
        opening_date: obDate,
        remarks: remarks.trim() || undefined,
        lines: payloadLines,
        post,
      });
      toast.success(post ? "Đã ghi sổ số dư đầu kỳ." : "Đã lưu nháp số dư đầu kỳ.");
      reset();
      onSaved();
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không lưu được số dư đầu kỳ."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="max-h-[92vh] max-w-[960px] gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nhập tay số dư đầu kỳ</DialogTitle>
          <DialogDescription>
            Mỗi dòng chọn 1 tài khoản chi tiết, nhập số dư ở cột Nợ HOẶC Có. Ghi sổ yêu cầu tổng Nợ = tổng Có.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[200px_1fr]">
          <div className="space-y-1.5">
            <Label htmlFor="ob-manual-date">Ngày mở sổ</Label>
            <Input
              id="ob-manual-date"
              type="date"
              value={obDate}
              onChange={(e) => setObDate(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ob-manual-remarks">Diễn giải</Label>
            <Textarea
              id="ob-manual-remarks"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Vd Số dư đầu kỳ chuyển sổ năm trước"
              className="min-h-9"
              rows={1}
            />
          </div>
        </div>

        <JournalGrid
          lines={lines}
          onChange={setLines}
          accounts={accounts}
          accountsLoading={accountsQuery.isLoading}
          mobile={isMobile}
          disabled={!!busy}
        />

        {/* Tổng Nợ / Có / lệch realtime */}
        <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1 text-sm">
          <span className="text-muted-foreground">
            Nợ: <b className="tabular-nums text-foreground">{formatMoney(sums.totalDebit)}</b>
          </span>
          <span className="text-muted-foreground">
            Có: <b className="tabular-nums text-foreground">{formatMoney(sums.totalCredit)}</b>
          </span>
          <span className={cn("inline-flex items-center gap-1 font-medium", sums.balanced ? "text-success" : "text-danger")}>
            <Scale className="size-4" />
            {sums.balanced
              ? "Cân ✓"
              : sums.totalDebit === 0 && sums.totalCredit === 0
                ? "Chưa nhập"
                : `Lệch ${formatMoney(Math.abs(sums.diff))}`}
          </span>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" disabled={!!busy} onClick={() => onOpenChange(false)}>
            Đóng
          </Button>
          <Button variant="secondary" disabled={!!busy} onClick={() => void submit(false)}>
            {busy === "draft" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Cất (nháp)
          </Button>
          <Button disabled={!!busy || !sums.balanced} onClick={() => void submit(true)}>
            {busy === "post" ? <Loader2 className="size-4 animate-spin" /> : <BookCheck className="size-4" />} Cất &amp; Ghi sổ
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
