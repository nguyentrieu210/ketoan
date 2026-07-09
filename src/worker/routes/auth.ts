import { Hono } from "hono";
import { setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one } from "../lib/db";
import { verifyPassword } from "../lib/password";
import { createSession, revokeSession } from "../lib/session";
import { loadRoleCodes, loadPerms } from "../lib/permissions";
import { parseBody } from "../lib/validate";
import { authMiddleware, SESSION_COOKIE } from "../middleware/auth";

type UserRow = {
  id: string;
  email: string;
  full_name: string;
  status: string;
  password_hash: string;
};

const publicUser = (u: { id: string; email: string; full_name: string; status: string }, roles: string[]) => ({
  id: u.id,
  email: u.email,
  full_name: u.full_name,
  status: u.status,
  roles,
});

function cookieOpts(url: string) {
  const secure = url.startsWith("https://");
  return {
    httpOnly: true,
    sameSite: "Lax" as const,
    secure,
    path: "/",
    maxAge: 8 * 60 * 60, // khớp SESSION_TTL_MS
  };
}

export const authRoutes = new Hono<AppEnv>();

// ---------------------------------------------------------------------------
// POST /api/auth/login — email + password → session token (+ cookie HttpOnly).
// ---------------------------------------------------------------------------
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRoutes.post("/login", async (c) => {
  const { email, password } = await parseBody(c, loginSchema);
  const db = c.env.PLATFORM_DB;
  const u = await one<UserRow>(
    db,
    "SELECT id, email, full_name, status, password_hash FROM users WHERE email = ? AND deleted_at IS NULL",
    email.toLowerCase().trim(),
  );
  // Chống user-enumeration: verify mật khẩu TRƯỚC và trả lỗi CHUNG cho cả "không có user" lẫn
  // "sai mật khẩu"; chỉ tiết lộ trạng thái khóa/vô hiệu SAU khi mật khẩu đã đúng.
  const valid = u ? await verifyPassword(password, u.password_hash, c.env.PASSWORD_SALT ?? "") : false;
  if (!u || !valid) throw new ApiError("INVALID_CREDENTIALS", 401);
  if (u.status === "locked") throw new ApiError("ACCOUNT_LOCKED", 403);
  if (u.status !== "active") throw new ApiError("ACCOUNT_INACTIVE", 403);

  const { token, expiresAt } = await createSession(db, u.id);
  setCookie(c, SESSION_COOKIE, token, cookieOpts(c.req.url));
  const roles = await loadRoleCodes(db, u.id);
  const perms = await loadPerms(db, u.id);
  return ok(c, { token, expires_at: expiresAt, user: publicUser(u, roles), perms });
});

// ---------------------------------------------------------------------------
// GET /api/auth/me — user + perms hiện tại.
// ---------------------------------------------------------------------------
authRoutes.get("/me", authMiddleware, async (c) => {
  return ok(c, { user: c.get("user"), perms: c.get("perms") });
});

// ---------------------------------------------------------------------------
// POST /api/auth/logout — thu hồi phiên + xóa cookie.
// ---------------------------------------------------------------------------
authRoutes.post("/logout", authMiddleware, async (c) => {
  await revokeSession(c.env.PLATFORM_DB, c.get("sessionToken"));
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return ok(c, { ok: true });
});
