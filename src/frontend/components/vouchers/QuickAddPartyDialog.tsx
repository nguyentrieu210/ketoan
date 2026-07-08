import { Dialog } from "@/components/ui/dialog";
import { PartyFormDialog, type PartyLite, type PartyType } from "@/components/forms/PartyFormDialog";
import type { PartyRecord } from "./PartyCombobox";

export type QuickAddPartyDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Loại đối tượng gợi ý sẵn khi tạo nhanh (theo loại phiếu / tiền tố TK). */
  defaultType?: PartyType;
  /** Điền sẵn tên (từ khoá đang gõ ở combobox). */
  defaultName?: string;
  /** Gọi sau khi POST /parties thành công — nơi gọi tự chọn đối tượng vừa tạo. */
  onCreated: (record: PartyRecord) => void;
};

/**
 * Thêm nhanh đối tượng công nợ (doc 44 §D.9) — nút "+" / phím F9 ở combobox.
 * Bọc lại <PartyFormDialog> (POST /parties) trong <Dialog> điều khiển; lưu xong
 * trả bản ghi để nơi gọi gán vào field hiện tại và đóng dialog.
 */
export function QuickAddPartyDialog({
  open,
  onOpenChange,
  defaultType = "customer",
  defaultName,
  onCreated,
}: QuickAddPartyDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <PartyFormDialog
          mode="create"
          defaultType={defaultType}
          defaultName={defaultName}
          onSaved={(p: PartyLite) => {
            onCreated(p);
            onOpenChange(false);
          }}
        />
      )}
    </Dialog>
  );
}
