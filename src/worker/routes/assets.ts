import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { writeAudit } from "../lib/audit";
import { parseBody, parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { pickTarget } from "../lib/ledger";
import { postVoucher, assertAccountsPostable } from "../lib/posting";

/* ============================================================================
 * TÀI SẢN CỐ ĐỊNH (211) + KHẤU HAO (214) — khấu hao đường thẳng.
 *   Ghi tăng  : Nợ 211 / Có <nguồn 111/112/331> = nguyên giá.
 *   Khấu hao  : Nợ <6274/6414/6424> / Có 214 = mức kỳ (kỳ cuối lấy phần dư).
 * Cả 2 ghi sổ qua postVoucher(). depreciation_entries UNIQUE(asset_id, period_no).
 * Giá trị còn lại = nguyên giá − khấu hao lũy kế.
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const money = z.number().int().min(1);

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

/** Ngày ghi sổ kỳ thứ periodNo = ngày cuối của (tháng bắt đầu + periodNo − 1). */
function periodPostingDate(startDate: string, periodNo: number): string {
  const [y, m] = startDate.split("-").map(Number);
  const end = new Date(Date.UTC(y, (m - 1) + periodNo, 0));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${end.getUTCFullYear()}-${pad(end.getUTCMonth() + 1)}-${pad(end.getUTCDate())}`;
}

type AssetRow = {
  id: string; company_id: string; code: string | null; name: string;
  cost: number; useful_life_months: number; start_date: string;
  asset_account_id: string; accumulated_account_id: string; expense_account_id: string; source_account_id: string;
  recognition_voucher_id: string | null; depreciated_amount: number; depreciated_periods: number;
  status: string; description: string | null; created_by: string | null; created_at: string; updated_at: string; deleted_at: string | null;
  department_id: string | null; revalued_amount: number | null;
};
const COLS =
  "id, company_id, code, name, cost, useful_life_months, start_date, asset_account_id, accumulated_account_id, " +
  "expense_account_id, source_account_id, recognition_voucher_id, depreciated_amount, depreciated_periods, " +
  "status, description, created_by, created_at, updated_at, deleted_at, department_id, revalued_amount";

export const assetRoutes = new Hono<AppEnv>();
assetRoutes.use("*", authMiddleware);
assetRoutes.use("*", resolveCompany);

/** Tạo + ghi sổ 1 chứng từ JV 2 dòng (Nợ debitAcc / Có creditAcc = amount). */
async function postSimpleJV(
  db: D1Database, companyId: string, userId: string,
  postingDate: string, debitAccId: string, creditAccId: string, amount: number, remark: string,
) {
  const voucherId = genId("vch");
  const now = nowIso();
  await db.batch([
    db.prepare(
      `INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, total_debit, total_credit, remarks, created_by, created_at, updated_at)
       VALUES (?,?, 'JV', NULL, ?, 'draft', ?, ?, ?, ?, ?, ?)`,
    ).bind(voucherId, companyId, postingDate, amount, amount, remark, userId, now, now),
    db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,?,0,NULL,NULL,?,1)`,
    ).bind(genId("vln"), voucherId, debitAccId, amount, remark),
    db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,0,?,NULL,NULL,?,2)`,
    ).bind(genId("vln"), voucherId, creditAccId, amount, remark),
  ]);
  try {
    const res = await postVoucher(db, companyId, voucherId, userId);
    return res.voucher;
  } catch (e) {
    await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// GET / — danh sách TSCĐ.
// ---------------------------------------------------------------------------
const listSchema = z.object({
  company_id: z.string().optional(),
  status: z.enum(["active", "completed", "disposed"]).optional(),
  q: z.string().trim().optional(),
});

assetRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, listSchema);
  const where: string[] = ["company_id = ?", "deleted_at IS NULL"];
  const params: unknown[] = [companyId];
  if (q.status) { where.push("status = ?"); params.push(q.status); }
  if (q.q && q.q.trim()) { where.push("(name LIKE ? OR code LIKE ?)"); const l = `%${q.q.trim()}%`; params.push(l, l); }
  const items = await all<AssetRow>(
    db, `SELECT ${COLS} FROM fixed_assets WHERE ${where.join(" AND ")} ORDER BY start_date DESC, created_at DESC`, ...params,
  );
  return ok(c, { items });
});

// ---------------------------------------------------------------------------
// GET /:id — chi tiết + lịch sử khấu hao + kế hoạch kỳ tiếp.
// ---------------------------------------------------------------------------
assetRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const item = await one<AssetRow>(
    db, `SELECT ${COLS} FROM fixed_assets WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, c.req.param("id"), companyId,
  );
  if (!item) throw new ApiError("ASSET_NOT_FOUND", 404);
  const entries = await all(
    db, "SELECT id, period_no, posting_date, amount, voucher_id, created_at FROM depreciation_entries WHERE asset_id = ? ORDER BY period_no ASC", item.id,
  );
  const residual = item.cost - item.depreciated_amount;
  const nextPeriod = item.depreciated_periods + 1;
  const nextPlan = item.status === "active" && nextPeriod <= item.useful_life_months
    ? { period_no: nextPeriod, posting_date: periodPostingDate(item.start_date, nextPeriod),
        amount: nextPeriod === item.useful_life_months ? residual : Math.round(item.cost / item.useful_life_months) }
    : null;
  const events = await all(
    db, "SELECT id, event_type, event_date, amount, from_ref, to_ref, note, voucher_id, created_at FROM asset_events WHERE company_id = ? AND asset_id = ? ORDER BY created_at ASC", companyId, item.id,
  );
  return ok(c, { item, entries, residual, next: nextPlan, events });
});

// ---------------------------------------------------------------------------
// POST / — ghi tăng TSCĐ: tạo thẻ + chứng từ Nợ 211 / Có nguồn.
// ---------------------------------------------------------------------------
const createSchema = z.object({
  code: z.string().trim().max(64).nullable().optional(),
  name: z.string().trim().min(1).max(255),
  cost: money,
  useful_life_months: z.number().int().min(1).max(1200),
  start_date: z.string().regex(DATE_RE),
  asset_account_id: z.string().optional(),        // mặc định resolve 211
  accumulated_account_id: z.string().optional(),  // mặc định resolve 214
  expense_account_id: z.string().min(1),
  source_account_id: z.string().min(1),
  department_id: z.string().trim().max(64).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
});

assetRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);

  let assetAccId = body.asset_account_id;
  if (!assetAccId) {
    const a211 = await pickTarget(db, companyId, ["211"]);
    if (!a211) throw new ApiError("ASSET_ACCOUNT_NOT_FOUND", 422, "Chưa có tài khoản 211 (TSCĐ hữu hình).");
    assetAccId = a211.id;
  }
  let accumAccId = body.accumulated_account_id;
  if (!accumAccId) {
    const a214 = await pickTarget(db, companyId, ["214"]);
    if (!a214) throw new ApiError("ASSET_ACCOUNT_NOT_FOUND", 422, "Chưa có tài khoản 214 (hao mòn lũy kế).");
    accumAccId = a214.id;
  }
  await assertAccountsPostable(db, companyId, [assetAccId, accumAccId, body.expense_account_id, body.source_account_id]);

  const id = genId("fa");
  const now = nowIso();
  const recognition = await postSimpleJV(
    db, companyId, user.id, body.start_date, assetAccId, body.source_account_id, body.cost, `Ghi tăng TSCĐ: ${body.name}`,
  );

  await db.prepare(
    `INSERT INTO fixed_assets
       (id, company_id, code, name, cost, useful_life_months, start_date, asset_account_id, accumulated_account_id,
        expense_account_id, source_account_id, recognition_voucher_id, status, department_id, description, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'active', ?, ?, ?, ?, ?)`,
  ).bind(
    id, companyId, body.code ?? null, body.name, body.cost, body.useful_life_months, body.start_date,
    assetAccId, accumAccId, body.expense_account_id, body.source_account_id, recognition.id, body.department_id ?? null, body.description ?? null, user.id, now, now,
  ).run();

  const created = await one<AssetRow>(db, `SELECT ${COLS} FROM fixed_assets WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "asset.create", actor_user_id: user.id, target_type: "FixedAsset", target_id: id, company_id: companyId, after: created, ip: ipOf(c) });
  return ok(c, { item: created, recognition_voucher: recognition }, 201);
});

// ---------------------------------------------------------------------------
// POST /:id/depreciate — khấu hao KỲ TIẾP THEO: Nợ chi phí / Có 214. Kỳ cuối lấy phần dư.
// ---------------------------------------------------------------------------
assetRoutes.post("/:id/depreciate", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const a = await one<AssetRow>(
    db, `SELECT ${COLS} FROM fixed_assets WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId,
  );
  if (!a) throw new ApiError("ASSET_NOT_FOUND", 404);
  if (a.status !== "active") throw new ApiError("ASSET_NOT_ACTIVE", 409, "TSCĐ đã khấu hao xong hoặc đã thanh lý.");

  const periodNo = a.depreciated_periods + 1;
  if (periodNo > a.useful_life_months) throw new ApiError("ASSET_FULLY_DEPRECIATED", 409, "Đã khấu hao hết.");
  const residual = a.cost - a.depreciated_amount;
  const amount = periodNo === a.useful_life_months ? residual : Math.round(a.cost / a.useful_life_months);
  if (amount <= 0) throw new ApiError("ASSET_FULLY_DEPRECIATED", 409, "Không còn giá trị để khấu hao.");
  const postingDate = periodPostingDate(a.start_date, periodNo);

  const voucher = await postSimpleJV(
    db, companyId, user.id, postingDate, a.expense_account_id, a.accumulated_account_id, amount,
    `Khấu hao kỳ ${periodNo}/${a.useful_life_months}: ${a.name}`,
  );

  const newDepr = a.depreciated_amount + amount;
  const newStatus = periodNo >= a.useful_life_months ? "completed" : "active";
  const now = nowIso();
  await db.batch([
    db.prepare(
      `INSERT INTO depreciation_entries (id, company_id, asset_id, period_no, posting_date, amount, voucher_id, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(genId("dep"), companyId, id, periodNo, postingDate, amount, voucher.id, user.id, now),
    db.prepare(
      "UPDATE fixed_assets SET depreciated_amount = ?, depreciated_periods = ?, status = ?, updated_at = ? WHERE id = ? AND company_id = ?",
    ).bind(newDepr, periodNo, newStatus, now, id, companyId),
  ]);

  const updated = await one<AssetRow>(db, `SELECT ${COLS} FROM fixed_assets WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, { action: "asset.depreciate", actor_user_id: user.id, target_type: "FixedAsset", target_id: id, company_id: companyId, after: { period_no: periodNo, amount }, ip: ipOf(c) });
  return ok(c, { item: updated, entry: { period_no: periodNo, posting_date: postingDate, amount }, residual: a.cost - newDepr, voucher });
});

/** Load TSCĐ chưa xóa (dùng chung 3 nghiệp vụ mở rộng). */
async function loadAsset(db: D1Database, companyId: string, id: string): Promise<AssetRow> {
  const a = await one<AssetRow>(db, `SELECT ${COLS} FROM fixed_assets WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId);
  if (!a) throw new ApiError("ASSET_NOT_FOUND", 404);
  return a;
}
async function logAssetEvent(
  db: D1Database, companyId: string, assetId: string, userId: string,
  type: string, eventDate: string | null, amount: number | null, fromRef: string | null, toRef: string | null, note: string | null, voucherId: string | null,
) {
  await db.prepare(
    `INSERT INTO asset_events (id, company_id, asset_id, event_type, event_date, amount, from_ref, to_ref, note, voucher_id, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(genId("aev"), companyId, assetId, type, eventDate, amount, fromRef, toRef, note, voucherId, userId, nowIso()).run();
}

// ---------------------------------------------------------------------------
// POST /:id/transfer — ĐIỀU CHUYỂN bộ phận sử dụng (doc 49 §7). Không hạch toán GL.
// ---------------------------------------------------------------------------
const assetTransferSchema = z.object({
  department_id: z.string().trim().max(64).nullable().optional(),
  event_date: z.string().regex(DATE_RE).optional(),
  note: z.string().trim().max(500).nullable().optional(),
});
assetRoutes.post("/:id/transfer", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const a = await loadAsset(db, companyId, id);
  const body = await parseBody(c, assetTransferSchema);
  const to = body.department_id ?? null;
  if ((a.department_id ?? null) === to) throw new ApiError("VALIDATION_ERROR", 422, "Bộ phận không thay đổi.");
  const now = nowIso();
  await db.prepare("UPDATE fixed_assets SET department_id = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(to, now, id, companyId).run();
  await logAssetEvent(db, companyId, id, user.id, "transfer", body.event_date ?? null, null, a.department_id ?? null, to, body.note ?? null, null);
  await writeAudit(c.env.PLATFORM_DB, { action: "asset.transfer", actor_user_id: user.id, target_type: "FixedAsset", target_id: id, company_id: companyId, after: { from: a.department_id, to }, ip: ipOf(c) });
  const updated = await one<AssetRow>(db, `SELECT ${COLS} FROM fixed_assets WHERE id = ?`, id);
  return ok(c, { item: updated });
});

// ---------------------------------------------------------------------------
// POST /:id/revalue — ĐÁNH GIÁ LẠI nguyên giá (doc 49 §7). Tăng: Nợ 211/Có 412;
// giảm: Nợ 412/Có 211 = |chênh lệch|. Cập nhật cost → ảnh hưởng khấu hao kỳ sau.
// ---------------------------------------------------------------------------
const assetRevalueSchema = z.object({
  new_cost: money,
  revaluation_account_id: z.string().min(1),  // 412 (chênh lệch đánh giá lại tài sản)
  posting_date: z.string().regex(DATE_RE),
  note: z.string().trim().max(500).nullable().optional(),
});
assetRoutes.post("/:id/revalue", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const a = await loadAsset(db, companyId, id);
  if (a.status === "disposed") throw new ApiError("ASSET_NOT_ACTIVE", 409, "TSCĐ đã thanh lý.");
  const body = await parseBody(c, assetRevalueSchema);
  const delta = body.new_cost - a.cost;
  if (delta === 0) throw new ApiError("VALIDATION_ERROR", 422, "Nguyên giá mới bằng nguyên giá cũ.");
  await assertAccountsPostable(db, companyId, [a.asset_account_id, body.revaluation_account_id]);

  const voucher = delta > 0
    ? await postSimpleJV(db, companyId, user.id, body.posting_date, a.asset_account_id, body.revaluation_account_id, delta, `Đánh giá lại tăng: ${a.name}`)
    : await postSimpleJV(db, companyId, user.id, body.posting_date, body.revaluation_account_id, a.asset_account_id, -delta, `Đánh giá lại giảm: ${a.name}`);

  const now = nowIso();
  const newRevalued = (a.revalued_amount ?? 0) + delta;
  await db.prepare("UPDATE fixed_assets SET cost = ?, revalued_amount = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(body.new_cost, newRevalued, now, id, companyId).run();
  await logAssetEvent(db, companyId, id, user.id, "revalue", body.posting_date, delta, String(a.cost), String(body.new_cost), body.note ?? null, voucher.id);
  await writeAudit(c.env.PLATFORM_DB, { action: "asset.revalue", actor_user_id: user.id, target_type: "FixedAsset", target_id: id, company_id: companyId, after: { old_cost: a.cost, new_cost: body.new_cost, delta }, ip: ipOf(c) });
  const updated = await one<AssetRow>(db, `SELECT ${COLS} FROM fixed_assets WHERE id = ?`, id);
  return ok(c, { item: updated, delta, voucher });
});

// ---------------------------------------------------------------------------
// POST /:id/stocktake — KIỂM KÊ (doc 49 §7): ghi nhận đã đếm (còn/mất). Không GL.
// ---------------------------------------------------------------------------
const assetStocktakeSchema = z.object({
  event_date: z.string().regex(DATE_RE).optional(),
  found: z.boolean().optional().default(true),
  note: z.string().trim().max(500).nullable().optional(),
});
assetRoutes.post("/:id/stocktake", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  await loadAsset(db, companyId, id);
  const body = await parseBody(c, assetStocktakeSchema);
  await logAssetEvent(db, companyId, id, user.id, "stocktake", body.event_date ?? null, null, null, body.found ? "found" : "missing", body.note ?? null, null);
  await writeAudit(c.env.PLATFORM_DB, { action: "asset.stocktake", actor_user_id: user.id, target_type: "FixedAsset", target_id: id, company_id: companyId, after: { found: body.found }, ip: ipOf(c) });
  return ok(c, { ok: true, found: body.found });
});
