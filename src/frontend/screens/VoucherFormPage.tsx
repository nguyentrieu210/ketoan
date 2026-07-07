import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Save, BookCheck, Lock, Loader2, Info } from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  formatMoney, formatDateVN, todayIso, amountInWordsVN,
  voucherStatusLabel, voucherStatusTone, voucherErrorMessage, VOUCHER_TYPE_OPTIONS,
} from "@/shared/format";
import { isEditable, type VoucherDetailResponse, type VoucherHeader, type VoucherWritePayload } from "@/shared/vouchers";
import { cn } from "@/lib/utils";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import {
  JournalGrid, sumJournal, emptyLine, type JournalLine, type AccountOption,
} from "@/components/kit/JournalGrid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type AccountsResponse = { items: AccountOption[] };

function StatusBadge({ status }: { status: string }) {
  return (
    <Badge className={cn("gap-1.5 border-transparent font-medium", voucherStatusTone(status))}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      <span className={cn(status === "cancelled" && "line-through")}>{voucherStatusLabel(status)}</span>
    </Badge>
  );
}

/** Dòng server → dòng grid (key ổn định theo id server). */
function lineFromServer(l: { id: string; account_id: string; debit: number; credit: number; description: string | null }): JournalLine {
  return { key: `srv_${l.id}`, account_id: l.account_id, debit: l.debit, credit: l.credit, description: l.description ?? "" };
}

/**
 * Form lập / xem chứng từ (doc 44 §D.5–D.8): header + JournalGrid Nợ/Có + footer
 * tổng/chênh lệch/bằng chữ + Lưu nháp / Ghi sổ. Chỉ sửa khi còn nháp.
 */
export default function VoucherFormPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const [searchParams] = useSearchParams();

  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);
  const canPost = can(perms, "Voucher", "post");
  const canSave = can(perms, "Voucher", isNew ? "create" : "update");

  // ---- Trạng thái form ----
  const typeFromQuery = searchParams.get("type");
  const [voucherType, setVoucherType] = useState<string>(
    typeFromQuery && VOUCHER_TYPE_OPTIONS.some((t) => t.value === typeFromQuery) ? typeFromQuery : "RV",
  );
  const [voucherDate, setVoucherDate] = useState<string>(todayIso());
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<JournalLine[]>(() => [emptyLine(), emptyLine()]);
  const [status, setStatus] = useState<string>("draft");
  const [voucherNo, setVoucherNo] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(id ?? null);
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [posting, setPosting] = useState(false);

  // ---- Tài khoản chọn được (is_group=0, active) cho picker ----
  const accountsQuery = useQuery({
    queryKey: ["accounts", "postable", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<AccountsResponse>("/accounts", { is_group: "0", status: "active" }),
  });
  const accounts = accountsQuery.data?.items ?? [];

  // ---- Chi tiết (khi sửa/xem) ----
  const detailQuery = useQuery({
    queryKey: ["voucher", id],
    enabled: !!id && !!currentId,
    queryFn: () => api.get<VoucherDetailResponse>(`/vouchers/${id}`),
  });

  // Nạp 1 lần cho mỗi id (không đè khi user đang sửa / sau khi ghi sổ).
  useEffect(() => {
    if (!id) return;
    const d = detailQuery.data;
    if (!d || hydratedId === id) return;
    setVoucherType(d.item.voucher_type);
    setVoucherDate(d.item.posting_date.slice(0, 10));
    setDescription(d.item.remarks ?? "");
    setStatus(d.item.status);
    setVoucherNo(d.item.voucher_no);
    setSavedId(d.item.id);
    setLines(d.lines.length ? d.lines.map(lineFromServer) : [emptyLine(), emptyLine()]);
    setHydratedId(id);
  }, [id, detailQuery.data, hydratedId]);

  const sums = useMemo(() => sumJournal(lines), [lines]);
  const readonly = !isEditable(status);

  // ---- Payload gửi backend ----
  function buildPayload(): VoucherWritePayload {
    const payloadLines = lines
      .filter((l) => l.account_id)
      .map((l) => ({ account_id: l.account_id, debit: l.debit, credit: l.credit, description: l.description || null }));
    return { voucher_type: voucherType, voucher_date: voucherDate, description: description.trim() || null, lines: payloadLines };
  }

  /** POST (mới) hoặc PATCH (nháp) → trả id chứng từ. */
  async function ensureSaved(payload: VoucherWritePayload): Promise<string> {
    if (savedId) {
      const res = await api.patch<VoucherDetailResponse>(`/vouchers/${savedId}`, payload);
      return res.item.id;
    }
    const res = await api.post<VoucherDetailResponse>("/vouchers", payload);
    return res.item.id;
  }

  async function onSaveDraft() {
    const payload = buildPayload();
    if (payload.lines.length === 0) { toast.error("Cần ít nhất 1 dòng có chọn tài khoản."); return; }
    setSaving(true);
    try {
      const newId = await ensureSaved(payload);
      setSavedId(newId);
      toast.success("Đã lưu nháp.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
      if (isNew) {
        setHydratedId(newId); // giữ nguyên state hiện tại, tránh nạp đè
        navigate(`/chung-tu/${newId}`, { replace: true });
      } else {
        void qc.invalidateQueries({ queryKey: ["voucher", newId] });
      }
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không lưu được chứng từ."));
    } finally {
      setSaving(false);
    }
  }

  async function onPost() {
    if (!sums.balanced) { toast.error("Chứng từ chưa cân (tổng Nợ phải bằng tổng Có và > 0)."); return; }
    const payload = buildPayload();
    if (payload.lines.length === 0) { toast.error("Cần ít nhất 1 dòng có chọn tài khoản."); return; }
    setPosting(true);
    try {
      const vid = await ensureSaved(payload);
      setSavedId(vid);
      const res = await api.post<{ item: VoucherHeader }>(`/vouchers/${vid}/post`);
      toast.success(`Đã ghi sổ chứng từ ${res.item.voucher_no ?? ""}.`);
      setStatus(res.item.status);
      setVoucherNo(res.item.voucher_no);
      setHydratedId(vid);
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
      void qc.invalidateQueries({ queryKey: ["voucher", vid] });
      if (isNew) navigate(`/chung-tu/${vid}`, { replace: true });
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không ghi sổ được chứng từ."));
    } finally {
      setPosting(false);
    }
  }

  // ---- Trạng thái tải (khi sửa) ----
  const loadState: ViewState | null = id
    ? detailQuery.isLoading && hydratedId !== id
      ? "loading"
      : detailQuery.isError
        ? "error"
        : null
    : null;

  const busy = saving || posting;

  const header = (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" onClick={() => navigate("/chung-tu")} aria-label="Quay lại danh sách">
          <ArrowLeft className="size-4" />
        </Button>
        <div>
          <div className="text-xs text-muted-foreground">Chứng từ /{isNew ? " Tạo mới" : " Chi tiết"}</div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            {voucherNo ?? (isNew ? "Chứng từ mới" : "(nháp)")}
            {status === "posted" && <Lock className="size-4 text-locked" />}
          </h1>
        </div>
      </div>
      <StatusBadge status={status} />
    </div>
  );

  return (
    <div className="space-y-4 pb-40 lg:pb-28">
      {header}

      {/* Banner readonly */}
      {readonly && (
        <div className={cn(
          "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
          status === "posted" ? "border-locked/30 bg-locked/10 text-locked"
            : status === "cancelled" ? "border-danger/30 bg-danger/10 text-danger"
              : "border-warning/30 bg-warning/10 text-warning",
        )}>
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>
            {status === "posted" && "Chứng từ đã ghi sổ — chỉ xem. Muốn sửa hãy hủy (sinh bút toán đảo) rồi lập lại."}
            {status === "cancelled" && "Chứng từ đã hủy — chỉ xem."}
            {status === "pending_approval" && "Chứng từ đang chờ duyệt — chỉ xem (duyệt đa cấp làm ở phase sau)."}
            {status === "approved" && "Chứng từ đã duyệt — chỉ xem, chờ ghi sổ (phase sau)."}
          </span>
        </div>
      )}

      {loadState ? (
        <StateBlock
          state={loadState}
          loadingVariant="table"
          errorMessage={detailQuery.error instanceof Error ? detailQuery.error.message : undefined}
          onRetry={() => void detailQuery.refetch()}
        />
      ) : (
        <>
          {/* Header 2 card (doc 44 §D.6) */}
          <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
            <Card className="space-y-3 p-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Loại chứng từ</label>
                <Select value={voucherType} onValueChange={setVoucherType} disabled={readonly}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {VOUCHER_TYPE_OPTIONS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Diễn giải</label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={readonly}
                  placeholder="Nội dung chứng từ…"
                  rows={2}
                />
              </div>
            </Card>

            <Card className="space-y-3 p-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Ngày hạch toán</label>
                <Input type="date" value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} disabled={readonly} />
                {readonly && <p className="text-xs text-muted-foreground">{formatDateVN(voucherDate)}</p>}
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Số phiếu</label>
                <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm">
                  <span className="tabular-nums font-medium">{voucherNo ?? "Cấp tự động khi ghi sổ"}</span>
                </div>
              </div>
            </Card>
          </div>

          {/* Lưới hạch toán Nợ/Có (doc 44 §D.7) */}
          <Card className="space-y-3 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Hạch toán</h2>
              <span className="text-xs text-muted-foreground">Mỗi dòng chỉ ghi Nợ hoặc Có</span>
            </div>
            <JournalGrid
              lines={lines}
              onChange={setLines}
              accounts={accounts}
              accountsLoading={accountsQuery.isLoading}
              disabled={readonly}
              mobile={isMobile}
            />
          </Card>

          <p className="text-xs text-muted-foreground">Đính kèm tệp chứng từ sẽ được bổ sung ở phase sau.</p>
        </>
      )}

      {/* Footer sticky: tổng / chênh lệch / bằng chữ / hành động (doc 44 §D.8) */}
      {!loadState && (
        <div className="fixed inset-x-0 bottom-16 z-20 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
              <span className="text-muted-foreground">Tổng Nợ: <b className="tabular-nums text-foreground">{formatMoney(sums.totalDebit)}</b></span>
              <span className="text-muted-foreground">Tổng Có: <b className="tabular-nums text-foreground">{formatMoney(sums.totalCredit)}</b></span>
              <span className={cn("font-medium", sums.balanced ? "text-success" : "text-danger")}>
                {sums.balanced ? "Cân ✓" : `Chênh lệch: ${formatMoney(sums.diff)}`}
              </span>
              {sums.balanced && (
                <span className="hidden text-xs italic text-muted-foreground md:inline">Bằng chữ: {amountInWordsVN(sums.totalDebit)}</span>
              )}
            </div>
            {!readonly && (
              <div className="flex items-center gap-2">
                <Button variant="outline" disabled={busy || !canSave} onClick={() => void onSaveDraft()}>
                  {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Lưu nháp
                </Button>
                <Button disabled={busy || !sums.balanced || !canPost} onClick={() => void onPost()}>
                  {posting ? <Loader2 className="size-4 animate-spin" /> : <BookCheck className="size-4" />} Ghi sổ
                </Button>
              </div>
            )}
            {readonly && (
              <Button variant="outline" onClick={() => navigate("/chung-tu")}>Về danh sách</Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
