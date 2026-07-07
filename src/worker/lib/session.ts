import { genId } from "./id";
import { nowIso, expiryIso } from "./time";
import { one, run } from "./db";

/**
 * Phiên đăng nhập trên PLATFORM_DB.sessions.
 * KHÔNG lưu token thô — chỉ lưu token_hash = SHA-256(token). Client giữ token thô
 * (Authorization: Bearer <token> hoặc cookie HttpOnly).
 */
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 giờ

/** User cơ bản lấy từ phiên (chưa gồm roles/perms). */
export type SessionUser = {
  id: string;
  email: string;
  full_name: string;
  status: string;
};

function toHex(buf: Uint8Array): string {
  let s = "";
  for (const b of buf) s += b.toString(16).padStart(2, "0");
  return s;
}

/** Token thô ngẫu nhiên (32 byte → base64url), an toàn cho URL/header. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return toHex(new Uint8Array(digest));
}

/** Tạo phiên: sinh token, lưu hash, trả token thô + hạn. */
export async function createSession(
  db: D1Database,
  userId: string,
): Promise<{ token: string; expiresAt: string }> {
  const token = newToken();
  const tokenHash = await hashToken(token);
  const expiresAt = expiryIso(SESSION_TTL_MS);
  await run(
    db,
    "INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?,?,?,?,?)",
    genId("ses"), userId, tokenHash, expiresAt, nowIso(),
  );
  return { token, expiresAt };
}

/** Lấy user từ token hợp lệ (chưa hết hạn, user chưa xóa mềm & đang active). */
export async function getSessionUser(db: D1Database, token: string): Promise<SessionUser | null> {
  const tokenHash = await hashToken(token);
  const row = await one<SessionUser>(
    db,
    `SELECT u.id, u.email, u.full_name, u.status
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.deleted_at IS NULL`,
    tokenHash, nowIso(),
  );
  if (!row || row.status !== "active") return null;
  return row;
}

/** Thu hồi 1 phiên theo token (logout) — xóa hàng session (không có cột revoked). */
export async function revokeSession(db: D1Database, token: string): Promise<void> {
  await run(db, "DELETE FROM sessions WHERE token_hash = ?", await hashToken(token));
}

/** Thu hồi mọi phiên của 1 user (khóa user / đổi mật khẩu). */
export async function revokeAllForUser(db: D1Database, userId: string): Promise<void> {
  await run(db, "DELETE FROM sessions WHERE user_id = ?", userId);
}
