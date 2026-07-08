import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useAuthStore } from "@/stores/auth";
import { useCompanyStore } from "@/stores/company";
import { useCompanies } from "@/hooks/useCompanies";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { sidebarNav } from "./nav";
import { NavIcon } from "./NavIcon";
import { ThemeToggle } from "./ThemeToggle";
import { CompanySwitcher } from "./CompanySwitcher";
import { BottomNav } from "./BottomNav";
import { CommandPalette } from "./CommandPalette";

/* ============================================================================
 * AppShell — port PIXEL-FAITHFUL từ App.vue + AppSidebar.vue + AppTopbar.vue
 * (Toka Kế Toán). Sidebar TRẮNG 234/60px, header 52px, nav-btn 31px icon SVG 17px,
 * topbar 52px. Giữ CompanySwitcher/ThemeToggle/CommandPalette/BottomNav; số liệu
 * công ty/niên độ dùng store + REST KeToan (không Frappe).
 * ========================================================================== */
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
  const nav = sidebarNav(roles);

  // Bootstrap: nạp công ty user được gán (tự chọn công ty hiện hành).
  useCompanies();

  // Năm tài chính hiện hành (badge "Dữ liệu năm …" trên topbar).
  const fyQuery = useQuery({
    queryKey: ["fiscal-years", currentId],
    enabled: !!currentId,
    staleTime: 120_000,
    queryFn: () => api.get<{ items: Array<{ id: string; code: string; status: string }> }>("/fiscal-years"),
  });
  const fiscalYears = fyQuery.data?.items ?? [];
  const currentFy = fiscalYears[0];
  const fyYear = new Date().getFullYear();

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCmdOpen((v) => !v); }
      if (e.key === "F3") { e.preventDefault(); setCmdOpen(true); }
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

  const initials = (user?.full_name ?? "TK").split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join("").toUpperCase() || "TK";

  return (
    <div
      className="tk-shell"
      style={{
        display: "flex",
        width: "100%",
        height: "100dvh",
        background: "var(--tk-bg)",
        color: "var(--tk-text)",
        fontSize: "13.5px",
        lineHeight: 1.45,
        overflow: "hidden",
      }}
    >
      {/* ---- Sidebar (desktop) — AppSidebar.vue ---- */}
      <aside
        className="hidden lg:flex"
        style={{
          flexDirection: "column",
          flex: "none",
          width: (collapsed ? 60 : 234) + "px",
          background: "var(--tk-surface)",
          borderRight: "1px solid var(--tk-border)",
          transition: "width .18s ease",
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, height: 52, padding: "0 12px 0 14px", flex: "none" }}>
          <div style={{ width: 26, height: 26, flex: "none", borderRadius: 7, background: "var(--tk-ai-grad)", display: "grid", placeItems: "center", color: "#fff", fontSize: 13, fontWeight: 700 }}>T</div>
          {!collapsed && (
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: "13.5px", fontWeight: 600, letterSpacing: "-.01em", whiteSpace: "nowrap" }}>Toka Kế Toán</div>
            </div>
          )}
        </div>

        <nav style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "6px 8px 12px", display: "flex", flexDirection: "column", gap: 1 }}>
          {nav.map((it) =>
            it.soon ? (
              <button
                key={it.key}
                type="button"
                title={`${it.label} — đang xây`}
                className="tk-nav-btn"
                style={{ marginTop: (it.mt || 0) + "px" }}
                onClick={() => toast.info(`Phân hệ "${it.label}" đang được phát triển.`)}
              >
                <NavIcon d={it.d} size={17} />
                {!collapsed && (
                  <>
                    <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{it.label}</span>
                    <span style={{ fontSize: 10, fontWeight: 600, color: "var(--tk-faint)", border: "1px solid var(--tk-border)", borderRadius: 5, padding: "1px 5px", flex: "none" }}>đang xây</span>
                  </>
                )}
              </button>
            ) : (
              <NavLink
                key={it.key}
                to={it.to}
                title={it.label}
                className={({ isActive }) => "tk-nav-btn" + (isActive ? " active" : "")}
                style={{ marginTop: (it.mt || 0) + "px" }}
              >
                <NavIcon d={it.d} size={17} />
                {!collapsed && <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{it.label}</span>}
              </NavLink>
            ),
          )}
        </nav>

        <div style={{ flex: "none", padding: 8, borderTop: "1px solid var(--tk-border)" }}>
          <button type="button" title="Thu gọn menu" className="tk-collapse-btn" onClick={toggleCollapsed}>
            <svg viewBox="0 0 20 20" width="16" height="16" style={{ flex: "none", transform: `rotate(${collapsed ? 180 : 0}deg)`, transition: "transform .18s" }} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
              <path d="M11.5 5L7 10l4.5 5M3.5 3.5v13" />
            </svg>
            {!collapsed && <span>Thu gọn</span>}
          </button>
        </div>
      </aside>

      {/* ---- Cột phải: topbar + main ---- */}
      <div className="tk-main-col" style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        {/* Topbar — AppTopbar.vue */}
        <header
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            height: 52,
            padding: "0 16px",
            background: "var(--tk-surface)",
            borderBottom: "1px solid var(--tk-border)",
            flex: "none",
            position: "relative",
            zIndex: 60,
          }}
        >
          {/* Logo mini (mobile — sidebar ẩn) */}
          <span className="lg:hidden" style={{ display: "flex", alignItems: "center", flex: "none" }}>
            <span style={{ width: 26, height: 26, borderRadius: 7, background: "var(--tk-ai-grad)", display: "grid", placeItems: "center", color: "#fff", fontSize: 13, fontWeight: 700 }}>T</span>
          </span>

          {/* Chọn công ty (component sẵn có) */}
          <CompanySwitcher />

          {/* Năm dữ liệu (Fiscal Year) — ẩn trên mobile */}
          <div className="hidden items-center gap-2 sm:flex" style={{ flex: "none" }}>
            <div style={{ width: 1, height: 18, background: "var(--tk-border)" }} />
            <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="tk-hv2"
                style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 10px", border: "none", borderRadius: 6, background: "transparent", color: "var(--tk-muted)", fontSize: 13, fontWeight: 500, cursor: "pointer", whiteSpace: "nowrap", flex: "none", fontFamily: "inherit" }}
              >
                <span>Dữ liệu năm {currentFy?.code ?? fyYear}</span>
                <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="var(--tk-faint)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M6 8l4 4 4-4" /></svg>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuLabel>Năm tài chính</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {fiscalYears.length === 0 && (
                <div className="px-2 py-3 text-center text-sm text-muted-foreground">Chưa có niên độ.</div>
              )}
              {fiscalYears.map((fy) => (
                <DropdownMenuItem key={fy.id} className="justify-between">
                  Dữ liệu năm {fy.code}
                  {fy.status === "closed" && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">đã đóng</span>}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div style={{ flex: 1 }} />

          {/* Ô tìm kiếm Ctrl+K — ẩn trên mobile (dùng FAB/BottomNav) */}
          <div className="hidden sm:block" style={{ flex: "none" }}>
          <button type="button" className="tk-search-btn" onClick={() => setCmdOpen(true)}>
            <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
            <span style={{ flex: 1, textAlign: "left" }}>Tìm kiếm hoặc gõ lệnh…</span>
            <span style={{ display: "flex", gap: 3 }}>
              <kbd style={{ fontFamily: "inherit", fontSize: "10.5px", fontWeight: 600, padding: "2px 5px", border: "1px solid var(--tk-border)", borderRadius: 4, background: "var(--tk-surface)", color: "var(--tk-faint)" }}>Ctrl</kbd>
              <kbd style={{ fontFamily: "inherit", fontSize: "10.5px", fontWeight: 600, padding: "2px 5px", border: "1px solid var(--tk-border)", borderRadius: 4, background: "var(--tk-surface)", color: "var(--tk-faint)" }}>K</kbd>
            </span>
          </button>
          </div>

          {/* Trợ lý AI (khung — chưa có backend AI) */}
          <div style={{ borderRadius: 99, padding: 1, background: "var(--tk-ai-grad)", flex: "none" }} className="hidden sm:block">
            <button
              type="button"
              className="tk-hv2"
              title="Trợ lý AI"
              style={{ display: "flex", alignItems: "center", gap: 6, height: 30, padding: "0 11px", border: "none", borderRadius: 99, background: "var(--tk-surface)", cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit" }}
              onClick={() => toast.info("Trợ lý AI đang được phát triển.")}
            >
              <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="var(--tk-locked)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 2.5l1.8 5.7 5.7 1.8-5.7 1.8L10 17.5l-1.8-5.7-5.7-1.8 5.7-1.8z" /></svg>
              <span style={{ fontSize: 12, fontWeight: 600, background: "var(--tk-ai-grad)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>Trợ lý AI</span>
            </button>
          </div>

          {/* Theme (component sẵn có) */}
          <ThemeToggle className="tk-icon-btn" />

          {/* Chuông thông báo (khung) */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="tk-icon-btn" title="Thông báo">
                <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><path d="M15.5 14H4.5c1-1.2 1.5-2 1.5-5a4 4 0 118 0c0 3 .5 3.8 1.5 5zM8.5 16.5a1.6 1.6 0 003 0" /></svg>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel>Thông báo</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <div className="px-2 py-6 text-center text-sm text-muted-foreground">Không có thông báo nào.</div>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Avatar */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="tk-avatar-btn" title={user?.full_name ?? "Người dùng"}>
                <span style={{ width: 28, height: 28, borderRadius: 99, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", display: "grid", placeItems: "center", fontSize: "11.5px", fontWeight: 700 }}>{initials}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel>
                <div className="font-medium">{user?.full_name ?? "Người dùng"}</div>
                <div className="text-xs text-muted-foreground">{user?.email ?? "Toka Kế Toán"}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled>Hồ sơ &amp; đổi mật khẩu (đang xây)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void logout()} className="text-danger">Đăng xuất</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <main
          className="min-w-0 flex-1 overflow-auto overflow-x-hidden px-4 py-5 pb-24 sm:px-6 lg:pb-8"
          style={{ position: "relative", minHeight: 0 }}
        >
          <Outlet />
        </main>
      </div>

      <BottomNav roles={roles} onCommand={() => setCmdOpen(true)} />
      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} roles={roles} />
    </div>
  );
}
