import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { one, all } from "../lib/db";
import { parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import type { GlRow } from "../lib/posting";

const RESOURCE = "GeneralLedger";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const GL_COLS =
  "id, company_id, voucher_id, voucher_type, voucher_no, posting_date, period_id, account_id, " +
  "party_type, party_id, debit, credit, is_reversal, created_at";

// ---------------------------------------------------------------------------
// GET /api/gl — sổ cái theo company. Lọc account_id/period/date/party.
// include_reversal (default true): gồm cả bút toán đảo.
// ---------------------------------------------------------------------------
export const glRoutes = new Hono<AppEnv>();
glRoutes.use("*", authMiddleware);
glRoutes.use("*", resolveCompany);

const glQuerySchema = z.object({
  company_id: z.string().optional(),
  account_id: z.string().optional(),
  period_id: z.string().optional(),
  voucher_id: z.string().optional(),
  party_type: z.string().optional(),
  party_id: z.string().optional(),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  include_reversal: z.enum(["true", "false"]).optional().default("true"),
  limit: z.coerce.number().int().min(1).max(500).optional().default(100),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

glRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, glQuerySchema);

  const where: string[] = ["company_id = ?"];
  const params: unknown[] = [companyId];
  if (query.account_id) {
    where.push("account_id = ?");
    params.push(query.account_id);
  }
  if (query.period_id) {
    where.push("period_id = ?");
    params.push(query.period_id);
  }
  if (query.voucher_id) {
    where.push("voucher_id = ?");
    params.push(query.voucher_id);
  }
  if (query.party_type) {
    where.push("party_type = ?");
    params.push(query.party_type);
  }
  if (query.party_id) {
    where.push("party_id = ?");
    params.push(query.party_id);
  }
  if (query.from) {
    where.push("posting_date >= ?");
    params.push(query.from);
  }
  if (query.to) {
    where.push("posting_date <= ?");
    params.push(query.to);
  }
  if (query.include_reversal === "false") {
    where.push("is_reversal = 0");
  }
  const whereSql = where.join(" AND ");

  const totalRow = await one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM general_ledger_entries WHERE ${whereSql}`,
    ...params,
  );
  const total = totalRow?.n ?? 0;

  const items = await all<GlRow>(
    db,
    `SELECT ${GL_COLS} FROM general_ledger_entries WHERE ${whereSql}
      ORDER BY posting_date ASC, created_at ASC LIMIT ? OFFSET ?`,
    ...params, query.limit, query.offset,
  );

  // Tổng phát sinh Nợ/Có của tập lọc (verify nhanh).
  const sumRow = await one<{ d: number; cr: number }>(
    db,
    `SELECT COALESCE(SUM(debit),0) AS d, COALESCE(SUM(credit),0) AS cr
       FROM general_ledger_entries WHERE ${whereSql}`,
    ...params,
  );

  return ok(c, {
    items,
    total,
    limit: query.limit,
    offset: query.offset,
    has_more: query.offset + items.length < total,
    sum_debit: sumRow?.d ?? 0,
    sum_credit: sumRow?.cr ?? 0,
  });
});

// ---------------------------------------------------------------------------
// GET /api/trial-balance — bảng cân đối phát sinh theo từng account.
// Tổng hợp GL: period_debit/credit + số dư cuối (debit-credit) theo account.
// summary.balanced = total_period_debit === total_period_credit (dùng để verify cân).
// ---------------------------------------------------------------------------
export const trialBalanceRoutes = new Hono<AppEnv>();
trialBalanceRoutes.use("*", authMiddleware);
trialBalanceRoutes.use("*", resolveCompany);

const tbQuerySchema = z.object({
  company_id: z.string().optional(),
  period_id: z.string().optional(),
  period: z.string().optional(), // alias tiện dụng cho period_id
  fiscal_year_id: z.string().optional(),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  include_zero: z.enum(["true", "false"]).optional().default("false"),
});

type TbAgg = {
  account_id: string;
  account_number: string | null;
  account_name: string;
  period_debit: number;
  period_credit: number;
};

trialBalanceRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, tbQuerySchema);
  const periodId = query.period_id ?? query.period;

  const where: string[] = ["g.company_id = ?"];
  const params: unknown[] = [companyId];
  if (periodId) {
    where.push("g.period_id = ?");
    params.push(periodId);
  }
  if (query.from) {
    where.push("g.posting_date >= ?");
    params.push(query.from);
  }
  if (query.to) {
    where.push("g.posting_date <= ?");
    params.push(query.to);
  }

  const aggs = await all<TbAgg>(
    db,
    `SELECT g.account_id                 AS account_id,
            a.account_number             AS account_number,
            a.account_name               AS account_name,
            COALESCE(SUM(g.debit),0)     AS period_debit,
            COALESCE(SUM(g.credit),0)    AS period_credit
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
      WHERE ${where.join(" AND ")}
      GROUP BY g.account_id, a.account_number, a.account_name
      ORDER BY a.account_number ASC`,
    ...params,
  );

  let totalPeriodDebit = 0;
  let totalPeriodCredit = 0;
  let totalClosingDebit = 0;
  let totalClosingCredit = 0;
  const includeZero = query.include_zero === "true";

  const rows = [];
  for (const r of aggs) {
    const net = r.period_debit - r.period_credit; // dư cuối (chưa có số dư đầu)
    const closingDebit = net > 0 ? net : 0;
    const closingCredit = net < 0 ? -net : 0;
    totalPeriodDebit += r.period_debit;
    totalPeriodCredit += r.period_credit;
    totalClosingDebit += closingDebit;
    totalClosingCredit += closingCredit;
    if (!includeZero && r.period_debit === 0 && r.period_credit === 0 && net === 0) continue;
    rows.push({
      account_id: r.account_id,
      account_number: r.account_number,
      account_name: r.account_name,
      opening_debit: 0,
      opening_credit: 0,
      period_debit: r.period_debit,
      period_credit: r.period_credit,
      closing_debit: closingDebit,
      closing_credit: closingCredit,
    });
  }

  return ok(c, {
    period_id: periodId ?? null,
    from_date: query.from ?? null,
    to_date: query.to ?? null,
    columns: [
      { key: "account_number", label: "Số hiệu", type: "text", align: "left" },
      { key: "account_name", label: "Tên tài khoản", type: "text", align: "left" },
      { key: "opening_debit", label: "Dư đầu Nợ", type: "currency", align: "right" },
      { key: "opening_credit", label: "Dư đầu Có", type: "currency", align: "right" },
      { key: "period_debit", label: "PS Nợ", type: "currency", align: "right" },
      { key: "period_credit", label: "PS Có", type: "currency", align: "right" },
      { key: "closing_debit", label: "Dư cuối Nợ", type: "currency", align: "right" },
      { key: "closing_credit", label: "Dư cuối Có", type: "currency", align: "right" },
    ],
    rows,
    summary: {
      total_period_debit: totalPeriodDebit,
      total_period_credit: totalPeriodCredit,
      total_closing_debit: totalClosingDebit,
      total_closing_credit: totalClosingCredit,
      balanced: totalPeriodDebit === totalPeriodCredit && totalClosingDebit === totalClosingCredit,
    },
  });
});
