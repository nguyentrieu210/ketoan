import { Plus, Trash2, Eraser } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoneyInput, parseMoney } from "@/shared/format";
import { partyTypeForAccount } from "@/shared/vouchers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LinkField } from "@/components/kit/LinkField";
import { AccountFormDialog, renderAccountOption, type AccountLite } from "@/components/forms/AccountFormDialog";
import { PartyCombobox } from "@/components/vouchers/PartyCombobox";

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

/**
 * Ô chọn tài khoản kiểu ERPNext: LinkField accounts (lọc is_group=0, active) + tạo nhanh.
 * Tìm không thấy → "➕ Tạo tài khoản '<từ khoá>'" → mở form gốc COA → tạo TK CHI TIẾT
 * (lockIsGroup) → tự chọn vào dòng. Trả kèm bản ghi để suy loại đối tượng theo tiền tố.
 */
function AccountLink({
  value,
  seed,
  disabled,
  onSelect,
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

/** Ô nhập tiền (INTEGER đồng): hiển thị phân cách nghìn, canh phải, tabular. */
function MoneyInput({
  value,
  disabled,
  onChange,
  onKeyDown,
  className,
}: {
  value: number;
  disabled?: boolean;
  onChange: (n: number) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  className?: string;
}) {
  return (
    <Input
      inputMode="numeric"
      disabled={disabled}
      value={formatMoneyInput(value)}
      onChange={(e) => onChange(parseMoney(e.target.value))}
      onKeyDown={onKeyDown}
      placeholder="0"
      className={cn("h-9 text-right tabular-nums", className)}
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
};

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
}: JournalGridProps) {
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

  // Ô chọn đối tượng công nợ theo dòng (chỉ hiện khi TK cần đối tượng).
  const partyCell = (l: JournalLine) => {
    const reqType = enablePartyColumn ? partyTypeForAccount(accNumberOf(l)) : null;
    if (!reqType) return <span className="text-xs text-muted-foreground">—</span>;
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

  if (mobile) {
    return (
      <div className="space-y-3">
        {lines.map((l, i) => {
          const reqType = enablePartyColumn ? partyTypeForAccount(accNumberOf(l)) : null;
          return (
            <div key={l.key} className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">Dòng {i + 1}</span>
                {canRemove && (
                  <button type="button" onClick={() => removeLine(l.key)} className="text-danger hover:opacity-80" aria-label="Xóa dòng">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
              <AccountLink value={l.account_id} seed={accounts} disabled={disabled} onSelect={(id, rec) => selectAccount(l.key, id, rec)} />
              {showAccountName && l.account_name && (
                <p className="truncate text-xs text-muted-foreground">{accNumberOf(l)} — {l.account_name}</p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-muted-foreground">Nợ</label>
                  <MoneyInput value={l.debit} disabled={disabled || l.credit > 0} onChange={(n) => setDebit(l.key, n)} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Có</label>
                  <MoneyInput value={l.credit} disabled={disabled || l.debit > 0} onChange={(n) => setCredit(l.key, n)} />
                </div>
              </div>
              {reqType && (
                <div>
                  <label className="text-xs text-muted-foreground">Đối tượng</label>
                  {partyCell(l)}
                </div>
              )}
              <Input
                disabled={disabled}
                value={l.description}
                onChange={(e) => patch(l.key, { description: e.target.value })}
                onKeyDown={(e) => onRowEnter(e, i)}
                placeholder="Diễn giải dòng"
                className="h-9"
              />
            </div>
          );
        })}
        {!disabled && (
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={addLine} className="flex-1 border-dashed">
              <Plus className="size-4" /> Thêm dòng
            </Button>
            <Button type="button" variant="ghost" onClick={clearAll} className="text-muted-foreground hover:text-danger">
              <Eraser className="size-4" /> Xóa hết
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className={cn("w-full text-sm", enablePartyColumn ? "min-w-[900px]" : "min-w-[720px]")}>
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
              <th className="w-10 px-2 py-2 text-center font-medium">#</th>
              <th className="px-2 py-2 font-medium">Tài khoản</th>
              <th className="w-40 px-2 py-2 text-right font-medium">Nợ</th>
              <th className="w-40 px-2 py-2 text-right font-medium">Có</th>
              {enablePartyColumn && <th className="w-52 px-2 py-2 font-medium">Đối tượng</th>}
              <th className="px-2 py-2 font-medium">Diễn giải</th>
              <th className="w-10 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.key} className="border-b border-border last:border-0">
                <td className="px-2 py-1.5 text-center align-top text-muted-foreground tabular-nums">
                  <span className="inline-block pt-2">{i + 1}</span>
                </td>
                <td className="min-w-[16rem] px-2 py-1.5 align-top">
                  <AccountLink value={l.account_id} seed={accounts} disabled={disabled} onSelect={(id, rec) => selectAccount(l.key, id, rec)} />
                  {showAccountName && l.account_name && (
                    <p className="mt-1 truncate text-xs text-muted-foreground">{accNumberOf(l)} — {l.account_name}</p>
                  )}
                </td>
                <td className="px-2 py-1.5 align-top">
                  <MoneyInput value={l.debit} disabled={disabled || l.credit > 0} onChange={(n) => setDebit(l.key, n)} />
                </td>
                <td className="px-2 py-1.5 align-top">
                  <MoneyInput value={l.credit} disabled={disabled || l.debit > 0} onChange={(n) => setCredit(l.key, n)} />
                </td>
                {enablePartyColumn && (
                  <td className="min-w-[13rem] px-2 py-1.5 align-top">{partyCell(l)}</td>
                )}
                <td className="min-w-[12rem] px-2 py-1.5 align-top">
                  <Input
                    disabled={disabled}
                    value={l.description}
                    onChange={(e) => patch(l.key, { description: e.target.value })}
                    onKeyDown={(e) => onRowEnter(e, i)}
                    placeholder="Diễn giải dòng"
                    className="h-9"
                  />
                </td>
                <td className="px-2 py-1.5 text-center align-top">
                  {canRemove && (
                    <button
                      type="button"
                      onClick={() => removeLine(l.key)}
                      className="pt-2 text-muted-foreground hover:text-danger"
                      aria-label="Xóa dòng"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!disabled && (
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={addLine} className="border-dashed">
            <Plus className="size-4" /> Thêm dòng
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={clearAll} className="text-muted-foreground hover:text-danger">
            <Eraser className="size-4" /> Xóa hết
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">Enter ở dòng cuối để thêm dòng</span>
        </div>
      )}
    </div>
  );
}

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
