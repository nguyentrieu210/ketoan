import type { MiddlewareHandler } from "hono";
import type { AppEnv, PermAction } from "../types";
import { ApiError } from "../lib/errors";
import { can } from "../lib/permissions";

/**
 * Chặn nếu user không có quyền (resource, action) — enforce SERVER-SIDE, deny by default.
 * Đặt SAU authMiddleware.
 */
export function requirePermission(resource: string, action: PermAction): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!can(c.get("perms"), resource, action)) throw new ApiError("PERMISSION_DENIED", 403);
    await next();
  };
}

/** Chặn nếu user không có role_code nào trong danh sách (role-gate bổ sung). */
export function requireRole(...roles: string[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const userRoles = c.get("user").roles;
    if (!roles.some((r) => userRoles.includes(r))) throw new ApiError("PERMISSION_DENIED", 403);
    await next();
  };
}
