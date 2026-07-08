import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { one, all } from "../lib/db";
import { parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { netByPrefixes, turnoverByPrefixes, TOUCHES_911_SUBQUERY, type TurnoverRow } from "../lib/ledger";

const RESOURCE = "GeneralLedger";

export const dashboardRoutes = new Hono<AppEnv>();
dashboardRoutes.use("*", authMiddleware);
dashboardRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET /summary?period — số liệu Dashboard sống, tính từ GL.
//   cash 111+112, AR 131 (dư Nợ), AP 331 (dư Có), doanh thu/chi phí/lợi nhuận,
//   monthly[{month,revenue,expense,profit}]. period? = period_id → khoanh theo niên độ kỳ đó.
// ---------------------------------------------------------------------------
const summaryQuery = z.object({
  company_id: z.string().optional(),
  period: z.string().optional(), // period_id (tùy chọn)
});

type MonthAgg = { month: string; revenue: number; expense: number };

dashboardRoutes.get("/summary", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, summaryQuery);

  // Khoanh phạm vi theo niên độ của kỳ (nếu truyền period). Không truyền → toàn bộ GL.
  let from: string | undefined;
  let to: string | undefined;
  let asOf: string | undefined;
  if (query.period) {
    const period = await one<{ end_date: string; fiscal_year_id: string }>(
      db,
      "SELECT end_date, fiscal_year_id FROM accounting_periods WHERE id = ? AND company_id = ?",
      query.period, companyId,
    );
    if (period) {
      asOf = period.end_date;
      const fy = await one<{ start_date: string; end_date: string }>(
        db,
        "SELECT start_date, end_date FROM fiscal_years WHERE id = ? AND company_id = ?",
        period.fiscal_year_id, companyId,
      );
      if (fy) {
        from = fy.start_date;
        to = fy.end_date;
      }
    }
  }

  // Số dư luỹ kế (đến asOf nếu có kỳ). Tiền mặt/ngân hàng dư Nợ; công nợ đảo dấu.
  const cashTotal = await netByPrefixes(db, companyId, ["111", "112"], { to: asOf });
  const arTotal = await netByPrefixes(db, companyId, ["131"], { to: asOf });
  const apTotal = -(await netByPrefixes(db, companyId, ["331"], { to: asOf }));

  // Doanh thu/chi phí theo tháng, loại chứng từ chạm 911.
  const where: string[] = ["g.company_id = ?"];
  const params: unknown[] = [companyId];
  if (from) {
    where.push("g.posting_date >= ?");
    params.push(from);
  }
  if (to) {
    where.push("g.posting_date <= ?");
    params.push(to);
  }
  where.push(`g.voucher_id NOT IN (${TOUCHES_911_SUBQUERY})`);
  params.push(companyId);

  const monthly = await all<MonthAgg>(
    db,
    `SELECT substr(g.posting_date,1,7) AS month,
            COALESCE(SUM(CASE WHEN (a.account_number LIKE '5%' OR a.account_number LIKE '7%') THEN g.credit - g.debit ELSE 0 END),0) AS revenue,
            COALESCE(SUM(CASE WHEN (a.account_number LIKE '6%' OR a.account_number LIKE '8%') THEN g.debit - g.credit ELSE 0 END),0) AS expense
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE ${where.join(" AND ")}
      GROUP BY month
      ORDER BY month ASC`,
    ...params,
  );

  const monthlyRows = monthly.map((m) => ({
    month: m.month,
    revenue: m.revenue,
    expense: m.expense,
    profit: m.revenue - m.expense,
  }));
  const revenue = monthlyRows.reduce((s, m) => s + m.revenue, 0);
  const expense = monthlyRows.reduce((s, m) => s + m.expense, 0);

  return ok(c, {
    period: query.period ?? null,
    cash_total: cashTotal,
    ar_total: arTotal,
    ap_total: apTotal,
    revenue,
    expense,
    profit: revenue - expense,
    monthly: monthlyRows,
  });
});

// ===========================================================================
// KHỐI DASHBOARD MISA (doc 44 §B.1) — các endpoint tách nhỏ cho từng section.
// Cửa sổ thời gian: segmented "Tháng/Quý/Năm/Tùy chọn" ở FE gửi lên from/to (ISO);
// nếu chỉ có period (= period_id) → khoanh theo niên độ kỳ đó (như /summary);
// không có gì → toàn bộ GL. Tiền INTEGER đồng, loại chứng từ chạm 911 ở lãi/lỗ.
// ===========================================================================

// Sentinel cho "không giới hạn ngày" khi tái dùng helper cần from/to (so ISO chuỗi).
const WIDE_FROM = "0001-01-01";
const WIDE_TO = "9999-12-31";

const rangeQuery = z.object({
  company_id: z.string().optional(),
  from: z.string().optional(), // ISO yyyy-mm-dd — mốc đầu kỳ
  to: z.string().optional(),   // ISO yyyy-mm-dd — mốc cuối kỳ
  period: z.string().optional(), // period_id (fallback tương thích /summary)
});

/** Suy cửa sổ {from,to}: ưu tiên from/to; kế đến period_id → niên độ; else rỗng. */
async function resolveWindow(
  db: D1Database,
  companyId: string,
  q: { from?: string; to?: string; period?: string },
): Promise<{ from?: string; to?: string }> {
  if (q.from || q.to) return { from: q.from, to: q.to };
  if (q.period) {
    const period = await one<{ fiscal_year_id: string }>(
      db,
      "SELECT fiscal_year_id FROM accounting_periods WHERE id = ? AND company_id = ?",
      q.period, companyId,
    );
    if (period) {
      const fy = await one<{ start_date: string; end_date: string }>(
        db,
        "SELECT start_date, end_date FROM fiscal_years WHERE id = ? AND company_id = ?",
        period.fiscal_year_id, companyId,
      );
      if (fy) return { from: fy.start_date, to: fy.end_date };
    }
  }
  return {};
}

/** Mệnh đề "AND g.posting_date >= ? AND <= ?" theo cửa sổ (rỗng nếu không giới hạn). */
function windowClause(from?: string, to?: string): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  if (from) {
    parts.push("g.posting_date >= ?");
    params.push(from);
  }
  if (to) {
    parts.push("g.posting_date <= ?");
    params.push(to);
  }
  return { sql: parts.length ? ` AND ${parts.join(" AND ")}` : "", params };
}

/** Tổng net (theo hướng đã chuẩn hóa ở turnoverByPrefixes). */
function sumNet(rows: TurnoverRow[]): number {
  return rows.reduce((s, r) => s + r.net, 0);
}

// ---------------------------------------------------------------------------
// GET /kpis?from&to (hoặc ?period) — 4 KPI đầu Dashboard (theo bản MISA/Toka):
//   cash        = số dư luỹ kế 111+112 (dư Nợ) đến cuối kỳ
//   receivable  = số dư luỹ kế 131 (dư Nợ) — phải thu khách hàng
//   payable     = số dư luỹ kế 331 (dư Có) — phải trả nhà cung cấp (đảo dấu)
//   inventory   = số dư luỹ kế 15x (dư Nợ) — giá trị tồn kho (core chưa có kho ⇒ ~0)
// Mỗi KPI trả { value, delta_pct(có thể null), spark:[12 điểm số dư 12 tháng] }.
// meta: số khách/NCC còn công nợ + ghi chú (tồn kho/tiền).
// ---------------------------------------------------------------------------
type KpiTrend = { value: number; delta_pct: number | null; spark: number[] };

/** 'YYYY-MM-DD' theo UTC cho 1 Date. */
function isoUTC(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Chuỗi số dư luỹ kế 12 tháng + giá trị as-of + biến động tháng/tháng cho 1 nhóm TK.
 * Hiệu quả: 1 truy vấn số dư mở đầu + 1 truy vấn phát sinh theo tháng, luỹ kế trong JS.
 * sign=-1 để đảo dấu nhóm dư Có (vd 331 phải trả → dương).
 */
async function kpiTrend(
  db: D1Database,
  companyId: string,
  prefixes: string[],
  sign: 1 | -1,
  to: string | undefined,
): Promise<KpiTrend> {
  const end = to ? new Date(`${to}T00:00:00Z`) : new Date();
  // 12 khoá tháng 'YYYY-MM' kết ở tháng của end (cũ → mới).
  const keys: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  const windowStart = `${keys[0]}-01`;
  const asOf = to ?? isoUTC(end);

  // Số dư mở đầu window (đến ngày TRƯỚC windowStart).
  const ws = new Date(`${windowStart}T00:00:00Z`);
  ws.setUTCDate(ws.getUTCDate() - 1);
  const opening = await netByPrefixes(db, companyId, prefixes, { to: isoUTC(ws) });

  // Phát sinh ròng (debit-credit) theo tháng trong [windowStart, asOf].
  const parts = prefixes.map(() => "a.account_number LIKE ?");
  const likeParams = prefixes.map((p) => `${p}%`);
  const rows = await all<{ month: string; net: number }>(
    db,
    `SELECT substr(g.posting_date,1,7) AS month,
            COALESCE(SUM(g.debit - g.credit),0) AS net
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND (${parts.join(" OR ")})
        AND g.posting_date >= ? AND g.posting_date <= ?
      GROUP BY month`,
    companyId, ...likeParams, windowStart, asOf,
  );
  const move = new Map(rows.map((r) => [r.month, r.net]));

  const spark: number[] = [];
  let bal = opening;
  for (const k of keys) {
    bal += move.get(k) ?? 0;
    spark.push(sign * bal);
  }
  const value = spark[spark.length - 1];
  const prev = spark[spark.length - 2];
  const delta_pct = prev !== 0 ? ((value - prev) / Math.abs(prev)) * 100 : null;
  return { value, delta_pct, spark };
}

/** Số đối tượng còn số dư công nợ (≠0) đến ngày asOf theo tiền tố TK 131/331. */
async function countOwing(
  db: D1Database,
  companyId: string,
  prefix: string,
  direction: "debit_minus_credit" | "credit_minus_debit",
  asOf: string | undefined,
): Promise<number> {
  const balExpr = direction === "credit_minus_debit" ? "SUM(g.credit - g.debit)" : "SUM(g.debit - g.credit)";
  const cond: string[] = ["g.company_id = ?", "a.account_number LIKE ?"];
  const params: unknown[] = [companyId, `${prefix}%`];
  if (asOf) {
    cond.push("g.posting_date <= ?");
    params.push(asOf);
  }
  const rows = await all<{ party_id: string | null; bal: number }>(
    db,
    `SELECT g.party_id AS party_id, COALESCE(${balExpr},0) AS bal
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE ${cond.join(" AND ")}
      GROUP BY g.party_id
      HAVING bal <> 0`,
    ...params,
  );
  return rows.length;
}

dashboardRoutes.get("/kpis", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, rangeQuery);
  const { to } = await resolveWindow(db, companyId, q);

  const [cash, receivable, payable, inventory] = await Promise.all([
    kpiTrend(db, companyId, ["111", "112"], 1, to),
    kpiTrend(db, companyId, ["131"], 1, to),
    kpiTrend(db, companyId, ["331"], -1, to),
    kpiTrend(db, companyId, ["15"], 1, to),
  ]);
  const [customers_owing, suppliers_owing] = await Promise.all([
    countOwing(db, companyId, "131", "debit_minus_credit", to),
    countOwing(db, companyId, "331", "credit_minus_debit", to),
  ]);

  return ok(c, {
    cash,
    receivable,
    payable,
    inventory,
    meta: {
      customers_owing,
      suppliers_owing,
      item_count: 0,
      warehouse_count: 0,
      cash_note: "Tiền mặt (111) + tiền gửi ngân hàng (112)",
      inventory_note: "Chưa dùng phân hệ kho — số dư nhóm 15x",
    },
  });
});

// ---------------------------------------------------------------------------
// GET /revenue-expense-series?months=12 — chuỗi doanh thu/chi phí/lợi nhuận theo
// tháng dương lịch gần nhất (điền 0 cho tháng trống). Loại chứng từ chạm 911.
// ---------------------------------------------------------------------------
const seriesQuery = z.object({
  company_id: z.string().optional(),
  months: z.coerce.number().int().min(1).max(36).optional(),
});

dashboardRoutes.get("/revenue-expense-series", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, seriesQuery);
  const months = q.months ?? 12;

  // Danh sách 'YYYY-MM' cho N tháng gần nhất (bao gồm tháng hiện tại), cũ → mới.
  const now = new Date();
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  const fromMonth = `${keys[0]}-01`;

  const rows = await all<MonthAgg>(
    db,
    `SELECT substr(g.posting_date,1,7) AS month,
            COALESCE(SUM(CASE WHEN (a.account_number LIKE '5%' OR a.account_number LIKE '7%') THEN g.credit - g.debit ELSE 0 END),0) AS revenue,
            COALESCE(SUM(CASE WHEN (a.account_number LIKE '6%' OR a.account_number LIKE '8%') THEN g.debit - g.credit ELSE 0 END),0) AS expense
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND g.posting_date >= ?
        AND g.voucher_id NOT IN (${TOUCHES_911_SUBQUERY})
      GROUP BY month`,
    companyId, fromMonth, companyId,
  );
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  const items = keys.map((month) => {
    const r = byMonth.get(month);
    const revenue = r?.revenue ?? 0;
    const expense = r?.expense ?? 0;
    return { month, revenue, expense, profit: revenue - expense };
  });

  return ok(c, { items });
});

// ---------------------------------------------------------------------------
// GET /breakdown?from&to (hoặc ?period) — cơ cấu doanh thu / chi phí theo TK,
// top khoản mục cho biểu đồ tròn. Doanh thu 5/7 (Có−Nợ), chi phí 6/8 (Nợ−Có),
// loại chứng từ chạm 911.
// ---------------------------------------------------------------------------
type BreakdownItem = { account_number: string | null; account_name: string; amount: number };

/** Giữ top N khoản mục dương, gộp phần còn lại vào "Khác" (để biểu đồ tròn đủ tổng). */
function topBreakdown(rows: TurnoverRow[], top = 7): BreakdownItem[] {
  const pos = rows.filter((r) => r.net > 0).sort((a, b) => b.net - a.net);
  const head: BreakdownItem[] = pos.slice(0, top).map((r) => ({
    account_number: r.account_number,
    account_name: r.account_name,
    amount: r.net,
  }));
  const other = pos.slice(top).reduce((s, r) => s + r.net, 0);
  if (other > 0) head.push({ account_number: null, account_name: "Khác", amount: other });
  return head;
}

dashboardRoutes.get("/breakdown", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, rangeQuery);
  const { from, to } = await resolveWindow(db, companyId, q);
  const f = from ?? WIDE_FROM;
  const t = to ?? WIDE_TO;

  const revRows = await turnoverByPrefixes(db, companyId, ["5", "7"], f, t, "credit_minus_debit");
  const expRows = await turnoverByPrefixes(db, companyId, ["6", "8"], f, t, "debit_minus_credit");

  return ok(c, {
    revenue: topBreakdown(revRows),
    expense: topBreakdown(expRows),
  });
});

// ---------------------------------------------------------------------------
// GET /aging?party_type=customer|supplier — tuổi nợ công nợ (AR 131 / AP 331).
// XẤP XỈ (core CHƯA có hạn thanh toán hóa đơn): tính số dư ròng theo từng đối
// tượng từ GL theo tiền tố TK, rồi xếp vào bucket theo TUỔI của ngày phát sinh
// GẦN NHẤT (MAX posting_date) của đối tượng đó — hiểu là "số ngày kể từ giao dịch
// cuối". Bỏ đối tượng đã tất toán (dư=0). Tổng 4 bucket = tổng AR/AP hiện hành.
// ---------------------------------------------------------------------------
const agingQuery = z.object({
  company_id: z.string().optional(),
  party_type: z.enum(["customer", "supplier"]).optional(),
});

dashboardRoutes.get("/aging", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, agingQuery);
  const partyType = q.party_type ?? "customer";
  const prefix = partyType === "supplier" ? "331" : "131";
  // AR (131) = dư Nợ (debit−credit); AP (331) = dư Có (credit−debit).
  const balanceExpr = partyType === "supplier" ? "SUM(g.credit - g.debit)" : "SUM(g.debit - g.credit)";

  const rows = await all<{ party_id: string | null; balance: number; last_date: string | null }>(
    db,
    `SELECT g.party_id                 AS party_id,
            COALESCE(${balanceExpr},0) AS balance,
            MAX(g.posting_date)        AS last_date
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND a.account_number LIKE ?
      GROUP BY g.party_id`,
    companyId, `${prefix}%`,
  );

  const buckets = [
    { label: "0-30 ngày", amount: 0 },
    { label: "31-60 ngày", amount: 0 },
    { label: "61-90 ngày", amount: 0 },
    { label: "> 90 ngày", amount: 0 },
  ];
  const today = Date.now();
  for (const r of rows) {
    if (!r.balance) continue; // bỏ đối tượng đã tất toán
    const ts = r.last_date ? Date.parse(r.last_date) : NaN;
    const age = Number.isFinite(ts) ? Math.floor((today - ts) / 86_400_000) : 9_999;
    const idx = age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3;
    buckets[idx].amount += r.balance;
  }

  return ok(c, { buckets });
});

// ---------------------------------------------------------------------------
// GET /setup-checklist — tiến độ thiết lập ban đầu (5 bước), tính từ D1.
// ---------------------------------------------------------------------------
dashboardRoutes.get("/setup-checklist", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");

  const coa = await one<{ n: number }>(
    db, "SELECT COUNT(*) AS n FROM accounts WHERE company_id = ? AND deleted_at IS NULL", companyId,
  );
  const fy = await one<{ n: number }>(
    db, "SELECT COUNT(*) AS n FROM fiscal_years WHERE company_id = ?", companyId,
  );
  const opening = await one<{ n: number }>(
    db, "SELECT COUNT(*) AS n FROM accounting_vouchers WHERE company_id = ? AND is_opening = 1 AND status = 'posted'", companyId,
  );
  const voucher = await one<{ n: number }>(
    db, "SELECT COUNT(*) AS n FROM accounting_vouchers WHERE company_id = ? AND status = 'posted'", companyId,
  );

  const items = [
    { key: "has_company", label: "Đã tạo công ty (pháp nhân)", done: true },
    { key: "has_coa", label: "Đã thiết lập hệ thống tài khoản", done: (coa?.n ?? 0) > 0 },
    { key: "has_fiscal_year", label: "Đã khai báo niên độ kế toán", done: (fy?.n ?? 0) > 0 },
    { key: "has_opening", label: "Đã nhập số dư đầu kỳ", done: (opening?.n ?? 0) > 0 },
    { key: "has_voucher", label: "Đã ghi sổ chứng từ đầu tiên", done: (voucher?.n ?? 0) > 0 },
  ];
  const done = items.filter((i) => i.done).length;

  return ok(c, { items, done, total: items.length });
});
