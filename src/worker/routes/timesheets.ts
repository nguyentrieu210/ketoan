import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all, run } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { parseBody, parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { createLookupRoutes } from "../lib/simpleLookup";

/* ============================================================================
 * CHẤM CÔNG (doc 49 §8): danh mục Ký hiệu chấm công (createLookupRoutes) + bảng
 * chấm công tháng (ký hiệu 31 ngày → tổng công = Σ pay_rate/10000). Không sinh GL
 * (dữ liệu công → dùng cho tính lương). Tổng công tính lại mỗi lần lưu.
 * ========================================================================== */

const RESOURCE = "Voucher";

// --- Danh mục Ký hiệu chấm công ---
export const timesheetSymbolRoutes = createLookupRoutes({
  table: "timesheet_symbols",
  idPrefix: "tss",
  extra: [
    { key: "pay_rate", create: z.coerce.number().int().min(0).max(30000).nullable().optional() },
    { key: "is_default", create: z.coerce.number().int().min(0).max(1).nullable().optional() },
    { key: "is_half_day", create: z.coerce.number().int().min(0).max(1).nullable().optional() },
  ],
});

const SYMBOL_SEED = [
  { code: "+", name: "Đủ công (làm việc)", pay_rate: 10000, is_default: 1, is_half_day: 0 },
  { code: "H", name: "Nửa ngày", pay_rate: 5000, is_default: 0, is_half_day: 1 },
  { code: "P", name: "Nghỉ phép (hưởng lương)", pay_rate: 10000, is_default: 0, is_half_day: 0 },
  { code: "KL", name: "Nghỉ không lương", pay_rate: 0, is_default: 0, is_half_day: 0 },
  { code: "Ô", name: "Ốm (BHXH chi trả)", pay_rate: 0, is_default: 0, is_half_day: 0 },
  { code: "LĐ", name: "Nghỉ lễ (hưởng lương)", pay_rate: 10000, is_default: 0, is_half_day: 0 },
  { code: "CN", name: "Chủ nhật / nghỉ tuần", pay_rate: 0, is_default: 0, is_half_day: 0 },
];

timesheetSymbolRoutes.post("/seed-defaults", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const existing = await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM timesheet_symbols WHERE company_id = ? AND deleted_at IS NULL", companyId);
  if (existing && existing.n > 0) return ok(c, { seeded: 0, skipped: true });
  const now = nowIso();
  for (const s of SYMBOL_SEED) {
    await run(db, `INSERT INTO timesheet_symbols (id, company_id, code, name, pay_rate, is_default, is_half_day, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?, 'active', ?, ?)`,
      genId("tss"), companyId, s.code, s.name, s.pay_rate, s.is_default, s.is_half_day, now, now);
  }
  return ok(c, { seeded: SYMBOL_SEED.length });
});

// --- Bảng chấm công tháng ---
export const timesheetRoutes = new Hono<AppEnv>();
timesheetRoutes.use("*", authMiddleware);
timesheetRoutes.use("*", resolveCompany);

/** Map code ký hiệu → pay_rate (basis ×100). Ký hiệu không tồn tại → 0. */
async function symbolRateMap(db: D1Database, companyId: string): Promise<Map<string, number>> {
  const rows = await all<{ code: string; pay_rate: number | null }>(db, "SELECT code, pay_rate FROM timesheet_symbols WHERE company_id = ? AND deleted_at IS NULL AND status = 'active'", companyId);
  return new Map(rows.map((r) => [r.code, r.pay_rate ?? 0]));
}
function computeWorkDays(days: string[], rates: Map<string, number>): number {
  let total = 0;
  for (const d of days) { const code = (d ?? "").trim(); if (code) total += (rates.get(code) ?? 0) / 10000; }
  return Math.round(total * 100) / 100;
}

const listQuery = z.object({ company_id: z.string().optional(), year: z.coerce.number().int().min(2000).max(2100), month: z.coerce.number().int().min(1).max(12) });

// GET /timesheets?year=&month= — bảng chấm công tháng cho MỌI nhân viên (đã chấm hoặc trống).
timesheetRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, listQuery);
  const employees = await all<{ id: string; code: string; name: string }>(db, "SELECT id, code, name FROM parties WHERE company_id = ? AND party_type = 'employee' AND deleted_at IS NULL ORDER BY code ASC", companyId);
  const sheets = await all<{ employee_id: string; days: string | null; work_days: number }>(db, "SELECT employee_id, days, work_days FROM timesheets WHERE company_id = ? AND year = ? AND month = ?", companyId, q.year, q.month);
  const byEmp = new Map(sheets.map((s) => [s.employee_id, s]));
  const items = employees.map((e) => {
    const s = byEmp.get(e.id);
    let days: string[] = [];
    try { days = s?.days ? JSON.parse(s.days) : []; } catch { days = []; }
    return { employee_id: e.id, employee_code: e.code, employee_name: e.name, days, work_days: s?.work_days ?? 0 };
  });
  return ok(c, { items, year: q.year, month: q.month });
});

// PUT /timesheets — lưu (thay toàn bộ) chấm công tháng cho nhiều nhân viên.
const batchSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  rows: z.array(z.object({
    employee_id: z.string().min(1),
    days: z.array(z.string().trim().max(8)).max(31),
  })).max(500),
});
timesheetRoutes.put("/", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const body = await parseBody(c, batchSchema);
  const rates = await symbolRateMap(db, companyId);
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [];
  let totalWork = 0;
  for (const r of body.rows) {
    const work = computeWorkDays(r.days, rates);
    totalWork += work;
    const existing = await one<{ id: string }>(db, "SELECT id FROM timesheets WHERE company_id = ? AND employee_id = ? AND year = ? AND month = ?", companyId, r.employee_id, body.year, body.month);
    if (existing) {
      stmts.push(db.prepare("UPDATE timesheets SET days = ?, work_days = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(r.days), work, now, existing.id));
    } else {
      stmts.push(db.prepare("INSERT INTO timesheets (id, company_id, employee_id, year, month, days, work_days, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
        .bind(genId("tsh"), companyId, r.employee_id, body.year, body.month, JSON.stringify(r.days), work, now, now));
    }
  }
  if (stmts.length) await db.batch(stmts);
  return ok(c, { saved: body.rows.length, total_work_days: Math.round(totalWork * 100) / 100 });
});

// GET /timesheets/summary?year=&month= — tổng hợp công theo nhân viên.
timesheetRoutes.get("/summary", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, listQuery);
  const rows = await all<{ employee_id: string; employee_name: string; work_days: number }>(
    db,
    `SELECT t.employee_id, p.name AS employee_name, t.work_days
       FROM timesheets t LEFT JOIN parties p ON p.id = t.employee_id
      WHERE t.company_id = ? AND t.year = ? AND t.month = ? ORDER BY p.code ASC`,
    companyId, q.year, q.month,
  );
  const total = rows.reduce((a, r) => a + (r.work_days ?? 0), 0);
  return ok(c, { items: rows, total_work_days: Math.round(total * 100) / 100, year: q.year, month: q.month });
});
