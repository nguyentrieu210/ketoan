import { useState } from "react";
import { formatMoney } from "@/shared/format";
import type { OpeningGroup, OpeningGroupKey } from "./types";

/* ============================================================================
 * OpeningGroupCard — RESTYLE 1:1 từ opening/OpeningItemCard.vue (design Toka
 * vn_accounting): thẻ icon + tên + pill trạng thái + phụ đề số dư + 3 nút
 * (Nhập tay / Excel / Từ năm trước). Inline-style + biến --tk-*, base 13.5px,
 * icon SVG <path d>. GIỮ props/wiring: group / canWrite / onManual / onExcel.
 * ========================================================================== */

/** Icon SVG (path d) + cờ có đối tượng theo khóa nhóm — copy path nguyên từ CARDS của Toka. */
const GROUP_META: Record<OpeningGroupKey, { d: string; party: boolean }> = {
  cash: { d: "M2.5 5.5h15v9h-15zM2.5 8.5h15M6 11.5h3", party: false },
  bank: { d: "M3 7.5l7-4 7 4M4.5 7.5v6.5M15.5 7.5v6.5M3 14h14M2 16.5h16", party: false },
  receivable_131: {
    d: "M7.5 8.8a2.6 2.6 0 100-5.2 2.6 2.6 0 000 5.2zM2.5 16.5a5 5 0 0110 0M12.8 4a2.6 2.6 0 010 4.5M14.3 11.7a5 5 0 013.2 4.8",
    party: true,
  },
  payable_331: {
    d: "M2.5 3.5h2l2 9.5h8l2-6.5H6M8.5 16a1 1 0 100 2 1 1 0 000-2zM13.5 16a1 1 0 100 2 1 1 0 000-2z",
    party: true,
  },
  other: { d: "M4.5 16.5v-6M9.5 16.5v-12M14.5 16.5v-8.5M2.5 18.2h15", party: false },
};

/** Nút thao tác của thẻ (op-btn) — viền chuyển primary khi hover (mô phỏng :hover bằng state). */
function OpBtn({ label, title, disabled, onClick }: { label: string; title: string; disabled?: boolean; onClick: () => void }) {
  const [hover, setHover] = useState(false);
  const active = !disabled && hover;
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        height: 26,
        padding: "0 9px",
        border: `1px solid ${active ? "var(--tk-primary)" : "var(--tk-border)"}`,
        borderRadius: 6,
        background: disabled ? "var(--tk-surface2)" : "var(--tk-surface)",
        color: disabled ? "var(--tk-faint)" : active ? "var(--tk-primary)" : "var(--tk-muted)",
        fontSize: "11.5px",
        fontWeight: 500,
        cursor: disabled ? "not-allowed" : "pointer",
        whiteSpace: "nowrap",
        fontFamily: "inherit",
      }}
    >
      {label}
    </button>
  );
}

export type OpeningGroupCardProps = {
  group: OpeningGroup;
  /** Có quyền tạo/ghi số dư đầu kỳ (khóa nút Nhập tay/Excel khi không có quyền). */
  canWrite: boolean;
  onManual: () => void;
  onExcel: () => void;
};

/**
 * Thẻ nhóm TK khai trình (doc 44 §H.1): icon (xanh khi Hoàn tất) + tên nhóm +
 * pill trạng thái + phụ đề (số đối tượng · số dư ròng) + 3 nút thao tác.
 */
export function OpeningGroupCard({ group, canWrite, onManual, onExcel }: OpeningGroupCardProps) {
  const meta = GROUP_META[group.key] ?? GROUP_META.other;
  const done = group.status === "done";

  // Phụ đề: nhóm có đối tượng (131/331) hiện số đối tượng trước; luôn kèm số dư ròng.
  const sub = done
    ? [meta.party && group.party_count > 0 ? `${group.party_count} đối tượng` : null, `Số dư ròng ${formatMoney(group.net_balance)}`]
        .filter(Boolean)
        .join(" · ")
    : "Chưa khai";

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "12px 14px", boxShadow: "var(--tk-shadow)" }}>
      <div style={{ width: 34, height: 34, borderRadius: 9, background: done ? "var(--tk-success-soft)" : "var(--tk-surface2)", color: done ? "var(--tk-success)" : "var(--tk-faint)", display: "grid", placeItems: "center", flex: "none" }}>
        <svg viewBox="0 0 20 20" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d={meta.d} /></svg>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{group.label}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, height: 19, padding: "0 8px", borderRadius: 99, background: done ? "var(--tk-success-soft)" : "var(--tk-gray-soft)", color: done ? "var(--tk-success)" : "var(--tk-muted)", fontSize: "10.5px", fontWeight: 600, whiteSpace: "nowrap" }}>
            <span style={{ width: 5, height: 5, borderRadius: 99, background: "currentColor" }} />{done ? "Hoàn tất" : "Chưa nhập"}
          </span>
        </div>
        <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{sub}</div>
      </div>
      <div style={{ display: "flex", gap: 4, flex: "none" }}>
        <OpBtn label="Nhập tay" title="Nhập thủ công" disabled={!canWrite} onClick={onManual} />
        <OpBtn label="Excel" title="Nhập từ Excel" disabled={!canWrite} onClick={onExcel} />
        <OpBtn
          label="Từ năm trước"
          title="Chưa kết nối chuyển số dư năm trước — chưa có kỳ kế toán trước / chưa có hạ tầng kết chuyển"
          disabled
          onClick={() => { /* no-op: nút disabled thật, chưa có backend kết chuyển năm trước */ }}
        />
      </div>
    </div>
  );
}
