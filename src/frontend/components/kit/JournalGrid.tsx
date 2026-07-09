import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatMoneyInput, parseMoney } from "@/shared/format";
import { partyTypeForAccount } from "@/shared/vouchers";
import { LinkField } from "@/components/kit/LinkField";
import { AccountFormDialog, renderAccountOption, type AccountLite } from "@/components/forms/AccountFormDialog";
import { PartyCombobox } from "@/components/vouchers/PartyCombobox";

/** TK chi phí (6xx/8xx) — nơi gắn dimension khoản mục / đối tượng tập hợp CP (MISA). */
function isExpenseAccount(number: string | null | undefined): boolean {
  const n = String(number ?? "");
  return n.startsWith("6") || n.startsWith("8");
}
type LookupOpt = { id: string; code: string; name: string };

/* ============================================================================
 * JournalGrid — lưới hạch toán Nợ/Có (doc 44 §D.7), RESTYLE theo VoucherGrid.vue
 * (Toka vn_accounting): bảng inline-edit gọn, ô nhập trong suốt focus → viền
 * primary + ring, "Thêm dòng" (viền nét đứt) / "Xóa hết dòng", nút X xóa dòng
 * hiện khi hover, biến --tk-* + base 13.5px, icon SVG <path d>.
 *
 * QUAN TRỌNG: mô hình kế toán kép — MỖI dòng chỉ 1 tài khoản + (Nợ XOR Có).
 * GIỮ NGUYÊN props/interface (OpeningBalancePage dùng): lines/onChange/accounts/
 * accountsLoading/mobile/disabled + JournalLine hiện tại. Account picker vẫn dùng
 * LinkField (server-search + tạo nhanh COA); PartyCombobox cho cột Đối tượng.
 * ========================================================================== */

/** Dòng hạch toán phía client (key riêng để React ổn định khi thêm/xóa). */
export type JournalLine = {
  key: string;
  account_id: string;
  /** Số hiệu / tên TK đã chọn (để suy loại đối tượng theo tiền tố + hiển thị). */
  account_number?: string | null;
  account_name?: string | null;
  debit: number;
  credit: number;
  description: string;
  /** Đối tượng công nợ cấp dòng (tự gắn theo tiền tố TK 131/331/141/334). */
  party_type?: string | null;
  party_id?: string | null;
  /** Dimension quản trị (Phase 4) — chỉ dùng cho TK chi phí 6xx/8xx. */
  cost_center_id?: string | null;
  expense_item_id?: string | null;
};

/** Tài khoản chọn được (is_group=0, active) — seed cho LinkField (khớp AccountLite). */
export type AccountOption = {
  id: string;
  account_code: string;
  account_number: string | null;
  account_name: string;
};

let _seq = 0;
/** Tạo 1 dòng trống với key duy nhất. */
export function emptyLine(): JournalLine {
  _seq += 1;
  const rnd = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return { key: `ln_${_seq}_${rnd}`, account_id: "", debit: 0, credit: 0, description: "" };
}

/* --------------------------------------------------------------------------
 * Ô nhập inline (cell-inp của VoucherGrid.vue): trong suốt, focus → viền primary
 * + ring + nền surface. Dùng state cục bộ để mô phỏng :focus (không đụng CSS).
 * ------------------------------------------------------------------------ */
function CellInput({
  value, onChange, onKeyDown, disabled, placeholder, title,
  align = "left", weight = 400, muted = false,
}: {
  value: string;
  onChange: (v: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  align?: "left" | "right";
  weight?: number;
  muted?: boolean;
}) {
  const [foc, setFoc] = useState(false);
  return (
    <input
      value={value}
      disabled={disabled}
      title={title}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      onFocus={() => setFoc(true)}
      onBlur={() => setFoc(false)}
      style={{
        width: "100%", height: 30, borderRadius: 5, padding: "0 7px",
        border: `1px solid ${foc ? "var(--tk-primary)" : "transparent"}`,
        boxShadow: foc ? "0 0 0 3px var(--tk-primary-ring)" : "none",
        background: foc ? "var(--tk-surface)" : "transparent",
        color: muted ? "var(--tk-muted)" : "var(--tk-text)",
        fontSize: muted ? "12.5px" : 13, fontWeight: weight, fontFamily: "inherit",
        outline: "none", textAlign: align, fontVariantNumeric: "tabular-nums",
        opacity: disabled ? 0.55 : 1,
      }}
    />
  );
}

/** Ô nhập tiền (INTEGER đồng) — inline, canh phải, phân cách nghìn. */
function MoneyCell({
  value, disabled, onChange, onKeyDown,
}: {
  value: number;
  disabled?: boolean;
  onChange: (n: number) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <CellInput
      value={formatMoneyInput(value)}
      disabled={disabled}
      onChange={(s) => onChange(parseMoney(s))}
      onKeyDown={onKeyDown}
      align="right"
      weight={500}
    />
  );
}

/**
 * Ô chọn tài khoản kiểu ERPNext: LinkField accounts (lọc is_group=0, active) + tạo
 * nhanh COA. Tìm không thấy → "Tạo tài khoản '<từ khoá>'" → form gốc → tạo TK chi
 * tiết (lockIsGroup) → tự chọn. Trả kèm bản ghi để suy loại đối tượng theo tiền tố.
 */
function AccountLink({
  value, seed, disabled, onSelect,
}: {
  value: string;
  seed?: AccountLite[];
  disabled?: boolean;
  onSelect: (id: string, record?: AccountLite) => void;
}) {
  return (
    <LinkField<AccountLite>
      resource="accounts"
      value={value}
      onChange={(id, rec) => onSelect(id, rec)}
      params={{ is_group: "0", status: "active" }}
      seedRecords={seed}
      renderOption={renderAccountOption}
      placeholder="Chọn tài khoản"
      searchPlaceholder="Tìm số hiệu / tên tài khoản…"
      emptyText="Không tìm thấy tài khoản."
      createLabel="Tạo tài khoản"
      disabled={disabled}
      createForm={(query, onCreated) => (
        <AccountFormDialog mode="create" defaultName={query} defaultIsGroup={false} lockIsGroup onSaved={(rec) => onCreated(rec)} />
      )}
    />
  );
}

export type JournalGridProps = {
  lines: JournalLine[];
  onChange: (lines: JournalLine[]) => void;
  /** Tài khoản đã nạp sẵn (seed cho picker — hiện nhãn tức thì, LinkField vẫn tự search server). */
  accounts: AccountOption[];
  /** Giữ tương thích chữ ký cũ (không còn dùng — LinkField tự tải). */
  accountsLoading?: boolean;
  /** Chỉ đọc (chứng từ đã ghi sổ / hủy / chờ duyệt). */
  disabled?: boolean;
  /** Bố cục thẻ dọc cho mobile. */
  mobile?: boolean;
  /** Hiện tên tài khoản đầy đủ dưới ô chọn (Switch "Hiển thị tài khoản" — doc 44 §D.7). */
  showAccountName?: boolean;
  /** Bật cột "Đối tượng" tự gắn theo tiền tố TK 131/331/141/334 (mặc định bật). */
  enablePartyColumn?: boolean;
  /** Bật cột dimension "Khoản mục / ĐT chi phí" cho TK 6xx/8xx (VoucherForm bật, OpeningBalance tắt). */
  enableCostDimension?: boolean;
};

const X_ICON = (
  <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M5 5l10 10M15 5L5 15" /></svg>
);
const PLUS_ICON = (
  <svg viewBox="0 0 20 20" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>
);

/**
 * JournalGrid — lưới hạch toán Nợ/Có dùng chung (doc 44 §D.7).
 * Ràng buộc UX: mỗi dòng chỉ nhập Nợ HOẶC Có (gõ bên này khóa bên kia);
 * ép ≥1 dòng (không xóa dòng cuối cùng); account picker chỉ TK is_group=0;
 * cột "Đối tượng" tự gắn Party theo tiền tố TK; Enter ở dòng cuối → thêm dòng.
 */
export function JournalGrid({
  lines,
  onChange,
  accounts,
  disabled,
  mobile,
  showAccountName = false,
  enablePartyColumn = true,
  enableCostDimension = false,
}: JournalGridProps) {
  const [hoverRow, setHoverRow] = useState<number | null>(null);
  const currentId = useCompanyStore((s) => s.currentId);

  // Danh mục dimension — chỉ tải khi bật (VoucherForm); không chặn nếu thiếu quyền.
  const expenseItemsQuery = useQuery({
    queryKey: ["expense-items", currentId], enabled: !!currentId && enableCostDimension, retry: false, staleTime: 60_000,
    queryFn: () => api.get<{ items: LookupOpt[] }>("/expense-items", { status: "active", limit: 500 }),
  });
  const costCentersQuery = useQuery({
    queryKey: ["cost-centers", currentId], enabled: !!currentId && enableCostDimension, retry: false, staleTime: 60_000,
    queryFn: () => api.get<{ items: LookupOpt[] }>("/cost-centers", { status: "active", limit: 500 }),
  });
  const expenseItems = expenseItemsQuery.data?.items ?? [];
  const costCenters = costCentersQuery.data?.items ?? [];

  const patch = (key: string, part: Partial<JournalLine>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...part } : l)));

  // Gõ Nợ (>0) → xóa Có; gõ Có (>0) → xóa Nợ (giữ bất biến 1 vế).
  const setDebit = (key: string, n: number) => patch(key, { debit: n, credit: n > 0 ? 0 : lines.find((l) => l.key === key)?.credit ?? 0 });
  const setCredit = (key: string, n: number) => patch(key, { credit: n, debit: n > 0 ? 0 : lines.find((l) => l.key === key)?.debit ?? 0 });

  // Số hiệu TK của dòng (ưu tiên field đã lưu, fallback tra seed theo id).
  const accNumberOf = (l: JournalLine): string | null =>
    l.account_number ?? accounts.find((a) => a.id === l.account_id)?.account_number ?? null;

  /** Chọn tài khoản: lưu số hiệu/tên + reset đối tượng khi loại TK đổi (131↔331↔…). */
  function selectAccount(key: string, id: string, rec?: AccountLite) {
    onChange(
      lines.map((l) => {
        if (l.key !== key) return l;
        const number = rec?.account_number ?? accounts.find((a) => a.id === id)?.account_number ?? null;
        const name = rec?.account_name ?? accounts.find((a) => a.id === id)?.account_name ?? null;
        const reqType = partyTypeForAccount(number);
        // Loại đối tượng không còn khớp → bỏ đối tượng đã gắn.
        const drop = !reqType || (l.party_type != null && l.party_type !== reqType);
        return {
          ...l,
          account_id: id,
          account_number: number,
          account_name: name,
          party_type: drop ? null : l.party_type ?? null,
          party_id: drop ? null : l.party_id ?? null,
        };
      }),
    );
  }

  const addLine = () => onChange([...lines, emptyLine()]);
  const removeLine = (key: string) => {
    if (lines.length <= 1) return; // ép ≥1 dòng
    onChange(lines.filter((l) => l.key !== key));
  };
  const clearAll = () => onChange([emptyLine(), emptyLine()]);

  // Enter ở dòng cuối → thêm dòng mới (thao tác nhập liệu kiểu MISA).
  const onRowEnter = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (index === lines.length - 1) addLine();
    }
  };

  const canRemove = lines.length > 1 && !disabled;

  // Ô chọn dimension (Khoản mục CP + Đối tượng tập hợp CP) — chỉ hiện cho TK 6xx/8xx.
  const dimSelect: React.CSSProperties = { width: "100%", height: 28, border: "1px solid var(--tk-border)", borderRadius: 5, padding: "0 6px", fontSize: "11.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  const dimCell = (l: JournalLine) => {
    if (!isExpenseAccount(accNumberOf(l))) return <span style={{ fontSize: "12.5px", color: "var(--tk-faint)" }}>—</span>;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <select value={l.expense_item_id ?? ""} disabled={disabled} onChange={(e) => patch(l.key, { expense_item_id: e.target.value || null })} style={dimSelect} title="Khoản mục chi phí">
          <option value="">— Khoản mục —</option>
          {expenseItems.map((x) => <option key={x.id} value={x.id}>{x.code} - {x.name}</option>)}
        </select>
        <select value={l.cost_center_id ?? ""} disabled={disabled} onChange={(e) => patch(l.key, { cost_center_id: e.target.value || null })} style={dimSelect} title="Đối tượng tập hợp chi phí">
          <option value="">— Đối tượng CP —</option>
          {costCenters.map((x) => <option key={x.id} value={x.id}>{x.code} - {x.name}</option>)}
        </select>
      </div>
    );
  };

  // Ô chọn đối tượng công nợ theo dòng (chỉ hiện khi TK cần đối tượng).
  const partyCell = (l: JournalLine) => {
    const reqType = enablePartyColumn ? partyTypeForAccount(accNumberOf(l)) : null;
    if (!reqType) return <span style={{ fontSize: "12.5px", color: "var(--tk-faint)" }}>—</span>;
    return (
      <PartyCombobox
        value={l.party_id ?? null}
        onChange={(id) => patch(l.key, { party_id: id, party_type: reqType })}
        partyType={reqType}
        disabled={disabled}
        showQuickAdd={false}
      />
    );
  };

  // ---- Bố cục mobile: thẻ dọc từng dòng ----
  if (mobile) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {lines.map((l, i) => {
          const reqType = enablePartyColumn ? partyTypeForAccount(accNumberOf(l)) : null;
          return (
            <div key={l.key} style={{ display: "flex", flexDirection: "column", gap: 8, border: "1px solid var(--tk-border)", borderRadius: 10, padding: 12, background: "var(--tk-surface)" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)" }}>Dòng {i + 1}</span>
                {canRemove && (
                  <button type="button" onClick={() => removeLine(l.key)} aria-label="Xóa dòng" style={{ display: "grid", placeItems: "center", width: 26, height: 26, border: "none", borderRadius: 6, background: "transparent", color: "var(--tk-danger)", cursor: "pointer" }}>{X_ICON}</button>
                )}
              </div>
              <AccountLink value={l.account_id} seed={accounts} disabled={disabled} onSelect={(id, rec) => selectAccount(l.key, id, rec)} />
              {showAccountName && l.account_name && (
                <p style={{ margin: 0, fontSize: "11.5px", color: "var(--tk-faint)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{accNumberOf(l)} — {l.account_name}</p>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", color: "var(--tk-muted)", marginBottom: 3 }}>Nợ</label>
                  <div style={{ border: "1px solid var(--tk-border)", borderRadius: 7 }}><MoneyCell value={l.debit} disabled={disabled || l.credit > 0} onChange={(n) => setDebit(l.key, n)} /></div>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", color: "var(--tk-muted)", marginBottom: 3 }}>Có</label>
                  <div style={{ border: "1px solid var(--tk-border)", borderRadius: 7 }}><MoneyCell value={l.credit} disabled={disabled || l.debit > 0} onChange={(n) => setCredit(l.key, n)} /></div>
                </div>
              </div>
              {reqType && (
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", color: "var(--tk-muted)", marginBottom: 3 }}>Đối tượng</label>
                  {partyCell(l)}
                </div>
              )}
              {enableCostDimension && isExpenseAccount(accNumberOf(l)) && (
                <div>
                  <label style={{ display: "block", fontSize: "11.5px", color: "var(--tk-muted)", marginBottom: 3 }}>Khoản mục / ĐT chi phí</label>
                  {dimCell(l)}
                </div>
              )}
              <div style={{ border: "1px solid var(--tk-border)", borderRadius: 7 }}>
                <CellInput value={l.description} disabled={disabled} onChange={(v) => patch(l.key, { description: v })} onKeyDown={(e) => onRowEnter(e, i)} placeholder="Diễn giải dòng" />
              </div>
            </div>
          );
        })}
        {!disabled && (
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={addLine} style={addBtnStyle}>{PLUS_ICON}Thêm dòng</button>
            <div style={{ flex: 1 }} />
            <button type="button" onClick={clearAll} style={clearBtnStyle}>Xóa hết dòng</button>
          </div>
        )}
      </div>
    );
  }

  // ---- Bố cục desktop: bảng inline-edit ----
  const th: React.CSSProperties = { padding: "7px 10px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const thR: React.CSSProperties = { ...th, textAlign: "right" };
  const cell: React.CSSProperties = { padding: "3px 4px", borderBottom: "1px solid var(--tk-border)", verticalAlign: "top" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
      <div style={{ border: "1px solid var(--tk-border)", borderRadius: 10, overflow: "visible", background: "var(--tk-surface)" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: (enablePartyColumn ? 900 : 720) + (enableCostDimension ? 200 : 0), borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ ...th, width: 34, padding: "7px 0 7px 14px" }}>#</th>
                <th style={{ ...th, minWidth: 220 }}>Tài khoản</th>
                <th style={{ ...thR, width: 150 }}>Nợ</th>
                <th style={{ ...thR, width: 150 }}>Có</th>
                {enablePartyColumn && <th style={{ ...th, width: 190 }}>Đối tượng</th>}
                {enableCostDimension && <th style={{ ...th, width: 200 }}>Khoản mục / ĐT chi phí</th>}
                <th style={{ ...th, minWidth: 180 }}>Diễn giải</th>
                <th style={{ ...th, width: 40 }} />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr
                  key={l.key}
                  onMouseEnter={() => setHoverRow(i)}
                  onMouseLeave={() => setHoverRow((h) => (h === i ? null : h))}
                  style={{ background: hoverRow === i ? "var(--tk-surface2)" : "transparent" }}
                >
                  <td style={{ ...cell, padding: "8px 0 3px 14px", color: "var(--tk-faint)", fontSize: 12, fontVariantNumeric: "tabular-nums" }}>{i + 1}</td>
                  <td style={{ ...cell, minWidth: 220 }}>
                    <AccountLink value={l.account_id} seed={accounts} disabled={disabled} onSelect={(id, rec) => selectAccount(l.key, id, rec)} />
                    {showAccountName && l.account_name && (
                      <p style={{ margin: "3px 0 0", fontSize: "11.5px", color: "var(--tk-faint)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{accNumberOf(l)} — {l.account_name}</p>
                    )}
                  </td>
                  <td style={cell}><MoneyCell value={l.debit} disabled={disabled || l.credit > 0} onChange={(n) => setDebit(l.key, n)} onKeyDown={(e) => onRowEnter(e, i)} /></td>
                  <td style={cell}><MoneyCell value={l.credit} disabled={disabled || l.debit > 0} onChange={(n) => setCredit(l.key, n)} onKeyDown={(e) => onRowEnter(e, i)} /></td>
                  {enablePartyColumn && <td style={{ ...cell, minWidth: 180 }}>{partyCell(l)}</td>}
                  {enableCostDimension && <td style={{ ...cell, width: 200, verticalAlign: "middle" }}>{dimCell(l)}</td>}
                  <td style={{ ...cell, minWidth: 180 }}>
                    <CellInput value={l.description} disabled={disabled} onChange={(v) => patch(l.key, { description: v })} onKeyDown={(e) => onRowEnter(e, i)} placeholder="Diễn giải…" muted />
                  </td>
                  <td style={{ ...cell, padding: "6px 8px", textAlign: "center" }}>
                    {canRemove && (
                      <button
                        type="button"
                        onClick={() => removeLine(l.key)}
                        aria-label="Xóa dòng"
                        title="Xóa dòng"
                        style={{ display: "inline-grid", placeItems: "center", width: 24, height: 24, border: "none", borderRadius: 5, background: hoverRow === i ? "var(--tk-danger-soft)" : "transparent", color: hoverRow === i ? "var(--tk-danger)" : "var(--tk-faint)", cursor: "pointer", opacity: hoverRow === i ? 1 : 0, transition: "opacity .12s" }}
                      >
                        {X_ICON}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!disabled && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", borderTop: "1px solid var(--tk-border)" }}>
            <button type="button" onClick={addLine} style={addBtnStyle}>{PLUS_ICON}Thêm dòng</button>
            <div style={{ flex: 1 }} />
            <span style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>Enter ở dòng cuối để thêm dòng · mỗi dòng chỉ ghi Nợ hoặc Có</span>
            <button type="button" onClick={clearAll} style={clearBtnStyle}>Xóa hết dòng</button>
          </div>
        )}
      </div>
    </div>
  );
}

const addBtnStyle: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: 6, height: 28, padding: "0 11px",
  border: "1px dashed var(--tk-border2)", borderRadius: 7, background: "transparent",
  color: "var(--tk-muted)", fontSize: 12, fontWeight: 500, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
};
const clearBtnStyle: React.CSSProperties = {
  height: 28, padding: "0 11px", border: "none", borderRadius: 7, background: "transparent",
  color: "var(--tk-faint)", fontSize: 12, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
};

/** Tổng Nợ / Có / chênh lệch từ danh sách dòng (INTEGER). */
export function sumJournal(lines: JournalLine[]): { totalDebit: number; totalCredit: number; diff: number; balanced: boolean } {
  let totalDebit = 0;
  let totalCredit = 0;
  for (const l of lines) {
    totalDebit += l.debit;
    totalCredit += l.credit;
  }
  const diff = totalDebit - totalCredit;
  return { totalDebit, totalCredit, diff, balanced: diff === 0 && totalDebit > 0 };
}
