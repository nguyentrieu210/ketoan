import { create } from "zustand";

/** User phiên (khớp AuthUser backend — không bao giờ gồm password_hash). */
export type SessionUser = {
  id: string;
  email: string;
  full_name: string;
  status: string;
  roles: string[];
};

/** Quyền hiệu lực trên 1 resource (đã HỢP union các role) — khớp ResourcePerm backend. */
export type ResourcePerm = {
  resource: string;
  view: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
  approve: boolean;
  post: boolean;
};

export type PermAction = "view" | "create" | "update" | "delete" | "approve" | "post";

const TOKEN_KEY = "kt_token";

type AuthState = {
  token: string | null;
  user: SessionUser | null;
  perms: ResourcePerm[];
  ready: boolean;
  sessionExpired: boolean;
  /** Sau login: lưu token + user + perms. */
  setSession: (token: string, user: SessionUser, perms: ResourcePerm[]) => void;
  /** Sau GET /auth/me: cập nhật user + perms (giữ token). */
  setAuth: (user: SessionUser, perms: ResourcePerm[]) => void;
  setReady: (v: boolean) => void;
  logout: () => void;
  onSessionExpired: () => void;
};

export const useAuthStore = create<AuthState>((set) => ({
  token: typeof localStorage !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null,
  user: null,
  perms: [],
  ready: false,
  sessionExpired: false,
  setSession: (token, user, perms) => {
    try { localStorage.setItem(TOKEN_KEY, token); } catch { /* ignore */ }
    set({ token, user, perms, sessionExpired: false, ready: true });
  },
  setAuth: (user, perms) => set({ user, perms, ready: true }),
  setReady: (v) => set({ ready: v }),
  logout: () => {
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
    set({ token: null, user: null, perms: [], ready: true });
  },
  onSessionExpired: () => {
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
    set({ token: null, user: null, perms: [], sessionExpired: true });
  },
}));

/** Có quyền (resource, action) không — deny by default. */
export function can(perms: ResourcePerm[], resource: string, action: PermAction): boolean {
  const p = perms.find((x) => x.resource === resource);
  return p ? p[action] : false;
}

export function hasRole(user: SessionUser | null, ...roles: string[]): boolean {
  return !!user && roles.some((r) => user.roles.includes(r));
}
