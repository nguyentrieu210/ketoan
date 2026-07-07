import { useNavigate } from "react-router-dom";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { visibleNav } from "./nav";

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
              <it.icon className="size-4" /> {it.label}
              {it.soon && <span className="ml-auto text-xs text-muted-foreground">đang xây</span>}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Hành động">
          <CommandItem value="Danh muc tai khoan COA he thong tai khoan" onSelect={() => { onOpenChange(false); navigate("/danh-muc/tai-khoan"); }}>
            Mở Hệ thống tài khoản (COA)
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
