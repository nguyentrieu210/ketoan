import { useNavigate } from "react-router-dom";
import { ReceiptText, FilePlus2, ArrowRightLeft, Lock, Scale, ListTree, Building2 } from "lucide-react";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { visibleNav } from "./nav";
import { NavIcon } from "./NavIcon";

/** Bỏ dấu tiếng Việt để cmdk tìm được cả khi gõ không dấu (doc 44 §A.4). */
function deburr(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

export function CommandPalette({ open, onOpenChange, roles }: { open: boolean; onOpenChange: (v: boolean) => void; roles: string[] }) {
  const navigate = useNavigate();
  const items = visibleNav(roles);

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Đi tới màn hình… (Ctrl+K)" />
      <CommandList>
        <CommandEmpty>Không tìm thấy.</CommandEmpty>
        <CommandGroup heading="Màn hình">
          {items.map((it) => (
            <CommandItem
              key={it.to}
              value={`${it.label} ${deburr(it.label)} ${it.to}`}
              onSelect={() => {
                onOpenChange(false);
                navigate(it.to);
              }}
            >
              <NavIcon d={it.d} size={16} /> {it.label}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Tạo chứng từ">
          <CommandItem value="lap phieu thu tien mat RV thu tien" onSelect={() => { onOpenChange(false); navigate("/chung-tu/moi?mode=pt"); }}>
            <ReceiptText className="size-4" /> Lập phiếu thu
          </CommandItem>
          <CommandItem value="lap phieu chi tien PV chi tien" onSelect={() => { onOpenChange(false); navigate("/chung-tu/moi?mode=pc"); }}>
            <ReceiptText className="size-4" /> Lập phiếu chi
          </CommandItem>
          <CommandItem value="lap chung tu nghiep vu khac NVK JV" onSelect={() => { onOpenChange(false); navigate("/chung-tu/moi"); }}>
            <FilePlus2 className="size-4" /> Lập chứng từ NVK
          </CommandItem>
          <CommandItem value="ket chuyen lai lo period allocation" onSelect={() => { onOpenChange(false); navigate("/ket-chuyen"); }}>
            <ArrowRightLeft className="size-4" /> Kết chuyển lãi lỗ
          </CommandItem>
          <CommandItem value="khoa so ky ke toan books closing" onSelect={() => { onOpenChange(false); navigate("/ky-ke-toan"); }}>
            <Lock className="size-4" /> Khóa sổ / Kỳ kế toán
          </CommandItem>
          <CommandItem value="nhap so du dau ky opening balance" onSelect={() => { onOpenChange(false); navigate("/so-du-ban-dau"); }}>
            <Scale className="size-4" /> Nhập số dư đầu kỳ
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Hành động">
          <CommandItem value="Danh muc tai khoan COA he thong tai khoan" onSelect={() => { onOpenChange(false); navigate("/danh-muc/tai-khoan"); }}>
            <ListTree className="size-4" /> Mở Hệ thống tài khoản (COA)
          </CommandItem>
          <CommandItem value="quan ly cong ty phap nhan companies" onSelect={() => { onOpenChange(false); navigate("/cong-ty"); }}>
            <Building2 className="size-4" /> Quản lý công ty
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
