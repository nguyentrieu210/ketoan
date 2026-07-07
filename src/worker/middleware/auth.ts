import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv } from "../types";
import { ApiError } from "../lib/errors";
import { getSessionUser } from "../lib/session";
import { loadRoleCodes, loadPerms } from "../lib/permissions";

/** Cookie phiên (HttpOnly). Client cũng có thể gửi Authorization: Bearer <token>. */
export const SESSION_COOKIE = "kt_sid";

/** Lấy token thô từ Authorization: Bearer ... hoặc cookie phiên. */
function readToken(c: Parameters<MiddlewareHandler<AppEnv>>[0]): string | null {
  const auth = c.req.header("authorization");
  if (auth && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  return getCookie(c, SESSION_COOKIE) ?? null;
}

/**
 * Xác thực: token → user (PLATFORM_DB) + roles hiệu lực + perms vào context.
 * Auth/RBAC/session đều ở PLATFORM_DB (tách khỏi CUSTOMER_DB nghiệp vụ).
 */
export const authMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = readToken(c);
  if (!token) throw new ApiError("UNAUTHENTICATED", 401);
  const db = c.env.PLATFORM_DB;
  const base = await getSessionUser(db, token);
  if (!base) throw new ApiError("UNAUTHENTICATED", 401);
  const roles = await loadRoleCodes(db, base.id);
  const perms = await loadPerms(db, base.id);
  c.set("user", { ...base, roles });
  c.set("perms", perms);
  c.set("sessionToken", token);
  await next();
};
