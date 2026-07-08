/**
 * Helper LOCAL cho cụm màn Chứng từ (doc 44 §D). KHÔNG sửa shared/vouchers.ts —
 * mọi nhãn/badge/tiện ích riêng của màn nằm ở đây.
 */
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  formatMoney, formatDateVN, todayIso,
  voucherTypeLabel, voucherStatusLabel, voucherStatusTone, voucherErrorMessage,
} from "@/shared/format";
import type { VoucherHeader } from "@/shared/vouchers";
import { Badge } from "@/components/ui/badge";

/** Item danh sách chứng từ kèm cờ khoá sổ (backend trả `is_locked`, type gốc chưa có). */
export type VoucherListItem = VoucherHeader & { is_locked?: number };

/* ---------------------------------------------------------------------------
 * Lỗi luồng duyệt — map code → tiếng Việt (bổ sung ngoài format.ts, dùng chung).
 * ------------------------------------------------------------------------- */
const APPROVAL_ERROR_MESSAGES: Record<string, string> = {
  APPROVAL_REQUIRED: "Chứng từ vượt ngưỡng — cần được duyệt trước khi ghi sổ.",
  NOT_PENDING: "Chứng từ không ở trạng thái chờ duyệt.",
  APPROVAL_ROLE_MISMATCH: "Bạn không phải người duyệt của cấp hiện hành.",
  APPROVAL_RULE_NOT_FOUND: "Không tìm thấy quy tắc duyệt áp dụng.",
  VOUCHER_NOT_DRAFT: "Chỉ gửi duyệt được chứng từ ở trạng thái nháp.",
  VOUCHER_NOT_FOUND: "Không tìm thấy chứng từ.",
};

export function approvalErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code ?? "");
    if (APPROVAL_ERROR_MESSAGES[code]) return APPROVAL_ERROR_MESSAGES[code];
  }
  return voucherErrorMessage(err, fallback);
}

/* ---------------------------------------------------------------------------
 * Dòng tiền: RV = thu, PV = chi, còn lại (JV/SI/PI/PA/REV) = không phân loại.
 * ------------------------------------------------------------------------- */
export type CashFlow = "thu" | "chi" | "other";

export function flowOf(type: string | null | undefined): CashFlow {
  if (type === "RV") return "thu";
  if (type === "PV") return "chi";
  return "other";
}

/** Tổng tiền chứng từ (đã cân: Nợ = Có). */
export function voucherTotal(v: VoucherHeader): number {
  return v.total_debit || v.total_credit || 0;
}

/** Số tiền cột Thu / Chi cho 1 dòng (null nếu không thuộc loại tương ứng). */
export function thuChiOf(v: VoucherHeader): { thu: number | null; chi: number | null } {
  const flow = flowOf(v.voucher_type);
  const total = voucherTotal(v);
  return { thu: flow === "thu" ? total : null, chi: flow === "chi" ? total : null };
}

/** Cờ khoá sổ (books closing / kỳ đã đóng). */
export function isLocked(v: VoucherListItem): boolean {
  return v.is_locked === 1;
}

/* ---------------------------------------------------------------------------
 * Tiền có dấu — âm bọc ngoặc màu đỏ (doc 44 §0). Dùng cho Chênh lệch.
 * ------------------------------------------------------------------------- */
export function SignedMoney({ value, className }: { value: number; className?: string }) {
  const neg = value < 0;
  return (
    <span className={cn("tabular-nums", neg && "text-danger", className)}>
      {neg ? `(${formatMoney(Math.abs(value))})` : formatMoney(value)}
    </span>
  );
}

/** Pill trạng thái (chấm tròn currentColor + nhãn) — doc 44 §0. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge className={cn("gap-1.5 border-transparent font-medium", voucherStatusTone(status), className)}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      <span className={cn(status === "cancelled" && "line-through")}>{voucherStatusLabel(status)}</span>
    </Badge>
  );
}

/** Số phiếu + badge khoá tím (#7A5AF8) nếu đã khoá sổ — doc 44 §D.2. */
export function VoucherNoCell({ v }: { v: VoucherListItem }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
      {isLocked(v) && (
        <span
          className="grid size-4 place-items-center rounded bg-locked/15 text-locked"
          title="Đã khoá sổ"
          aria-label="Đã khoá sổ"
        >
          <Lock className="size-3" />
        </span>
      )}
      <span className="tabular-nums">{v.voucher_no ?? "(nháp)"}</span>
    </span>
  );
}

/* ---------------------------------------------------------------------------
 * Xuất Excel (CSV BOM UTF-8) — các dòng đang hiển thị. doc 44 §D.2.
 * ------------------------------------------------------------------------- */
function csvCell(s: string): string {
  const v = String(s ?? "");
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function exportVouchersCsv(rows: VoucherListItem[], partyName: (id: string | null) => string): void {
  const header = ["Số phiếu", "Ngày HT", "Đối tượng", "Diễn giải", "Loại", "Thu", "Chi", "Trạng thái"];
  const body = rows.map((v) => {
    const { thu, chi } = thuChiOf(v);
    return [
      v.voucher_no ?? "(nháp)",
      formatDateVN(v.posting_date),
      partyName(v.party_id),
      v.remarks ?? "",
      voucherTypeLabel(v.voucher_type),
      thu != null ? String(thu) : "",
      chi != null ? String(chi) : "",
      voucherStatusLabel(v.status),
    ];
  });
  const csv = [header, ...body].map((r) => r.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `chung-tu_${todayIso()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------------------------
 * Kỳ lọc → khoảng ngày (from/to ISO). doc 44 §D.2 dropdown Kỳ.
 * ------------------------------------------------------------------------- */
export type PeriodKey = "this-month" | "last-month" | "quarter" | "year" | "all";

export const PERIOD_OPTIONS: Array<{ value: PeriodKey; label: string }> = [
  { value: "this-month", label: "Tháng này" },
  { value: "last-month", label: "Tháng trước" },
  { value: "quarter", label: "Quý này" },
  { value: "year", label: "Năm nay" },
  { value: "all", label: "Tất cả" },
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
function isoOf(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function periodRange(key: PeriodKey): { from?: string; to?: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (key) {
    case "this-month":
      return { from: isoOf(new Date(y, m, 1)), to: isoOf(new Date(y, m + 1, 0)) };
    case "last-month":
      return { from: isoOf(new Date(y, m - 1, 1)), to: isoOf(new Date(y, m, 0)) };
    case "quarter": {
      const q = Math.floor(m / 3);
      return { from: isoOf(new Date(y, q * 3, 1)), to: isoOf(new Date(y, q * 3 + 3, 0)) };
    }
    case "year":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    default:
      return {};
  }
}
