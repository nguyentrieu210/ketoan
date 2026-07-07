import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "light", label: "Sáng", icon: Sun },
  { value: "dark", label: "Tối", icon: Moon },
  { value: "system", label: "Theo hệ thống", icon: Monitor },
] as const;

/** Đổi theme 3 chế độ. `variant='menu'` (topbar) hoặc `variant='group'` (segmented). */
export function ThemeToggle({ variant = "menu", className }: { variant?: "menu" | "group"; className?: string }) {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (variant === "group") {
    return (
      <ToggleGroup
        type="single"
        value={mounted ? theme : "system"}
        onValueChange={(v) => v && setTheme(v)}
        className={cn("justify-start", className)}
        aria-label="Chế độ hiển thị"
      >
        {OPTIONS.map((o) => (
          <ToggleGroupItem key={o.value} value={o.value} aria-label={o.label} className="gap-1.5 px-3">
            <o.icon className="size-4" /> {o.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    );
  }

  const Active = mounted && resolvedTheme === "dark" ? Moon : Sun;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Đổi giao diện sáng/tối" className={className}>
          <Active className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {OPTIONS.map((o) => (
          <DropdownMenuItem key={o.value} onClick={() => setTheme(o.value)} className={cn(mounted && theme === o.value && "bg-accent")}>
            <o.icon className="size-4" /> {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
