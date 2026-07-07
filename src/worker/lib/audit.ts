import { genId } from "./id";
import { nowIso } from "./time";
import { run } from "./db";

/**
 * Ghi PLATFORM_DB.audit_logs (APPEND-ONLY, không bao giờ UPDATE/DELETE).
 * Diff before/after lưu JSON. company_id nullable (thao tác cấp instance).
 * actor_user_id là TEXT (không FK) để audit sống sót kể cả khi user bị xóa.
 */
export async function writeAudit(
  db: D1Database,
  args: {
    action: string; // vd 'company.create', 'account.update'
    actor_user_id: string;
    target_type?: string | null;
    target_id?: string | null;
    company_id?: string | null;
    before?: unknown;
    after?: unknown;
    ip?: string | null;
  },
): Promise<void> {
  await run(
    db,
    `INSERT INTO audit_logs (id, company_id, actor_user_id, action, target_type, target_id, old_json, new_json, ip, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    genId("aud"),
    args.company_id ?? null,
    args.actor_user_id,
    args.action,
    args.target_type ?? null,
    args.target_id ?? null,
    args.before === undefined ? null : JSON.stringify(args.before),
    args.after === undefined ? null : JSON.stringify(args.after),
    args.ip ?? null,
    nowIso(),
  );
}
