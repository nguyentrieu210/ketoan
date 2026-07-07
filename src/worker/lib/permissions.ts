import type { PermAction, ResourcePerm } from "../types";
import { all } from "./db";

/**
 * Roles hiệu lực = role_code union từ user_roles → roles (PLATFORM_DB).
 * User kiêm nhiều role => quyền HỢP (OR từng cột can_*).
 */
export async function loadRoleCodes(db: D1Database, userId: string): Promise<string[]> {
  const rows = await all<{ code: string }>(
    db,
    "SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?",
    userId,
  );
  return rows.map((r) => r.code);
}

/**
 * Quyền hiệu lực theo resource: OR (MAX) từng cột can_* trên mọi role của user.
 * Deny by default → resource không có hàng nào = không quyền.
 */
export async function loadPerms(db: D1Database, userId: string): Promise<ResourcePerm[]> {
  const rows = await all<{
    resource: string;
    v: number;
    c: number;
    u: number;
    d: number;
    a: number;
    p: number;
  }>(
    db,
    `SELECT rp.resource            AS resource,
            MAX(rp.can_view)       AS v,
            MAX(rp.can_create)     AS c,
            MAX(rp.can_update)     AS u,
            MAX(rp.can_delete)     AS d,
            MAX(rp.can_approve)    AS a,
            MAX(rp.can_post)       AS p
       FROM role_permissions rp
       JOIN user_roles ur ON ur.role_id = rp.role_id
      WHERE ur.user_id = ?
      GROUP BY rp.resource`,
    userId,
  );
  return rows.map((r) => ({
    resource: r.resource,
    view: !!r.v,
    create: !!r.c,
    update: !!r.u,
    delete: !!r.d,
    approve: !!r.a,
    post: !!r.p,
  }));
}

export function findPerm(perms: ResourcePerm[], resource: string): ResourcePerm | undefined {
  return perms.find((p) => p.resource === resource);
}

/** Có quyền (resource, action) hay không. */
export function can(perms: ResourcePerm[], resource: string, action: PermAction): boolean {
  const p = findPerm(perms, resource);
  return p ? p[action] : false;
}
