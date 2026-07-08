import type { Context } from "hono";

/**
 * Bindings từ wrangler.toml. KeToan tách 2 D1:
 *  - PLATFORM_DB: users, roles, user_roles, role_permissions, user_companies, sessions, audit_logs.
 *  - CUSTOMER_DB: companies, accounts, ... (dữ liệu nghiệp vụ). KHÔNG FK xuyên DB.
 */
export type Env = {
  PLATFORM_DB: D1Database;
  CUSTOMER_DB: D1Database;
  FILES: R2Bucket;
  APP_VERSION?: string;
  /** Pepper phụ trộn vào mật khẩu (wrangler secret put PASSWORD_SALT). Tùy chọn. */
  PASSWORD_SALT?: string;
  /** Token bảo vệ endpoint /api/setup ở prod (wrangler secret put SETUP_TOKEN). Có set → bắt buộc header X-Setup-Token. */
  SETUP_TOKEN?: string;
};

/** Hành động RBAC — khớp cột can_* của role_permissions. */
export type PermAction = "view" | "create" | "update" | "delete" | "approve" | "post";

/** Quyền hiệu lực trên 1 resource (đã HỢP union các role của user). */
export type ResourcePerm = {
  resource: string;
  view: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
  approve: boolean;
  post: boolean;
};

/** User đã xác thực, gắn vào context sau authMiddleware. Không bao giờ gồm password_hash. */
export type AuthUser = {
  id: string;
  email: string;
  full_name: string;
  status: string;
  /** role_code hiệu lực (union từ user_roles → roles.code). */
  roles: string[];
};

export type Variables = {
  user: AuthUser;
  perms: ResourcePerm[];
  /** Session token thô của request hiện tại (để logout/thu hồi). */
  sessionToken: string;
  /** company_id đang làm việc — set bởi resolveCompany middleware (X-Company-Id). */
  companyId: string;
};

/** Context Hono đã có Bindings + Variables. */
export type AppContext = Context<{ Bindings: Env; Variables: Variables }>;

/** Kiểu app Hono dùng chung cho mọi route module. */
export type AppEnv = { Bindings: Env; Variables: Variables };
