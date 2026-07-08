import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { LayoutDashboard, LayoutGrid, Plus, BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils";
import { visibleNav } from "./nav";
import { NavIcon } from "./NavIcon";

/** BottomNav mobile (rule AppWeb): Tổng quan · Danh sách(sheet) · FAB 56px · Báo cáo. */
export function BottomNav({ roles, onCommand }: { roles: string[]; onCommand: () => void }) {
  const navigate = useNavigate();
  const [listOpen, setListOpen] = useState(false);
  const listItems = visibleNav(roles).filter((i) => i.inList !== false);

  const tab = (active: boolean) =>
    cn("flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px]", active ? "text-primary" : "text-muted-foreground");

  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 backdrop-blur lg:hidden">
      {listOpen && (
        <>
          <div className="fixed inset-0 z-10 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setListOpen(false)} />
          <div className="absolute bottom-full left-0 right-0 z-20 rounded-t-2xl border-t border-border bg-surface p-4 shadow-lg animate-in slide-in-from-bottom-2 duration-200">
            <div className="mb-3 text-sm font-semibold">Danh sách màn hình</div>
            <div className="grid grid-cols-4 gap-2">
              {listItems.map((it) => (
                <button
                  key={it.to}
                  onClick={() => { setListOpen(false); navigate(it.to); }}
                  className="flex min-h-12 flex-col items-center gap-1 rounded-lg p-2 text-center hover:bg-accent/50"
                >
                  <NavIcon d={it.d} size={20} className="text-primary" />
                  <span className="line-clamp-2 text-[11px] leading-tight">{it.label}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="relative flex items-stretch">
        <div className="flex flex-1">
          <NavLink to="/tong-quan" className={({ isActive }) => tab(isActive)}>
            <LayoutDashboard className="size-5" /> Tổng quan
          </NavLink>
          <button className={tab(listOpen)} onClick={() => setListOpen((v) => !v)}>
            <LayoutGrid className="size-5" /> Danh sách
          </button>
        </div>

        <button
          onClick={() => { setListOpen(false); onCommand(); }}
          className="mx-1 -mt-6 grid size-14 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background transition-transform active:scale-95"
          aria-label="Tìm nhanh / Lệnh (Ctrl+K)"
        >
          <Plus className="size-7" />
        </button>

        <div className="flex flex-1">
          <NavLink to="/bao-cao" className={({ isActive }) => tab(isActive)}>
            <BarChart3 className="size-5" /> Báo cáo
          </NavLink>
          <span className="flex-1" />
        </div>
      </div>
    </nav>
  );
}
