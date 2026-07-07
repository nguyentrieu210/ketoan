import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../types";
import { ApiError } from "../lib/errors";
import { one } from "../lib/db";

/**
 * Kiểm user có phạm vi 1 company trong user_companies (PLATFORM_DB):
 * khớp company_id cụ thể HOẶC company_id='*' (mọi công ty trong instance).
 */
export async function userHasCompany(
  platformDb: D1Database,
  userId: string,
  companyId: string,
): Promise<boolean> {
  const row = await one<{ n: number }>(
    platformDb,
    "SELECT 1 AS n FROM user_companies WHERE user_id = ? AND (company_id = ? OR company_id = '*') LIMIT 1",
    userId, companyId,
  );
  return !!row;
}

/**
 * resolveCompany: đọc company đang làm việc từ header X-Company-Id
 * (fallback query/body ?company_id để tiện gọi API), verify:
 *   1) user được phân quyền (user_companies) → 403 COMPANY_FORBIDDEN
 *   2) company tồn tại & chưa xóa mềm (CUSTOMER_DB) → 404 COMPANY_NOT_FOUND
 * Thành công → c.set('companyId', ...). Đặt SAU authMiddleware.
 */
export const resolveCompany: MiddlewareHandler<AppEnv> = async (c, next) => {
  const raw =
    c.req.header("x-company-id") ??
    c.req.query("company_id") ??
    null;
  if (!raw || !raw.trim()) throw new ApiError("X_COMPANY_ID_REQUIRED", 400);
  const companyId = raw.trim();

  const user = c.get("user");
  const allowed = await userHasCompany(c.env.PLATFORM_DB, user.id, companyId);
  if (!allowed) throw new ApiError("COMPANY_FORBIDDEN", 403);

  const exists = await one<{ id: string }>(
    c.env.CUSTOMER_DB,
    "SELECT id FROM companies WHERE id = ? AND deleted_at IS NULL",
    companyId,
  );
  if (!exists) throw new ApiError("COMPANY_NOT_FOUND", 404);

  c.set("companyId", companyId);
  await next();
};
