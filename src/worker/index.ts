import { Hono } from "hono";

type Env = { PLATFORM_DB: D1Database; CUSTOMER_DB: D1Database; FILES: R2Bucket; APP_VERSION?: string };
const app = new Hono<{ Bindings: Env }>();

// Health THẬT: SELECT 1 trên cả 2 DB + R2 head (smoke test mới có ý nghĩa — RULES.md).
app.get("/api/health", async (c) => {
  const out: Record<string, string> = { version: c.env.APP_VERSION ?? "0.1.0" };
  try { await c.env.PLATFORM_DB.prepare("SELECT 1").first(); out.platform_db = "ok"; } catch { out.platform_db = "fail"; }
  try { await c.env.CUSTOMER_DB.prepare("SELECT 1").first(); out.customer_db = "ok"; } catch { out.customer_db = "fail"; }
  try { await c.env.FILES.head("__health__"); out.r2 = "ok"; } catch { out.r2 = "fail"; /* head key thiếu = null (không throw); throw = R2 lỗi thật */ }
  const ok = out.platform_db === "ok" && out.customer_db === "ok";
  return c.json({ ok, data: out }, ok ? 200 : 503);
});

// TODO (PHA 5): auth, permission server-side, crudFactory, license check, /api/platform/* (HMAC).
app.get("/api/*", (c) => c.json({ ok: false, error: { code: "NOT_FOUND", message: "Chưa cài route" } }, 404));

export default app;
