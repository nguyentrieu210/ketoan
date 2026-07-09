import { useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { LinkField } from "@/components/kit/LinkField";
import { Button } from "@/components/ui/button";
import { renderPartyOption, type PartyType } from "@/components/forms/PartyFormDialog";
import { QuickAddPartyDialog } from "./QuickAddPartyDialog";

/** Bản ghi đối tượng công nợ (GET /parties[] và /parties/:id) — kèm địa chỉ để tự điền. */
export type PartyRecord = {
  id: string;
  code: string;
  name: string;
  party_type?: string | null;
  tax_code?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  status?: string | null;
  // TK công nợ ngầm định (GET /parties/:id trả đủ) — để form chứng từ tự điền dòng đối ứng.
  ar_account_id?: string | null;   // 131 (khách hàng)
  ap_account_id?: string | null;   // 331 (nhà cung cấp)
};

const PARTY_TYPE_LABEL: Record<string, string> = {
  customer: "khách hàng",
  supplier: "nhà cung cấp",
  employee: "nhân viên",
};

const FORM_TYPES = ["customer", "supplier", "employee"] as const;

/** Ép loại đối tượng (có thể null / "other") về 1 trong 3 loại form tạo nhanh chọn được. */
function coerceType(t: string | null | undefined): PartyType {
  return t && (FORM_TYPES as readonly string[]).includes(t) ? (t as PartyType) : "customer";
}

export type PartyComboboxProps = {
  /** id đối tượng đang chọn (controlled). */
  value: string | null | undefined;
  /** Đổi lựa chọn — kèm bản ghi khi biết (để tự điền tên/địa chỉ). */
  onChange: (id: string, record?: PartyRecord) => void;
  /** Lọc GET /parties?party_type= (vd dòng TK 131 → customer). Bỏ trống = mọi loại. */
  partyType?: string;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  /** Hiện nút "+" (F9) thêm nhanh đối tượng (mặc định bật). */
  showQuickAdd?: boolean;
  /** Bản ghi biết sẵn — hiện nhãn tức thì, đỡ 1 request /:id. */
  seedRecords?: PartyRecord[];
};

/**
 * Combobox tra cứu đối tượng công nợ (doc 44 §D.6) — Popover + Command trên
 * GET /parties?q= (tái dùng LinkField kiểu ERPNext) + nút "+" (F9) thêm nhanh.
 * Chọn xong trả cả bản ghi để nơi gọi tự điền Tên / Địa chỉ (readonly).
 */
export function PartyCombobox({
  value,
  onChange,
  partyType,
  disabled,
  placeholder,
  className,
  showQuickAdd = true,
  seedRecords,
}: PartyComboboxProps) {
  const [quickOpen, setQuickOpen] = useState(false);
  const label = partyType ? PARTY_TYPE_LABEL[partyType] ?? "đối tượng" : "đối tượng";

  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <LinkField<PartyRecord>
        resource="parties"
        value={value ?? null}
        onChange={(id, rec) => onChange(id, rec)}
        params={partyType ? { party_type: partyType } : undefined}
        seedRecords={seedRecords}
        renderOption={renderPartyOption}
        placeholder={placeholder ?? `Chọn ${label}`}
        searchPlaceholder={`Tìm ${label} theo mã / tên…`}
        emptyText={`Không tìm thấy ${label}.`}
        allowCreate={false}
        disabled={disabled}
        createForm={() => null}
        className="flex-1"
      />
      {showQuickAdd && (
        <>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-9 shrink-0"
            disabled={disabled}
            title="Thêm nhanh đối tượng (F9)"
            aria-label="Thêm nhanh đối tượng"
            onClick={() => setQuickOpen(true)}
          >
            <Plus className="size-4" />
          </Button>
          <QuickAddPartyDialog
            open={quickOpen}
            onOpenChange={setQuickOpen}
            defaultType={coerceType(partyType)}
            onCreated={(rec) => onChange(rec.id, rec)}
          />
        </>
      )}
    </div>
  );
}
