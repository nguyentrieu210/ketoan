import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { PanelLeftClose, PanelLeft, Search, LogOut, Calculator, ChevronDown, Bell, CalendarRange } from "lucide-react";
import { api } from "@/lib/apiClient";
import { useAuthStore } from "@/stores/auth";
import { useCompanyStore } from "@/stores/company";
import { useCompanies } from "@/hooks/useCompanies";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { visibleNav } from "./nav";
import { ThemeToggle } from "./ThemeToggle";
import { CompanySwitcher } from "./CompanySwitcher";
import { BottomNav } from "./BottomNav";
import { CommandPalette } from "./CommandPalette";

const SIDEBAR_KEY = "kt_sidebar_collapsed";

export function AppShell() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const resetCompany = useCompanyStore((s) => s.reset);
  const currentId = useCompanyStore((s) => s.currentId);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(SIDEBAR_KEY) === "1"; } catch { return false; }
  });
  const [cmdOpen, setCmdOpen] = useState(false);
  const roles = user?.roles ?? [];
  const nav = visibleNav(roles);

  // Bootstrap: nạp công ty user được gán (tự chọn công ty hiện hành).
  useCompanies();

  // Năm tài chính hiện hành (hiển thị ở topbar — doc 44 §A.3).
  const fyQuery = useQuery({
    queryKey: ["fiscal-years", currentId],
    enabled: !!currentId,
    staleTime: 120_000,
    queryFn: () => api.get<{ items: Array<{ id: string; code: string; status: string }> }>("/fiscal-years"),
  });
  const fiscalYears = fyQuery.data?.items ?? [];
  const currentFy = fiscalYears[0];

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCmdOpen((v) => !v); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  function toggleCollapsed() {
    setCollapsed((v) => {
      const next = !v;
      try { localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0"); } catch { /* ignore */ }
      return next;
    });
  }

  async function logout() {
    try { await api.post("/auth/logout"); } catch { /* ignore */ }
    useAuthStore.getState().logout();
    resetCompany();
    navigate("/login");
  }

  const userMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="gap-2">
          <span className="grid size-7 place-items-center rounded-full bg-primary/12 text-xs font-semibold text-primary">
            {(user?.full_name ?? "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="hidden max-w-32 truncate text-sm sm:inline">{user?.full_name}</span>
          <ChevronDown className="size-4 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <div className="font-medium">{user?.full_name}</div>
          <div className="text-xs text-muted-foreground">{user?.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled>Hồ sơ & đổi mật khẩu (đang xây)</DropdownMenuItem>
        <DropdownMenuItem onClick={() => void logout()} className="text-danger">
          <LogOut className="size-4" /> Đăng xuất
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="flex min-h-dvh bg-background">
      {/* Sidebar desktop */}
      <aside className={cn("hidden shrink-0 flex-col border-r border-border bg-surface lg:flex", collapsed ? "w-16" : "w-64")}>
        <div className={cn("flex h-14 items-center gap-2 border-b border-border px-4", collapsed && "justify-center px-0")}>
          <Calculator className="size-6 shrink-0 text-primary" />
          {!collapsed && <span className="truncate font-semibold">Toka Kế toán</span>}
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2">
          {nav.map((it) => (
            <NavLink
              key={it.to}
              to={it.to}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  collapsed && "justify-center px-0",
                )
              }
              title={collapsed ? it.label : undefined}
            >
              <it.icon className="size-5 shrink-0" />
              {!collapsed && (
                <span className="flex flex-1 items-center truncate">
                  {it.label}
                  {it.soon && <span className="ml-auto rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">soon</span>}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-border p-2">
          <Button variant="ghost" size="sm" className="w-full justify-center" onClick={toggleCollapsed}>
            {collapsed ? <PanelLeft className="size-4" /> : <><PanelLeftClose className="size-4" /> Thu gọn</>}
          </Button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-border bg-surface/90 px-3 backdrop-blur sm:px-4">
          <span className="flex items-center gap-2 font-semibold lg:hidden">
            <Calculator className="size-5 text-primary" />
          </span>
          <CompanySwitcher />
          {/* Năm tài chính hiện hành (chọn năm — doc 44 §A.3) */}
          {currentFy && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="hidden gap-1.5 sm:inline-flex">
                  <CalendarRange className="size-4 opacity-70" />
                  <span className="text-sm font-medium">Niên độ {currentFy.code}</span>
                  <ChevronDown className="size-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                <DropdownMenuLabel>Năm tài chính</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {fiscalYears.map((fy) => (
                  <DropdownMenuItem key={fy.id} className="justify-between">
                    Niên độ {fy.code}
                    {fy.status === "closed" && <Badge variant="secondary" className="text-[10px]">đã đóng</Badge>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <button
            onClick={() => setCmdOpen(true)}
            className="ml-auto hidden items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent/40 sm:flex"
          >
            <Search className="size-4" /> Tìm nhanh <kbd className="ml-2 rounded border border-border px-1 text-[10px]">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1 sm:ml-0">
            {/* Chuông thông báo (in-app) — khung, doc 44 §A.3 */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="relative">
                  <Bell className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>Thông báo</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="px-2 py-6 text-center text-sm text-muted-foreground">Chưa có thông báo mới.</div>
              </DropdownMenuContent>
            </DropdownMenu>
            <ThemeToggle />
            {userMenu}
          </div>
        </header>

        <main className="min-w-0 flex-1 overflow-x-hidden px-4 py-5 pb-24 sm:px-6 lg:pb-8">
          <Outlet />
        </main>
      </div>

      <BottomNav roles={roles} onCommand={() => setCmdOpen(true)} />
      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} roles={roles} />
    </div>
  );
}
