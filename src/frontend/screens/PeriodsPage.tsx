import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CalendarClock, Lock, Unlock, History, Loader2, ShieldAlert, RefreshCw,
  ArrowRight, CalendarDays, X,
} from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatDateVN, todayIso, voucherErrorMessage } from "@/shared/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/* ===========================================================================
 * Kỳ kế toán + Khoá sổ (doc 44 §G.2). Route: /ky-ke-toan.
 * Trái: khoá sổ rolling-date (2-bước inline) + lịch sử. Phải: bảng kỳ tháng/quý.
 * ========================================================================= */

type Period = {
  id: string;
  period_type: string; // month | quarter | year
  period_no: number;
  start_date: string;
  end_date: string;
  status: string; // open | closed
};

type ClosingLog = {
  action: string; // close | open
  date: string | null;
  reason: string | null;
  created_at: string;
};

type BooksClosing = {
  closed_until_date: string | null;
  log: ClosingLog[];
};

const PERIOD_TYPE_LABELS: Record<string, string> = {
  month: "Tháng",
  quarter: "Quý",
  year: "Năm",
};

function periodLabel(p: Period): string {
  const t = PERIOD_TYPE_LABELS[p.period_type] ?? p.period_type;
  return `${t} ${p.period_no}`;
}

/** Thông điệp lỗi tiếng Việt riêng cho khoá sổ / kỳ (mở rộng voucherErrorMessage). */
const CLOSING_ERRORS: Record<string, string> = {
  CLOSING_DATE_BACKWARD: "Ngày khoá mới phải sau ngày đang khoá (chỉ được dời tiến).",
  CLOSING_DATE_REQUIRED: "Vui lòng chọn ngày khoá sổ.",
  PERIOD_NOT_OPEN: "Kỳ này không ở trạng thái mở.",
  PERIOD_NOT_CLOSED: "Kỳ này chưa đóng nên không cần mở.",
};
function closingErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code ?? "");
    if (CLOSING_ERRORS[code]) return CLOSING_ERRORS[code];
  }
  return voucherErrorMessage(err, fallback);
}

/** Pill trạng thái kỳ (open = đang mở xanh · closed = đã khoá tím). */
function PeriodStatus({ status }: { status: string }) {
  const closed = status === "closed";
  return (
    <Badge className={cn("gap-1.5 border-transparent font-medium", closed ? "bg-locked/15 text-locked" : "bg-success/12 text-success")}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {closed ? "Đã khoá" : "Đang mở"}
    </Badge>
  );
}

/** Badge hành động trong lịch sử log. */
function LogActionBadge({ action }: { action: string }) {
  const isClose = action === "close";
  return (
    <Badge className={cn("gap-1 border-transparent font-medium", isClose ? "bg-locked/15 text-locked" : "bg-warning/15 text-warning")}>
      {isClose ? <Lock className="size-3" /> : <Unlock className="size-3" />}
      {isClose ? "Khoá sổ" : "Mở khoá"}
    </Badge>
  );
}

export default function PeriodsPage() {
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);

  // ---- Khoá sổ rolling-date ----
  const [lockDate, setLockDate] = useState<string>(todayIso());
  const [confirmLock, setConfirmLock] = useState(false);
  const [confirmUnlock, setConfirmUnlock] = useState(false);
  const [unlockReason, setUnlockReason] = useState("");
  const [closingBusy, setClosingBusy] = useState(false);

  // ---- Mở kỳ (bắt buộc lý do qua Dialog) ----
  const [openTarget, setOpenTarget] = useState<Period | null>(null);
  const [openReason, setOpenReason] = useState("");
  const [periodBusyId, setPeriodBusyId] = useState<string | null>(null);

  const closingQuery = useQuery({
    queryKey: ["books-closing", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<BooksClosing>("/books-closing"),
  });

  const periodsQuery = useQuery({
    queryKey: ["periods", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<{ items: Period[] }>("/periods"),
  });

  const closing = closingQuery.data;
  const periods = periodsQuery.data?.items ?? [];
  const log = closing?.log ?? [];

  function refreshClosing() {
    void qc.invalidateQueries({ queryKey: ["books-closing", currentId] });
  }
  function refreshPeriods() {
    void qc.invalidateQueries({ queryKey: ["periods", currentId] });
  }

  // ---- Hành động khoá / mở sổ ----
  async function doLock() {
    if (!lockDate) { toast.error("Vui lòng chọn ngày khoá sổ."); return; }
    setClosingBusy(true);
    try {
      await api.post("/books-closing/close", { closed_until_date: lockDate });
      toast.success(`Đã khoá sổ đến ${formatDateVN(lockDate)}.`);
      setConfirmLock(false);
      refreshClosing();
    } catch (e) {
      toast.error(closingErrorMessage(e, "Không khoá sổ được."));
    } finally {
      setClosingBusy(false);
    }
  }

  async function doUnlock() {
    if (!unlockReason.trim()) { toast.error("Vui lòng nhập lý do mở khoá."); return; }
    setClosingBusy(true);
    try {
      await api.post("/books-closing/open", { reason: unlockReason.trim() });
      toast.success("Đã mở khoá sổ.");
      setConfirmUnlock(false);
      setUnlockReason("");
      refreshClosing();
    } catch (e) {
      toast.error(closingErrorMessage(e, "Không mở khoá được."));
    } finally {
      setClosingBusy(false);
    }
  }

  // ---- Đóng / mở kỳ ----
  async function doClosePeriod(p: Period) {
    setPeriodBusyId(p.id);
    try {
      await api.post(`/periods/${p.id}/close`);
      toast.success(`Đã đóng ${periodLabel(p)}.`);
      refreshPeriods();
    } catch (e) {
      toast.error(closingErrorMessage(e, "Không đóng kỳ được."));
    } finally {
      setPeriodBusyId(null);
    }
  }

  async function doOpenPeriod() {
    if (!openTarget) return;
    if (!openReason.trim()) { toast.error("Vui lòng nhập lý do mở kỳ."); return; }
    setPeriodBusyId(openTarget.id);
    try {
      await api.post(`/periods/${openTarget.id}/open`, { reason: openReason.trim() });
      toast.success(`Đã mở lại ${periodLabel(openTarget)}.`);
      setOpenTarget(null);
      setOpenReason("");
      refreshPeriods();
    } catch (e) {
      toast.error(closingErrorMessage(e, "Không mở kỳ được."));
    } finally {
      setPeriodBusyId(null);
    }
  }

  // Trạng thái bảng kỳ (phải).
  const periodsState: ViewState = !currentId
    ? "loading"
    : periodsQuery.isLoading
      ? "loading"
      : periodsQuery.isError
        ? "error"
        : periods.length === 0
          ? "empty-new"
          : "success";

  const closedUntil = closing?.closed_until_date ?? null;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Kỳ kế toán & Khoá sổ"
        subtitle="Khoá sổ theo ngày, đóng/mở kỳ tháng-quý (doc 44 §G.2)"
        icon={<CalendarClock />}
        actions={
          <Button
            variant="outline"
            size="icon"
            aria-label="Tải lại"
            onClick={() => { refreshClosing(); refreshPeriods(); }}
          >
            <RefreshCw className={cn("size-4", (closingQuery.isFetching || periodsQuery.isFetching) && "animate-spin")} />
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        {/* ================= TRÁI: khoá sổ + lịch sử ================= */}
        <div className="space-y-4">
          {/* (a) Card khoá sổ rolling-date */}
          <Card className="space-y-4 p-4">
            <div className="flex items-center gap-2">
              <span className="grid size-9 place-items-center rounded-lg bg-locked/15 text-locked" aria-hidden>
                <Lock className="size-4" />
              </span>
              <div>
                <h2 className="text-base font-semibold leading-tight">Khoá sổ đến ngày</h2>
                <p className="text-xs text-muted-foreground">Chặn ghi sổ / sửa / hủy chứng từ có ngày ≤ ngày khoá.</p>
              </div>
            </div>

            {/* Cảnh báo quyền */}
            <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" />
              <span>Chỉ Kế toán trưởng mới được khoá / mở sổ. Ngày khoá chỉ dời tiến, không lùi.</span>
            </div>

            {closingQuery.isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : closingQuery.isError ? (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
                Không tải được trạng thái khoá sổ.
                <Button variant="ghost" size="sm" className="ml-2 h-7 text-danger" onClick={refreshClosing}>Thử lại</Button>
              </div>
            ) : (
              <>
                {/* Timeline: đang khoá → ngày khoá mới */}
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-sm">
                  <div className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-locked" aria-hidden />
                    <span className="text-muted-foreground">Đang khoá đến</span>
                    <span className="font-semibold tabular-nums">
                      {closedUntil ? formatDateVN(closedUntil) : "Chưa khoá sổ"}
                    </span>
                  </div>
                  <ArrowRight className="size-4 text-muted-foreground" />
                  <div className="flex items-center gap-1.5">
                    <CalendarDays className="size-4 text-primary" />
                    <span className="text-muted-foreground">Ngày khoá mới</span>
                    <span className="font-semibold tabular-nums text-primary">{formatDateVN(lockDate)}</span>
                  </div>
                </div>

                {/* Chọn ngày khoá */}
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Chọn ngày khoá sổ</label>
                  <Input
                    type="date"
                    value={lockDate}
                    min={closedUntil ? closedUntil.slice(0, 10) : undefined}
                    onChange={(e) => setLockDate(e.target.value)}
                    disabled={closingBusy}
                  />
                </div>

                {/* Hàng nút hành động */}
                {!confirmLock && !confirmUnlock && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="destructive" onClick={() => setConfirmLock(true)} disabled={closingBusy || !lockDate}>
                      <Lock className="size-4" /> Khoá sổ đến {formatDateVN(lockDate)}
                    </Button>
                    <Button variant="outline" onClick={() => { setConfirmUnlock(true); setUnlockReason(""); }} disabled={closingBusy || !closedUntil}>
                      <Unlock className="size-4" /> Bỏ khoá…
                    </Button>
                  </div>
                )}

                {/* Dải xác nhận 2 bước — KHOÁ */}
                {confirmLock && (
                  <div className="space-y-2 rounded-lg border border-danger/40 bg-danger/5 p-3">
                    <p className="text-sm">
                      Xác nhận <b>khoá sổ đến {formatDateVN(lockDate)}</b>? Sau khi khoá, mọi chứng từ có ngày hạch toán ≤ ngày này sẽ không thể sửa / ghi sổ / hủy.
                    </p>
                    <div className="flex items-center gap-2">
                      <Button variant="destructive" size="sm" onClick={() => void doLock()} disabled={closingBusy}>
                        {closingBusy ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />} Xác nhận khoá
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirmLock(false)} disabled={closingBusy}>
                        <X className="size-4" /> Huỷ
                      </Button>
                    </div>
                  </div>
                )}

                {/* Dải xác nhận 2 bước — MỞ KHOÁ (bắt buộc lý do) */}
                {confirmUnlock && (
                  <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/5 p-3">
                    <p className="text-sm">Bỏ khoá sổ (hiện đang khoá đến <b>{formatDateVN(closedUntil)}</b>). Bắt buộc nhập lý do để ghi vào lịch sử.</p>
                    <Input
                      value={unlockReason}
                      onChange={(e) => setUnlockReason(e.target.value)}
                      placeholder="Lý do mở khoá sổ…"
                      autoFocus
                      disabled={closingBusy}
                    />
                    <div className="flex items-center gap-2">
                      <Button variant="destructive" size="sm" onClick={() => void doUnlock()} disabled={closingBusy || !unlockReason.trim()}>
                        {closingBusy ? <Loader2 className="size-4 animate-spin" /> : <Unlock className="size-4" />} Xác nhận mở khoá
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => { setConfirmUnlock(false); setUnlockReason(""); }} disabled={closingBusy}>
                        <X className="size-4" /> Huỷ
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>

          {/* (b) Card lịch sử khoá sổ */}
          <Card className="space-y-3 p-4">
            <div className="flex items-center gap-2">
              <History className="size-4 text-muted-foreground" />
              <h2 className="text-base font-semibold">Lịch sử khoá sổ</h2>
            </div>
            {closingQuery.isLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
              </div>
            ) : log.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Chưa có thao tác khoá / mở sổ nào.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead>Thời điểm</TableHead>
                      <TableHead>Hành động</TableHead>
                      <TableHead>Khoá đến</TableHead>
                      <TableHead>Lý do</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {log.map((l, i) => (
                      <TableRow key={i}>
                        <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{formatDateVN(l.created_at)}</TableCell>
                        <TableCell><LogActionBadge action={l.action} /></TableCell>
                        <TableCell className="tabular-nums">{formatDateVN(l.date)}</TableCell>
                        <TableCell className="max-w-[14rem] truncate">{l.reason || <span className="text-muted-foreground">—</span>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
        </div>

        {/* ================= PHẢI: bảng kỳ tháng / quý ================= */}
        <Card className="space-y-3 p-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="size-4 text-muted-foreground" />
            <h2 className="text-base font-semibold">Kỳ kế toán</h2>
          </div>
          <p className="text-xs text-muted-foreground">Đóng kỳ để chốt số liệu; mở lại kỳ bắt buộc nhập lý do.</p>

          <StateBlock
            state={periodsState}
            loadingVariant="table"
            errorMessage={periodsQuery.error instanceof Error ? periodsQuery.error.message : undefined}
            onRetry={refreshPeriods}
            emptyTitle="Chưa có kỳ kế toán"
            emptyDescription="Niên độ hiện tại chưa sinh kỳ tháng / quý nào."
          >
            {isMobile ? (
              <div className="space-y-2">
                {periods.map((p) => (
                  <Card key={p.id} className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold">{periodLabel(p)}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                          {formatDateVN(p.start_date)} – {formatDateVN(p.end_date)}
                        </div>
                      </div>
                      <PeriodStatus status={p.status} />
                    </div>
                    <div className="mt-2 flex justify-end">
                      {p.status === "open" ? (
                        <Button variant="outline" size="sm" disabled={periodBusyId === p.id} onClick={() => void doClosePeriod(p)}>
                          {periodBusyId === p.id ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />} Đóng kỳ
                        </Button>
                      ) : (
                        <Button variant="ghost" size="sm" className="text-warning" disabled={periodBusyId === p.id} onClick={() => { setOpenTarget(p); setOpenReason(""); }}>
                          <Unlock className="size-4" /> Mở kỳ
                        </Button>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead>Kỳ</TableHead>
                      <TableHead>Từ ngày</TableHead>
                      <TableHead>Đến ngày</TableHead>
                      <TableHead>Trạng thái</TableHead>
                      <TableHead className="text-right">Hành động</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {periods.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium">{periodLabel(p)}</TableCell>
                        <TableCell className="tabular-nums">{formatDateVN(p.start_date)}</TableCell>
                        <TableCell className="tabular-nums">{formatDateVN(p.end_date)}</TableCell>
                        <TableCell><PeriodStatus status={p.status} /></TableCell>
                        <TableCell className="text-right">
                          {p.status === "open" ? (
                            <Button variant="outline" size="sm" disabled={periodBusyId === p.id} onClick={() => void doClosePeriod(p)}>
                              {periodBusyId === p.id ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />} Đóng kỳ
                            </Button>
                          ) : (
                            <Button variant="ghost" size="sm" className="text-warning" disabled={periodBusyId === p.id} onClick={() => { setOpenTarget(p); setOpenReason(""); }}>
                              <Unlock className="size-4" /> Mở kỳ
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </StateBlock>
        </Card>
      </div>

      {/* Dialog mở lại kỳ (bắt buộc lý do) */}
      <Dialog open={!!openTarget} onOpenChange={(o) => { if (!o) { setOpenTarget(null); setOpenReason(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mở lại {openTarget ? periodLabel(openTarget) : "kỳ"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Mở lại kỳ cho phép hạch toán tiếp vào kỳ đã đóng. Vui lòng nhập lý do để lưu vào nhật ký.
            </p>
            <Textarea
              value={openReason}
              onChange={(e) => setOpenReason(e.target.value)}
              placeholder="Lý do mở lại kỳ…"
              rows={3}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setOpenTarget(null); setOpenReason(""); }}>Đóng</Button>
            <Button
              disabled={!openReason.trim() || periodBusyId === openTarget?.id}
              onClick={() => void doOpenPeriod()}
            >
              {periodBusyId === openTarget?.id ? <Loader2 className="size-4 animate-spin" /> : <Unlock className="size-4" />} Xác nhận mở kỳ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
