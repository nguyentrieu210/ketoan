import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  formatMoney, formatDateVN, todayIso, amountInWordsVN,
  voucherErrorMessage, voucherTypeLabel, VOUCHER_TYPE_OPTIONS,
} from "@/shared/format";
import {
  isEditable, type VoucherApproval, type VoucherDetailResponse, type VoucherHeader, type VoucherWritePayload,
} from "@/shared/vouchers";
import {
  JournalGrid, sumJournal, emptyLine, type JournalLine, type AccountOption,
} from "@/components/kit/JournalGrid";
import { PartyCombobox, type PartyRecord } from "@/components/vouchers/PartyCombobox";
import { ApprovalTimeline } from "@/components/vouchers/ApprovalTimeline";

/* ============================================================================
 * VoucherFormPage — form lập / xem chứng từ, RESTYLE 1:1 theo Toka vn_accounting
 * (CashVoucherFormPage + cash-form/{VoucherHeaderCards,VoucherGrid,VoucherFooter,
 * LeaveModal,QuickAddPartyModal}.vue): breadcrumb + badge trạng thái, 2 header card
 * (đối tượng + ngày/số phiếu), lưới hạch toán, footer sticky (tổng + bằng chữ +
 * split-button Cất). Inline-style + biến --tk-*, base 13.5px, icon SVG <path d>.
 *
 * GIỮ NGUYÊN wiring REST KeToan (không Frappe) + logic cân Nợ=Có / post / submit /
 * approve / reject / leave-guard / Ctrl+S. Mô hình kế toán kép giữ nguyên.
 * ========================================================================== */

type AccountsResponse = { items: AccountOption[] };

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

/** Badge trạng thái (pill chữ hoa + chấm) — vocabulary màn danh sách Toka. */
const BADGE: Record<string, { l: string; cl: string; bg: string }> = {
  draft: { l: "NHÁP", cl: "var(--tk-muted)", bg: "var(--tk-gray-soft)" },
  pending_approval: { l: "CHỜ DUYỆT", cl: "var(--tk-warning)", bg: "var(--tk-warning-soft)" },
  approved: { l: "ĐÃ DUYỆT", cl: "var(--tk-primary)", bg: "var(--tk-primary-soft)" },
  posted: { l: "ĐÃ GHI SỔ", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  cancelled: { l: "ĐÃ HỦY", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
};

/** Dòng server → dòng grid (key ổn định theo id server; kèm số hiệu + đối tượng). */
function lineFromServer(l: {
  id: string; account_id: string; account_number?: string | null; account_name?: string | null;
  debit: number; credit: number; party_type?: string | null; party_id?: string | null; description: string | null;
  cost_center_id?: string | null; expense_item_id?: string | null;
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
    cost_center_id: l.cost_center_id ?? null,
    expense_item_id: l.expense_item_id ?? null,
  };
}

/* -------------------- Icon SVG (path d) -------------------- */
const IconBack = <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 4l-6 6 6 6" /></svg>;
const IconChevron = <svg viewBox="0 0 20 20" width={12} height={12} style={{ flex: "none" }} fill="none" stroke="var(--tk-faint)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 8l4 4 4-4" /></svg>;
const IconLock = <svg viewBox="0 0 20 20" width={15} height={15} style={{ flex: "none" }} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 9V6.5a3.5 3.5 0 017 0V9M5 9h10v7.5H5z" /></svg>;
const IconInfo = <svg viewBox="0 0 20 20" width={15} height={15} style={{ flex: "none" }} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 9v4.5M10 6.6v.1M10 17.5a7.5 7.5 0 110-15 7.5 7.5 0 010 15" /></svg>;
const IconWarn = <svg viewBox="0 0 20 20" width={15} height={15} style={{ flex: "none" }} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 7v4M10 13.8v.1M2.5 16.5L10 3l7.5 13.5z" /></svg>;
const IconSend = <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M17 3L9 11M17 3l-5 14-3-6-6-3z" /></svg>;
const IconCheck = <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M5 10.5l3.5 3.5 6.5-8" /></svg>;
const IconX = <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /></svg>;
const IconBook = <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M4 4.5A1.5 1.5 0 015.5 3H16v12H5.5A1.5 1.5 0 004 16.5zM4 16.5V4.5M8 8.5l2 2 4-4.5" /></svg>;
const IconClip = <svg viewBox="0 0 20 20" width={18} height={18} style={{ color: "var(--tk-muted)" }} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><path d="M12.5 5.5l-5.4 5.4a1.9 1.9 0 002.7 2.7l6-6a3.2 3.2 0 00-4.5-4.5l-6 6a4.5 4.5 0 006.4 6.4l5.3-5.3" /></svg>;

/* -------------------- Ô nhập header (inp-focus của Vue) -------------------- */
const LABEL: React.CSSProperties = { display: "block", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 5 };
const FAINT: React.CSSProperties = { color: "var(--tk-faint)", fontWeight: 400 };
const CARD: React.CSSProperties = { background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: 16, boxShadow: "var(--tk-shadow)" };

function TInput({
  value, onChange, type, disabled, placeholder, weight = 400, tabular = false,
}: {
  value: string;
  onChange: (v: string) => void;
  type?: string;
  disabled?: boolean;
  placeholder?: string;
  weight?: number;
  tabular?: boolean;
}) {
  const [foc, setFoc] = useState(false);
  return (
    <input
      type={type}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onFocus={() => setFoc(true)}
      onBlur={() => setFoc(false)}
      style={{
        width: "100%", height: 32, borderRadius: 7, padding: "0 9px",
        border: `1px solid ${foc ? "var(--tk-primary)" : "var(--tk-border)"}`,
        boxShadow: foc ? "0 0 0 3px var(--tk-primary-ring)" : "none",
        background: "var(--tk-surface)", color: "var(--tk-text)",
        fontSize: 13, fontWeight: weight, fontFamily: "inherit", outline: "none",
        fontVariantNumeric: tabular ? "tabular-nums" : "normal", opacity: disabled ? 0.7 : 1,
      }}
    />
  );
}

/** Ô readonly (nền surface2 — tự điền / hiển thị). */
function ReadonlyBox({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 9px", background: "var(--tk-surface2)", fontSize: 13, color: "var(--tk-text)" }}>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{children}</span>
    </div>
  );
}

/**
 * Form lập / xem chứng từ (doc 44 §D.5–D.9). Chỉ sửa khi còn nháp; timeline duyệt đa cấp.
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
  /** Dropdown nổi đang mở: loại chứng từ / menu Cất. */
  const [menu, setMenu] = useState<null | "type" | "save">(null);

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

  // Chọn đối tượng → TỰ ĐIỀN dòng đối ứng (TK công nợ 131/331 của đối tượng) + Diễn giải,
  // giống MISA. Chỉ khi tạo mới; không đè dòng đã có TK / diễn giải người dùng tự gõ.
  const partyFillRef = useRef<string>("");
  const autoDescRef = useRef<string>("");
  useEffect(() => {
    if (!isNew) return;
    const rec = partyDetailQuery.data;
    if (!rec || !partyId || rec.id !== partyId || !accounts.length) return;
    const key = `${partyId}|${voucherType}`;
    if (partyFillRef.current === key) return;
    partyFillRef.current = key;

    // TK công nợ đối ứng: Chi/Mua → 331 (ap); còn lại (Thu/Bán) → 131 (ar). Fallback theo tiền tố.
    const isPayable = voucherType === "PV" || voucherType === "PI";
    const prefer = isPayable ? rec.ap_account_id : rec.ar_account_id;
    const pfx = isPayable ? "331" : "131";
    const acct = (prefer && accounts.find((a) => a.id === prefer))
      || accounts.find((a) => (a.account_number ?? a.account_code ?? "").startsWith(pfx));
    if (acct) {
      setLines((prev) => {
        const idx = prev.findIndex((l) => !l.account_id);
        if (idx < 0) return prev;
        const ls = [...prev];
        ls[idx] = { ...ls[idx], account_id: acct.id, account_number: acct.account_number ?? acct.account_code, account_name: acct.account_name };
        return ls;
      });
    }
    // Diễn giải gợi ý theo loại + tên đối tượng (đè nếu đang trống hoặc bằng gợi ý trước).
    const auto = voucherType === "RV" ? `Thu tiền của ${rec.name}`
      : voucherType === "PV" ? `Chi tiền cho ${rec.name}`
        : `Đối tượng: ${rec.name}`;
    setDescription((prev) => (!prev.trim() || prev === autoDescRef.current ? auto : prev));
    autoDescRef.current = auto;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, partyDetailQuery.data, partyId, voucherType, accounts]);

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

  // ---- Đánh dấu dirty cho từng input ----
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
        cost_center_id: l.cost_center_id ?? null,
        expense_item_id: l.expense_item_id ?? null,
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
    partyFillRef.current = "";
    autoDescRef.current = "";
  }

  /** Split-button Cất: Cất (ở lại) · Cất và Thêm · Cất và Đóng (doc 44 §D.8). */
  async function onSaveAnd(variant: "stay" | "add" | "close") {
    setMenu(null);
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
  const loadState: "loading" | "error" | null = id
    ? detailQuery.isLoading && hydratedId !== id
      ? "loading"
      : detailQuery.isError
        ? "error"
        : null
    : null;

  const busy = saving || posting || submitting || approving || rejecting;

  const isDraft = status === "draft";
  const isPending = status === "pending_approval";
  const isApproved = status === "approved";
  const showApproveActions = isPending && canApprove;
  const showPostApproved = isApproved && canPost;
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
  const badge = BADGE[status] ?? BADGE.draft;

  /* -------------------- styles nút -------------------- */
  const btnPrimary: React.CSSProperties = { display: "flex", alignItems: "center", gap: 7, height: 36, padding: "0 16px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" };
  const btnOutline: React.CSSProperties = { display: "flex", alignItems: "center", gap: 7, height: 36, padding: "0 16px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" };
  const dis = (b: boolean): React.CSSProperties => (b ? { opacity: 0.55, cursor: "not-allowed" } : {});

  return (
    <div
      onClick={() => setMenu(null)}
      style={{ fontSize: "13.5px", color: "var(--tk-text)", paddingBottom: 116 }}
    >
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        {/* ---- Top bar: back + breadcrumb + badge ---- */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", paddingBottom: 14, borderBottom: "1px solid var(--tk-border)" }}>
          <button
            title="Quay lại danh sách"
            onClick={() => requestLeave("/chung-tu")}
            style={{ display: "grid", placeItems: "center", width: 28, height: 28, flex: "none", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer" }}
          >{IconBack}</button>
          <nav style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "12.5px", color: "var(--tk-faint)" }}>
            <span style={{ color: "var(--tk-muted)", cursor: "pointer" }} onClick={() => requestLeave("/chung-tu")}>Chứng từ</span><span>/</span>
            <span style={{ color: "var(--tk-muted)" }}>{voucherTypeLabel(voucherType)}</span><span>/</span>
            <span style={{ color: "var(--tk-text)", fontWeight: 600 }}>{voucherNo ?? (isNew ? "Mới" : "(nháp)")}</span>
          </nav>
          <div style={{ flex: 1 }} />
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 24, padding: "0 10px", borderRadius: 99, background: badge.bg, color: badge.cl, fontSize: 11, fontWeight: 700, letterSpacing: ".05em" }}>
            <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{badge.l}
          </span>
        </div>

        {/* ---- Banner khóa sổ (tím) ---- */}
        {isLocked && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 14, padding: "9px 12px", background: "var(--tk-locked-soft)", border: "1px solid var(--tk-locked-soft)", borderRadius: 8, color: "var(--tk-locked)" }}>
            {IconLock}
            <span style={{ fontSize: "12.5px", fontWeight: 500 }}>Chứng từ đã khóa sổ — kỳ kế toán đã đóng/khóa đến ngày này, chỉ có thể xem.</span>
          </div>
        )}

        {/* ---- Banner readonly theo trạng thái ---- */}
        {readonly && !isLocked && (() => {
          const tone = status === "posted" ? { cl: "var(--tk-success)", bg: "var(--tk-success-soft)" }
            : status === "cancelled" ? { cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" }
              : { cl: "var(--tk-warning)", bg: "var(--tk-warning-soft)" };
          return (
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 14, padding: "9px 12px", background: tone.bg, border: `1px solid ${tone.bg}`, borderRadius: 8, color: tone.cl }}>
              <span style={{ marginTop: 1 }}>{IconInfo}</span>
              <span style={{ fontSize: "12.5px" }}>
                {status === "posted" && "Chứng từ đã ghi sổ — chỉ xem. Muốn sửa hãy hủy (sinh bút toán đảo) rồi lập lại."}
                {status === "cancelled" && "Chứng từ đã hủy — chỉ xem."}
                {status === "pending_approval" && "Chứng từ đang chờ duyệt — chỉ xem. Người duyệt đúng cấp có thể Duyệt hoặc Từ chối."}
                {status === "approved" && "Chứng từ đã duyệt đủ cấp — chỉ xem, có thể ghi sổ."}
              </span>
            </div>
          );
        })()}

        {/* ---- Nội dung ---- */}
        {loadState === "loading" ? (
          <div className="tk-skel" style={{ marginTop: 16, height: 360, borderRadius: 10 }} />
        ) : loadState === "error" ? (
          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "48px 20px", border: "1px dashed var(--tk-border2)", borderRadius: 12, textAlign: "center" }}>
            <svg viewBox="0 0 20 20" width={28} height={28} fill="none" stroke="var(--tk-danger)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><path d="M10 7v4M10 13.8v.1M2.5 16.5L10 3l7.5 13.5z" /></svg>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Không tải được chứng từ</div>
            <button onClick={() => void detailQuery.refetch()} style={{ height: 32, padding: "0 16px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer" }}>Thử lại</button>
          </div>
        ) : (
          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 14, pointerEvents: isLocked ? "none" : "auto", opacity: isLocked ? 0.55 : 1 }}>
            {/* Timeline các cấp duyệt */}
            <ApprovalTimeline approvals={approvals} />

            {/* ---- 2 header card ---- */}
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 300px", gap: 14, alignItems: "start" }}>
              {/* Card đối tượng */}
              <div style={CARD}>
                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "200px 1fr", gap: 12 }}>
                  {/* Loại chứng từ */}
                  <div style={{ position: "relative" }}>
                    <label style={LABEL}>Loại chứng từ <span style={FAINT}>— tự sinh định khoản</span></label>
                    <button
                      disabled={readonly}
                      onClick={(e) => { e.stopPropagation(); setMenu(menu === "type" ? null : "type"); }}
                      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, width: "100%", height: 32, padding: "0 9px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 13, fontFamily: "inherit", cursor: readonly ? "default" : "pointer", textAlign: "left", opacity: readonly ? 0.7 : 1 }}
                    >
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{voucherTypeLabel(voucherType)}</span>{IconChevron}
                    </button>
                    {menu === "type" && !readonly && (
                      <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: 60, left: 0, width: 240, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow-lg)", padding: 5, zIndex: 80 }}>
                        {VOUCHER_TYPE_OPTIONS.map((t) => (
                          <button key={t.value} onClick={() => { handleTypeChange(t.value); setMenu(null); }} style={{ display: "block", width: "100%", padding: "7px 10px", border: "none", borderRadius: 6, background: voucherType === t.value ? "var(--tk-primary-soft)" : "transparent", cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)", textAlign: "left", fontWeight: voucherType === t.value ? 600 : 400, fontFamily: "inherit" }}>{t.label}</button>
                        ))}
                      </div>
                    )}
                  </div>
                  {/* Mã đối tượng */}
                  <div>
                    <label style={LABEL}>Mã đối tượng</label>
                    <PartyCombobox
                      value={partyId}
                      onChange={(pid, rec) => { setPartyId(pid); setPickedParty(rec ?? null); markDirty(); }}
                      partyType={headerPartyType}
                      disabled={readonly}
                      placeholder="Chọn khách hàng / nhà cung cấp (F9 thêm nhanh)"
                    />
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 12, marginTop: 12 }}>
                  <div>
                    <label style={LABEL}>Tên đối tượng <span style={FAINT}>— tự điền</span></label>
                    <ReadonlyBox>{partyRecord?.name ?? "—"}</ReadonlyBox>
                  </div>
                  <div>
                    <label style={LABEL}>Địa chỉ <span style={FAINT}>— tự điền</span></label>
                    <ReadonlyBox>{partyRecord?.address ?? "—"}</ReadonlyBox>
                  </div>
                </div>

                <div style={{ marginTop: 12 }}>
                  <label style={LABEL}>Lý do / Diễn giải</label>
                  <textarea
                    value={description}
                    disabled={readonly}
                    onChange={(e) => { setDescription(e.target.value); markDirty(); }}
                    placeholder="Nội dung / lý do chứng từ…"
                    rows={2}
                    style={{ width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "8px 9px", fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", resize: "vertical", opacity: readonly ? 0.7 : 1 }}
                  />
                </div>
              </div>

              {/* Card ngày / số phiếu */}
              <div style={CARD}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div>
                    <label style={LABEL}>Ngày hạch toán</label>
                    {readonly ? <ReadonlyBox>{formatDateVN(voucherDate)}</ReadonlyBox>
                      : <TInput type="date" value={voucherDate} onChange={(v) => { setVoucherDate(v); markDirty(); }} tabular />}
                  </div>
                  <div>
                    <label style={LABEL}>Ngày chứng từ</label>
                    {readonly ? <ReadonlyBox>{formatDateVN(documentDate)}</ReadonlyBox>
                      : <TInput type="date" value={documentDate} onChange={(v) => { setDocumentDate(v); markDirty(); }} tabular />}
                  </div>
                </div>
                <div style={{ marginTop: 12 }}>
                  <label style={LABEL}>Số phiếu <span style={FAINT}>— tự sinh khi ghi sổ</span></label>
                  <ReadonlyBox><span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{voucherNo ?? "Sẽ cấp khi ghi sổ"}</span></ReadonlyBox>
                </div>
              </div>
            </div>

            {/* ---- Lưới hạch toán ---- */}
            <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "visible" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "11px 16px", borderBottom: "1px solid var(--tk-border)" }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Hạch toán</span>
                <button
                  onClick={() => setShowAccountName((v) => !v)}
                  style={{ display: "flex", alignItems: "center", gap: 7, border: "none", background: "transparent", cursor: "pointer", padding: 0, fontFamily: "inherit" }}
                >
                  <span style={{ width: 30, height: 17, borderRadius: 99, background: showAccountName ? "var(--tk-primary)" : "var(--tk-border2)", position: "relative", transition: "background .15s", flex: "none" }}>
                    <span style={{ position: "absolute", top: 2, left: showAccountName ? 15 : 2, width: 13, height: 13, borderRadius: 99, background: "#fff", boxShadow: "0 1px 2px rgba(0,0,0,.25)", transition: "left .15s" }} />
                  </span>
                  <span style={{ fontSize: 12, color: "var(--tk-muted)" }}>Hiển thị tài khoản</span>
                </button>
                <div style={{ flex: 1 }} />
                <span className="hidden sm:inline" style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>Mỗi dòng chỉ ghi Nợ hoặc Có · đối tượng tự gắn theo TK 131/331/141/334</span>
              </div>
              <div style={{ padding: 12 }}>
                <JournalGrid
                  lines={lines}
                  onChange={handleLinesChange}
                  accounts={accounts}
                  accountsLoading={accountsQuery.isLoading}
                  disabled={readonly}
                  mobile={isMobile}
                  showAccountName={showAccountName}
                  enableCostDimension
                />
                {!readonly && lineIssues.length > 0 && (
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 10, padding: "9px 12px", background: "var(--tk-warning-soft)", border: "1px solid var(--tk-warning-soft)", borderRadius: 8, color: "var(--tk-warning)" }}>
                    <span style={{ marginTop: 1 }}>{IconWarn}</span>
                    <span style={{ fontSize: "12.5px" }}>{lineIssues.join(" ")}</span>
                  </div>
                )}
              </div>
            </div>

            {/* ---- Đính kèm — khung honest (chưa có endpoint) ---- */}
            <div style={CARD}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, padding: "20px 16px", border: "1.5px dashed var(--tk-border2)", borderRadius: 9, background: "var(--tk-surface2)", textAlign: "center", opacity: 0.85 }}>
                {IconClip}
                <div style={{ fontSize: "12.5px", fontWeight: 600 }}>Đính kèm — sắp có</div>
                <div style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>Kéo-thả tệp chứng từ gốc (tính năng đang phát triển).</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ---- Footer sticky: tổng / bằng chữ / hành động ---- */}
      {!loadState && (
        <div
          className="fixed inset-x-0 bottom-16 z-30 lg:bottom-0 lg:left-64"
          style={{ background: "var(--tk-surface)", borderTop: "1px solid var(--tk-border)", boxShadow: "0 -4px 16px -8px rgba(16,24,40,.12)" }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ maxWidth: 1280, margin: "0 auto", padding: "12px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 18, flexWrap: "wrap" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, color: "var(--tk-muted)" }}>Tổng tiền</span>
                <span style={{ fontSize: 24, fontWeight: 600, fontVariantNumeric: "tabular-nums", letterSpacing: "-.02em" }}>{formatMoney(sums.totalDebit)}</span>
                <span style={{ fontSize: "12.5px", fontWeight: 600, color: sums.balanced ? "var(--tk-success)" : "var(--tk-danger)" }}>
                  {sums.balanced ? "Cân ✓" : `Lệch ${formatMoney(Math.abs(sums.diff))}`}
                </span>
              </div>
              <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 2, maxWidth: 560, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Bằng chữ: <i>{amountWords}</i></div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
              {isDraft && (
                <>
                  <button disabled={busy} onClick={() => requestLeave("/chung-tu")} style={{ ...btnOutline, ...dis(busy) }}>Hủy</button>

                  {/* Split-button Cất ▾ */}
                  <div style={{ position: "relative", display: "flex" }}>
                    <button
                      title="Cất (Ctrl+S)"
                      disabled={busy || !canSave || isLocked}
                      onClick={() => void onSaveAnd("stay")}
                      style={{ display: "flex", alignItems: "center", gap: 7, height: 36, padding: "0 16px", border: "none", borderRadius: "8px 0 0 8px", background: "var(--tk-primary)", color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", ...dis(busy || !canSave || isLocked) }}
                    >
                      {saving ? "Đang cất…" : "Cất"}
                      <kbd style={{ fontFamily: "inherit", fontSize: 10, fontWeight: 600, padding: "1px 5px", border: "1px solid rgba(255,255,255,.4)", borderRadius: 4 }}>Ctrl+S</kbd>
                    </button>
                    <button
                      aria-label="Tùy chọn cất"
                      disabled={busy || !canSave || isLocked}
                      onClick={(e) => { e.stopPropagation(); setMenu(menu === "save" ? null : "save"); }}
                      style={{ display: "grid", placeItems: "center", width: 28, height: 36, border: "none", borderLeft: "1px solid rgba(255,255,255,.28)", borderRadius: "0 8px 8px 0", background: "var(--tk-primary)", color: "#fff", cursor: "pointer", ...dis(busy || !canSave || isLocked) }}
                    >
                      <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 8l4 4 4-4" /></svg>
                    </button>
                    {menu === "save" && (
                      <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", bottom: 44, right: 0, width: 190, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow-lg)", padding: 5, zIndex: 90 }}>
                        {[{ k: "stay", l: "Cất" }, { k: "add", l: "Cất và Thêm" }, { k: "close", l: "Cất và Đóng" }].map((o) => (
                          <button key={o.k} onClick={() => void onSaveAnd(o.k as "stay" | "add" | "close")} style={{ display: "block", width: "100%", padding: "8px 10px", border: "none", borderRadius: 6, background: "transparent", cursor: "pointer", fontSize: "12.5px", color: "var(--tk-text)", textAlign: "left", fontWeight: 500, fontFamily: "inherit" }}>{o.l}</button>
                        ))}
                      </div>
                    )}
                  </div>

                  {canSubmit && (
                    <button disabled={busy || isLocked} onClick={() => void onSubmit()} style={{ ...btnOutline, color: "var(--tk-text)", ...dis(busy || isLocked) }}>
                      {IconSend}{submitting ? "Đang gửi…" : "Gửi duyệt"}
                    </button>
                  )}
                  <button disabled={busy || !canPostNow || !canPost || isLocked} onClick={() => void onPost()} style={{ ...btnPrimary, ...dis(busy || !canPostNow || !canPost || isLocked) }}>
                    {IconBook}{posting ? "Đang ghi sổ…" : "Ghi sổ"}
                  </button>
                </>
              )}
              {showApproveActions && (
                <>
                  <button disabled={busy} onClick={() => setRejectOpen(true)} style={{ ...btnOutline, color: "var(--tk-danger)", borderColor: "var(--tk-border)", ...dis(busy) }}>
                    {IconX} Từ chối
                  </button>
                  <button disabled={busy} onClick={() => void onApprove()} style={{ ...btnPrimary, ...dis(busy) }}>
                    {IconCheck}{approving ? "Đang duyệt…" : "Duyệt"}
                  </button>
                </>
              )}
              {showPostApproved && (
                <button disabled={busy || !canPostNow || !canPost || isLocked} onClick={() => void onPost()} style={{ ...btnPrimary, ...dis(busy || !canPostNow || !canPost || isLocked) }}>
                  {IconBook}{posting ? "Đang ghi sổ…" : "Ghi sổ"}
                </button>
              )}
              {showBackOnly && (
                <button onClick={() => navigate("/chung-tu")} style={btnOutline}>Về danh sách</button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---- Dialog từ chối duyệt ---- */}
      {rejectOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 130, background: "rgba(16,24,40,.5)", display: "grid", placeItems: "center" }} onClick={() => { setRejectOpen(false); setRejectReason(""); }}>
          <div style={{ width: 420, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "14.5px", fontWeight: 600 }}>Từ chối chứng từ {voucherNo ?? "(nháp)"}</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", lineHeight: 1.55, marginTop: 5 }}>Từ chối sẽ trả chứng từ về trạng thái nháp để chỉnh sửa. Vui lòng nhập lý do.</div>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Lý do từ chối…"
              rows={3}
              autoFocus
              style={{ width: "100%", marginTop: 12, border: "1px solid var(--tk-border)", borderRadius: 8, padding: 9, fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", resize: "vertical" }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button onClick={() => { setRejectOpen(false); setRejectReason(""); }} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Đóng</button>
              <button disabled={!rejectReason.trim() || rejecting} onClick={() => void onReject()} style={{ height: 34, padding: "0 16px", border: "none", borderRadius: 7, background: "var(--tk-danger)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", ...dis(!rejectReason.trim() || rejecting) }}>{rejecting ? "Đang từ chối…" : "Xác nhận từ chối"}</button>
            </div>
          </div>
        </div>
      )}

      {/* ---- Dialog rời trang khi chưa lưu ---- */}
      {leaveOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 130, background: "rgba(16,24,40,.5)", display: "grid", placeItems: "center" }} onClick={() => setLeaveOpen(false)}>
          <div style={{ width: 420, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "14.5px", fontWeight: 600 }}>Rời trang khi chưa lưu?</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", lineHeight: 1.55, marginTop: 5 }}>Chứng từ có thay đổi chưa được cất. Bạn muốn cất lại trước khi rời đi hay bỏ các thay đổi?</div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
              <button onClick={() => setLeaveOpen(false)} style={{ height: 34, padding: "0 13px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Tiếp tục sửa</button>
              <button onClick={() => { setLeaveOpen(false); setDirty(false); navigate(leaveTarget); }} style={{ height: 34, padding: "0 13px", border: "1px solid var(--tk-danger)", borderRadius: 7, background: "transparent", color: "var(--tk-danger)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Bỏ thay đổi</button>
              <button disabled={saving} onClick={async () => { const savedNewId = await doSave(); setLeaveOpen(false); if (savedNewId) navigate(leaveTarget); }} style={{ height: 34, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", ...dis(saving) }}>{saving ? "Đang cất…" : "Cất rồi rời"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
