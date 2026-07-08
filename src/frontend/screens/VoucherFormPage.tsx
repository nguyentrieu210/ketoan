import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft, Save, BookCheck, Lock, Loader2, Info, Send, Check, X,
  ChevronDown, Paperclip, AlertTriangle,
} from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  formatMoney, formatDateVN, todayIso, amountInWordsVN,
  voucherStatusLabel, voucherStatusTone, voucherErrorMessage, voucherTypeLabel, VOUCHER_TYPE_OPTIONS,
} from "@/shared/format";
import {
  isEditable, type VoucherApproval, type VoucherDetailResponse, type VoucherHeader, type VoucherWritePayload,
} from "@/shared/vouchers";
import { cn } from "@/lib/utils";
import { StateBlock, type ViewState } from "@/components/kit/StateBlock";
import {
  JournalGrid, sumJournal, emptyLine, type JournalLine, type AccountOption,
} from "@/components/kit/JournalGrid";
import { PartyCombobox, type PartyRecord } from "@/components/vouchers/PartyCombobox";
import { ApprovalTimeline } from "@/components/vouchers/ApprovalTimeline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type AccountsResponse = { items: AccountOption[] };

/** Thông điệp tiếng Việt cho lỗi luồng duyệt (bổ sung ngoài format.ts). */
const APPROVAL_ERROR_MESSAGES: Record<string, string> = {
  APPROVAL_REQUIRED: "Chứng từ vượt ngưỡng — cần được duyệt trước khi ghi sổ.",
  NOT_PENDING: "Chứng từ không ở trạng thái chờ duyệt.",
  APPROVAL_ROLE_MISMATCH: "Bạn không phải người duyệt của cấp hiện hành.",
  APPROVAL_RULE_NOT_FOUND: "Không tìm thấy quy tắc duyệt áp dụng.",
  VOUCHER_NOT_DRAFT: "Chỉ gửi duyệt được chứng từ ở trạng thái nháp.",
  VOUCHER_NOT_FOUND: "Không tìm thấy chứng từ.",
};

function approvalErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code ?? "");
    if (APPROVAL_ERROR_MESSAGES[code]) return APPROVAL_ERROR_MESSAGES[code];
  }
  return voucherErrorMessage(err, fallback);
}

function StatusBadge({ status }: { status: string }) {
  return (
    <Badge className={cn("gap-1.5 border-transparent font-medium", voucherStatusTone(status))}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      <span className={cn(status === "cancelled" && "line-through")}>{voucherStatusLabel(status)}</span>
    </Badge>
  );
}

/** Dòng server → dòng grid (key ổn định theo id server; kèm số hiệu + đối tượng). */
function lineFromServer(l: {
  id: string; account_id: string; account_number?: string | null; account_name?: string | null;
  debit: number; credit: number; party_type?: string | null; party_id?: string | null; description: string | null;
}): JournalLine {
  return {
    key: `srv_${l.id}`,
    account_id: l.account_id,
    account_number: l.account_number ?? null,
    account_name: l.account_name ?? null,
    debit: l.debit,
    credit: l.credit,
    party_type: l.party_type ?? null,
    party_id: l.party_id ?? null,
    description: l.description ?? "",
  };
}

/**
 * Form lập / xem chứng từ (doc 44 §D.5–D.9): topbar + 2 header card (đối tượng +
 * ngày/số phiếu) + JournalGrid Nợ/Có (đối tượng theo tiền tố TK) + footer tổng /
 * bằng chữ / split-button Cất. Chỉ sửa khi còn nháp; timeline duyệt đa cấp.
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
  const canSubmit = can(perms, "Voucher", "update"); // gửi duyệt = quyền sửa (khớp backend)
  const canApprove = can(perms, "Voucher", "approve");

  // ---- Loại phiếu khởi tạo: ưu tiên ?type=, rồi ?mode=pt|pc (từ Command Palette) ----
  const typeParam = searchParams.get("type");
  const modeParam = searchParams.get("mode");
  const initialType =
    typeParam && VOUCHER_TYPE_OPTIONS.some((t) => t.value === typeParam) ? typeParam
      : modeParam === "pt" ? "RV"
        : modeParam === "pc" ? "PV"
          : "RV";

  // ---- Trạng thái form ----
  const [voucherType, setVoucherType] = useState<string>(initialType);
  const [voucherDate, setVoucherDate] = useState<string>(todayIso());
  const [documentDate, setDocumentDate] = useState<string>(todayIso()); // ngày chứng từ (hiển thị)
  const [description, setDescription] = useState("");
  const [partyId, setPartyId] = useState<string | null>(null);
  const [pickedParty, setPickedParty] = useState<PartyRecord | null>(null);
  const [lines, setLines] = useState<JournalLine[]>(() => [emptyLine(), emptyLine()]);
  const [status, setStatus] = useState<string>("draft");
  const [voucherNo, setVoucherNo] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(id ?? null);
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [showAccountName, setShowAccountName] = useState(false);
  const [saving, setSaving] = useState(false);
  const [posting, setPosting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveTarget, setLeaveTarget] = useState<string>("/chung-tu");

  // ---- Tài khoản chọn được (is_group=0, active) cho picker ----
  const accountsQuery = useQuery({
    queryKey: ["accounts", "postable", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<AccountsResponse>("/accounts", { is_group: "0", status: "active" }),
  });
  const accounts = useMemo(() => accountsQuery.data?.items ?? [], [accountsQuery.data]);

  // ---- Chi tiết (khi sửa/xem) ----
  const detailQuery = useQuery({
    queryKey: ["voucher", id],
    enabled: !!id && !!currentId,
    queryFn: () => api.get<VoucherDetailResponse>(`/vouchers/${id}`),
  });

  // ---- Chi tiết đối tượng đang chọn (để tự điền Tên / Địa chỉ readonly) ----
  const partyDetailQuery = useQuery({
    queryKey: ["party", partyId, currentId],
    enabled: !!partyId && !!currentId,
    queryFn: () => api.get<{ item: PartyRecord }>(`/parties/${partyId}`).then((r) => r.item),
  });
  const partyRecord: PartyRecord | null =
    pickedParty && pickedParty.id === partyId ? pickedParty : partyDetailQuery.data ?? null;

  const readonly = !isEditable(status);
  const isLocked = !!detailQuery.data?.is_locked;
  const approvals: VoucherApproval[] = detailQuery.data?.approvals ?? [];

  // Nạp 1 lần cho mỗi id (không đè khi user đang sửa / sau khi ghi sổ).
  useEffect(() => {
    if (!id) return;
    const d = detailQuery.data;
    if (!d || hydratedId === id) return;
    setVoucherType(d.item.voucher_type);
    setVoucherDate(d.item.posting_date.slice(0, 10));
    setDocumentDate(d.item.posting_date.slice(0, 10));
    setDescription(d.item.remarks ?? "");
    setStatus(d.item.status);
    setVoucherNo(d.item.voucher_no);
    setSavedId(d.item.id);
    setPartyId(d.item.party_id);
    setPickedParty(null);
    setLines(d.lines.length ? d.lines.map(lineFromServer) : [emptyLine(), emptyLine()]);
    setDirty(false);
    setHydratedId(id);
  }, [id, detailQuery.data, hydratedId]);

  // Loại phiếu Thu/Chi → gợi ý sẵn dòng tiền mặt 111 (chỉ khi form mới còn trống).
  const seededRef = useRef(false);
  function findCashAccount(): AccountOption | undefined {
    return (
      accounts.find((a) => (a.account_number ?? a.account_code ?? "").startsWith("111")) ??
      accounts.find((a) => (a.account_number ?? a.account_code ?? "").startsWith("112"))
    );
  }
  function cashLine(): JournalLine {
    const cash = findCashAccount();
    if (!cash) return emptyLine();
    return { ...emptyLine(), account_id: cash.id, account_number: cash.account_number ?? cash.account_code, account_name: cash.account_name };
  }
  function seedForType(type: string): JournalLine[] {
    if (type === "RV") return [cashLine(), emptyLine()]; // Phiếu thu: Nợ 111 / Có ?
    if (type === "PV") return [emptyLine(), cashLine()]; // Phiếu chi: Nợ ? / Có 111
    return [emptyLine(), emptyLine()];
  }
  const isPristineGrid = (ls: JournalLine[]) => ls.every((l) => !l.account_id && l.debit === 0 && l.credit === 0);

  useEffect(() => {
    if (!isNew || seededRef.current) return;
    if (accounts.length && isPristineGrid(lines) && (voucherType === "RV" || voucherType === "PV")) {
      setLines(seedForType(voucherType));
      seededRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, accounts, voucherType]);

  const sums = useMemo(() => sumJournal(lines), [lines]);

  // Kiểm tra dòng (doc 44 §D.5): ≥1 dòng · có TK · chỉ Nợ HOẶC Có.
  const lineIssues = useMemo<string[]>(() => {
    const issues: string[] = [];
    const filled = lines.filter((l) => l.account_id || l.debit > 0 || l.credit > 0);
    if (filled.length === 0) return ["Cần ít nhất 1 dòng hạch toán."];
    let missAccount = false, bothSides = false, noAmount = false;
    for (const l of filled) {
      if (!l.account_id) missAccount = true;
      const d = l.debit > 0, c = l.credit > 0;
      if (d && c) bothSides = true;
      if (!d && !c) noAmount = true;
    }
    if (missAccount) issues.push("Có dòng chưa chọn tài khoản.");
    if (bothSides) issues.push("Mỗi dòng chỉ được ghi Nợ hoặc Có.");
    if (noAmount) issues.push("Có dòng chưa nhập số tiền.");
    return issues;
  }, [lines]);

  const canPostNow = sums.balanced && lineIssues.length === 0;

  // Bằng chữ: server sinh khi POST; nháp dùng fallback client.
  const serverWords = detailQuery.data?.item.amount_in_words ?? null;
  const amountWords = status === "posted" && serverWords ? serverWords : amountInWordsVN(sums.totalDebit);

  // ---- Đánh dấu dirty cho từng input (xấp xỉ RHF isDirty) ----
  const markDirty = () => setDirty(true);
  const handleLinesChange = (next: JournalLine[]) => { setLines(next); markDirty(); };
  function handleTypeChange(next: string) {
    setVoucherType(next);
    markDirty();
    if (isNew && isPristineGrid(lines)) setLines(seedForType(next));
  }

  // ---- Payload gửi backend ----
  function buildPayload(): VoucherWritePayload {
    const payloadLines = lines
      .filter((l) => l.account_id)
      .map((l) => ({
        account_id: l.account_id,
        debit: l.debit,
        credit: l.credit,
        party_type: l.party_type ?? null,
        party_id: l.party_id ?? null,
        description: l.description || null,
      }));
    return {
      voucher_type: voucherType,
      voucher_date: voucherDate,
      description: description.trim() || null,
      party_type: partyRecord?.party_type ?? null,
      party_id: partyId || null,
      lines: payloadLines,
    };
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

  /** Lưu nháp (POST/PATCH) → trả id, không điều hướng (nơi gọi tự quyết). */
  async function doSave(): Promise<string | null> {
    const payload = buildPayload();
    if (payload.lines.length === 0) { toast.error("Cần ít nhất 1 dòng có chọn tài khoản."); return null; }
    setSaving(true);
    try {
      const newId = await ensureSaved(payload);
      setSavedId(newId);
      setDirty(false);
      toast.success("Đã lưu nháp.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
      void qc.invalidateQueries({ queryKey: ["voucher", newId] });
      return newId;
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không lưu được chứng từ."));
      return null;
    } finally {
      setSaving(false);
    }
  }

  function resetForm() {
    setSavedId(null);
    setHydratedId(null);
    setStatus("draft");
    setVoucherNo(null);
    setDescription("");
    setPartyId(null);
    setPickedParty(null);
    setDocumentDate(todayIso());
    setLines(seedForType(voucherType));
    setDirty(false);
  }

  /** Split-button Cất: Cất (ở lại) · Cất và Thêm · Cất và Đóng (doc 44 §D.8). */
  async function onSaveAnd(variant: "stay" | "add" | "close") {
    const newId = await doSave();
    if (!newId) return;
    if (variant === "close") { navigate("/chung-tu"); return; }
    if (variant === "add") { resetForm(); navigate("/chung-tu/moi", { replace: true }); return; }
    if (isNew) { setHydratedId(newId); navigate(`/chung-tu/${newId}`, { replace: true }); }
  }

  async function onPost() {
    if (!sums.balanced) { toast.error("Chứng từ chưa cân (tổng Nợ phải bằng tổng Có và > 0)."); return; }
    if (lineIssues.length) { toast.error(lineIssues[0]); return; }
    setPosting(true);
    try {
      // Chỉ lưu (POST/PATCH) khi còn NHÁP. Voucher 'approved' đã khóa sửa → PATCH sẽ 409;
      // ghi sổ thẳng bằng id đã có (postVoucher chấp nhận status ∈ {draft, approved}).
      let vid = savedId;
      if (isNew || status === "draft") {
        const payload = buildPayload();
        if (payload.lines.length === 0) { toast.error("Cần ít nhất 1 dòng có chọn tài khoản."); return; }
        vid = await ensureSaved(payload);
        setSavedId(vid);
      }
      if (!vid) { toast.error("Chưa có chứng từ để ghi sổ."); return; }
      const res = await api.post<{ item: VoucherHeader }>(`/vouchers/${vid}/post`);
      toast.success(`Đã ghi sổ chứng từ ${res.item.voucher_no ?? ""}.`);
      setStatus(res.item.status);
      setVoucherNo(res.item.voucher_no);
      setHydratedId(vid);
      setDirty(false);
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
      void qc.invalidateQueries({ queryKey: ["voucher", vid] });
      if (isNew) navigate(`/chung-tu/${vid}`, { replace: true });
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không ghi sổ được chứng từ."));
    } finally {
      setPosting(false);
    }
  }

  /** Gửi duyệt: lưu nháp mới nhất → submit. Backend định tuyến pending/giữ draft. */
  async function onSubmit() {
    const payload = buildPayload();
    if (payload.lines.length === 0) { toast.error("Cần ít nhất 1 dòng có chọn tài khoản."); return; }
    setSubmitting(true);
    try {
      const vid = await ensureSaved(payload);
      setSavedId(vid);
      const res = await api.post<{ item: VoucherHeader; approval_required?: boolean }>(`/vouchers/${vid}/submit`);
      setStatus(res.item.status);
      setVoucherNo(res.item.voucher_no);
      setHydratedId(vid);
      setDirty(false);
      toast.success(res.approval_required
        ? "Đã gửi duyệt chứng từ."
        : "Chứng từ dưới ngưỡng duyệt — có thể ghi sổ trực tiếp.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
      void qc.invalidateQueries({ queryKey: ["voucher", vid] });
      if (isNew) navigate(`/chung-tu/${vid}`, { replace: true });
    } catch (e) {
      toast.error(approvalErrorMessage(e, "Không gửi duyệt được chứng từ."));
    } finally {
      setSubmitting(false);
    }
  }

  /** Duyệt cấp hiện hành. Đủ cấp cuối → approved. */
  async function onApprove() {
    if (!savedId) return;
    setApproving(true);
    try {
      const res = await api.post<{ item: VoucherHeader; fully_approved?: boolean }>(`/vouchers/${savedId}/approve`, {});
      setStatus(res.item.status);
      toast.success(res.fully_approved
        ? "Đã duyệt — chứng từ đủ cấp, có thể ghi sổ."
        : "Đã duyệt cấp này. Chờ cấp tiếp theo.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
      void detailQuery.refetch();
    } catch (e) {
      toast.error(approvalErrorMessage(e, "Không duyệt được chứng từ."));
    } finally {
      setApproving(false);
    }
  }

  /** Từ chối (note bắt buộc): pending_approval → draft. */
  async function onReject() {
    if (!savedId) return;
    if (!rejectReason.trim()) { toast.error("Vui lòng nhập lý do từ chối."); return; }
    setRejecting(true);
    try {
      const res = await api.post<{ item: VoucherHeader }>(`/vouchers/${savedId}/reject`, { note: rejectReason.trim() });
      setStatus(res.item.status);
      setRejectOpen(false);
      setRejectReason("");
      toast.success("Đã từ chối — chứng từ trả về nháp.");
      void qc.invalidateQueries({ queryKey: ["vouchers"] });
      void detailQuery.refetch();
    } catch (e) {
      toast.error(approvalErrorMessage(e, "Không từ chối được chứng từ."));
    } finally {
      setRejecting(false);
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

  const busy = saving || posting || submitting || approving || rejecting;

  // Nút hành động theo trạng thái (state machine: draft→pending→approved→posted).
  const isDraft = status === "draft";
  const isPending = status === "pending_approval";
  const isApproved = status === "approved";
  const showApproveActions = isPending && canApprove;   // Duyệt / Từ chối
  const showPostApproved = isApproved && canPost;       // Ghi sổ khi đã duyệt
  const showBackOnly = !isDraft && !showApproveActions && !showPostApproved;

  // ---- Rời trang khi còn thay đổi chưa lưu (doc 44 §D.5) ----
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty && !readonly;
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) { e.preventDefault(); e.returnValue = ""; }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  function requestLeave(target: string) {
    if (dirty && !readonly) { setLeaveTarget(target); setLeaveOpen(true); }
    else navigate(target);
  }

  // ---- Ctrl+S = Cất (giữ tham chiếu mới nhất, tránh stale closure) ----
  const saveActionRef = useRef<{ run: () => void; enabled: boolean }>({ run: () => {}, enabled: false });
  saveActionRef.current = {
    run: () => void onSaveAnd("stay"),
    enabled: isDraft && canSave && !busy && !isLocked,
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (saveActionRef.current.enabled) saveActionRef.current.run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Loại đối tượng gợi ý theo loại phiếu (Phiếu thu→KH, Phiếu chi→NCC).
  const headerPartyType = voucherType === "RV" ? "customer" : voucherType === "PV" ? "supplier" : undefined;

  const header = (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" onClick={() => requestLeave("/chung-tu")} aria-label="Quay lại danh sách">
          <ArrowLeft className="size-4" />
        </Button>
        <div>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <span>Chứng từ</span>
            <span>/</span>
            <span>{voucherTypeLabel(voucherType)}</span>
            <span>/</span>
            <span className="text-foreground">{voucherNo ?? "Mới"}</span>
          </div>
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
    <div className="space-y-4 pb-44 lg:pb-28">
      {header}

      {/* Banner khóa sổ (khóa mềm — tím locked) */}
      {isLocked && (
        <div className="flex items-start gap-2 rounded-lg border border-locked/30 bg-locked/10 px-3 py-2 text-sm text-locked">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <span>Chứng từ đã khóa sổ — kỳ kế toán đã đóng/khóa đến ngày này, chỉ có thể xem.</span>
        </div>
      )}

      {/* Banner readonly theo trạng thái */}
      {readonly && !isLocked && (
        <div className={cn(
          "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
          status === "posted" ? "border-success/30 bg-success/10 text-success"
            : status === "cancelled" ? "border-danger/30 bg-danger/10 text-danger"
              : "border-warning/30 bg-warning/10 text-warning",
        )}>
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>
            {status === "posted" && "Chứng từ đã ghi sổ — chỉ xem. Muốn sửa hãy hủy (sinh bút toán đảo) rồi lập lại."}
            {status === "cancelled" && "Chứng từ đã hủy — chỉ xem."}
            {status === "pending_approval" && "Chứng từ đang chờ duyệt — chỉ xem. Người duyệt đúng cấp có thể Duyệt hoặc Từ chối."}
            {status === "approved" && "Chứng từ đã duyệt đủ cấp — chỉ xem, có thể ghi sổ."}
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
        <div className={cn("space-y-4", isLocked && "pointer-events-none select-none opacity-55")}>
          {/* Timeline các cấp duyệt (doc 44 §D.5) */}
          <ApprovalTimeline approvals={approvals} />

          {/* Header 2 card (doc 44 §D.6) */}
          <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
            <Card className="space-y-3 p-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Loại chứng từ</label>
                <Select value={voucherType} onValueChange={handleTypeChange} disabled={readonly}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {VOUCHER_TYPE_OPTIONS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Mã đối tượng</label>
                <PartyCombobox
                  value={partyId}
                  onChange={(pid, rec) => { setPartyId(pid); setPickedParty(rec ?? null); markDirty(); }}
                  partyType={headerPartyType}
                  disabled={readonly}
                  placeholder="Chọn khách hàng / nhà cung cấp"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-muted-foreground">Tên đối tượng</label>
                  <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm">
                    <span className="truncate">{partyRecord?.name ?? "—"}</span>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-muted-foreground">Địa chỉ</label>
                  <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm">
                    <span className="truncate">{partyRecord?.address ?? "—"}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium">Lý do / Diễn giải</label>
                <Textarea
                  value={description}
                  onChange={(e) => { setDescription(e.target.value); markDirty(); }}
                  disabled={readonly}
                  placeholder="Nội dung / lý do chứng từ…"
                  rows={2}
                />
              </div>
            </Card>

            <Card className="space-y-3 p-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Ngày hạch toán</label>
                <Input type="date" value={voucherDate} onChange={(e) => { setVoucherDate(e.target.value); markDirty(); }} disabled={readonly} />
                {readonly && <p className="text-xs text-muted-foreground">{formatDateVN(voucherDate)}</p>}
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Ngày chứng từ</label>
                <Input type="date" value={documentDate} onChange={(e) => { setDocumentDate(e.target.value); markDirty(); }} disabled={readonly} />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Số phiếu</label>
                <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm">
                  <span className="tabular-nums font-medium">{voucherNo ?? "Sẽ cấp khi ghi sổ"}</span>
                </div>
              </div>
            </Card>
          </div>

          {/* Lưới hạch toán Nợ/Có (doc 44 §D.7) */}
          <Card className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Hạch toán</h2>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <Switch id="show-acc" checked={showAccountName} onCheckedChange={setShowAccountName} />
                  <label htmlFor="show-acc" className="text-xs text-muted-foreground">Hiển thị tài khoản</label>
                </div>
                <span className="hidden text-xs text-muted-foreground sm:inline">Mỗi dòng chỉ ghi Nợ hoặc Có</span>
              </div>
            </div>
            <JournalGrid
              lines={lines}
              onChange={handleLinesChange}
              accounts={accounts}
              accountsLoading={accountsQuery.isLoading}
              disabled={readonly}
              mobile={isMobile}
              showAccountName={showAccountName}
            />

            {/* Cảnh báo kiểm tra dòng (khi đang soạn) */}
            {!readonly && lineIssues.length > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>{lineIssues.join(" ")}</span>
              </div>
            )}
          </Card>

          {/* Đính kèm — dựng khung, disable trung thực (chưa có endpoint) */}
          <Card className="p-4">
            <div className="flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-muted/30 px-4 py-6 text-center opacity-75">
              <Paperclip className="size-5 text-muted-foreground" />
              <p className="text-sm font-medium">Đính kèm — sắp có</p>
              <p className="text-xs text-muted-foreground">Kéo-thả tệp chứng từ gốc (tính năng đang phát triển).</p>
            </div>
          </Card>
        </div>
      )}

      {/* Footer sticky: tổng tiền / bằng chữ / hành động (doc 44 §D.8) */}
      {!loadState && (
        <div className="fixed inset-x-0 bottom-16 z-20 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <span className="text-sm text-muted-foreground">Tổng tiền</span>
                <span className="text-2xl font-semibold tabular-nums">{formatMoney(sums.totalDebit)}</span>
                <span className={cn("text-sm font-medium", sums.balanced ? "text-success" : "text-danger")}>
                  {sums.balanced ? "Cân ✓" : `Lệch ${formatMoney(Math.abs(sums.diff))}`}
                </span>
              </div>
              <p className="truncate text-xs italic text-muted-foreground">Bằng chữ: {amountWords}</p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {isDraft && (
                <>
                  <Button variant="outline" disabled={busy} onClick={() => requestLeave("/chung-tu")}>Hủy</Button>

                  {/* Split-button Cất (Ctrl+S) ▾ */}
                  <div className="inline-flex">
                    <Button
                      className="rounded-r-none"
                      disabled={busy || !canSave || isLocked}
                      onClick={() => void onSaveAnd("stay")}
                      title="Cất (Ctrl+S)"
                    >
                      {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Cất
                      <span className="ml-1 hidden text-xs opacity-70 sm:inline">Ctrl+S</span>
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button className="rounded-l-none border-l border-primary-foreground/25 px-2" disabled={busy || !canSave || isLocked} aria-label="Tùy chọn cất">
                          <ChevronDown className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => void onSaveAnd("stay")}>Cất</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => void onSaveAnd("add")}>Cất và Thêm</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => void onSaveAnd("close")}>Cất và Đóng</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {canSubmit && (
                    <Button variant="secondary" disabled={busy || isLocked} onClick={() => void onSubmit()}>
                      {submitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Gửi duyệt
                    </Button>
                  )}
                  <Button disabled={busy || !canPostNow || !canPost || isLocked} onClick={() => void onPost()}>
                    {posting ? <Loader2 className="size-4 animate-spin" /> : <BookCheck className="size-4" />} Ghi sổ
                  </Button>
                </>
              )}
              {showApproveActions && (
                <>
                  <Button variant="outline" className="text-danger" disabled={busy} onClick={() => setRejectOpen(true)}>
                    <X className="size-4" /> Từ chối
                  </Button>
                  <Button disabled={busy} onClick={() => void onApprove()}>
                    {approving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Duyệt
                  </Button>
                </>
              )}
              {showPostApproved && (
                <Button disabled={busy || !canPostNow || !canPost || isLocked} onClick={() => void onPost()}>
                  {posting ? <Loader2 className="size-4 animate-spin" /> : <BookCheck className="size-4" />} Ghi sổ
                </Button>
              )}
              {showBackOnly && (
                <Button variant="outline" onClick={() => navigate("/chung-tu")}>Về danh sách</Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Dialog từ chối duyệt (trả về nháp) */}
      <Dialog open={rejectOpen} onOpenChange={(o) => { if (!o) { setRejectOpen(false); setRejectReason(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Từ chối chứng từ {voucherNo ?? "(nháp)"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Từ chối sẽ trả chứng từ về trạng thái nháp để chỉnh sửa. Vui lòng nhập lý do.
            </p>
            <Textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Lý do từ chối…"
              rows={3}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setRejectOpen(false); setRejectReason(""); }}>Đóng</Button>
            <Button variant="destructive" disabled={!rejectReason.trim() || rejecting} onClick={() => void onReject()}>
              {rejecting ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />} Xác nhận từ chối
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cảnh báo rời trang khi còn thay đổi chưa lưu (doc 44 §D.5) */}
      <AlertDialog open={leaveOpen} onOpenChange={setLeaveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rời trang khi chưa lưu?</AlertDialogTitle>
            <AlertDialogDescription>
              Chứng từ có thay đổi chưa được cất. Bạn muốn cất lại trước khi rời đi hay bỏ các thay đổi?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setLeaveOpen(false)}>Tiếp tục sửa</Button>
            <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => { setLeaveOpen(false); setDirty(false); navigate(leaveTarget); }}>
              Bỏ thay đổi
            </Button>
            <Button
              disabled={saving}
              onClick={async () => { const savedNewId = await doSave(); setLeaveOpen(false); if (savedNewId) navigate(leaveTarget); }}
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Cất rồi rời
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
