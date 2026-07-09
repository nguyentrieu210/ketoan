import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppContext } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { parseQuery } from "../lib/validate";
import { nowIso } from "../lib/time";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { balancesByPrefixes } from "../lib/ledger";

const RESOURCE = "GeneralLedger";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const reportRoutes = new Hono<AppEnv>();
reportRoutes.use("*", authMiddleware);
reportRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET /general-ledger?account_id&from&to — sổ cái 1 TK: phát sinh + số dư luỹ kế.
// ---------------------------------------------------------------------------
const glQuery = z.object({
  company_id: z.string().optional(),
  account_id: z.string().min(1),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional().default(500),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

type GlEntry = {
  id: string;
  voucher_id: string;
  voucher_type: string;
  voucher_no: string;
  posting_date: string;
  account_id: string;
  party_type: string | null;
  party_id: string | null;
  debit: number;
  credit: number;
  is_reversal: number;
  created_at: string;
  description: string | null;
};

reportRoutes.get("/general-ledger", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, glQuery);

  const account = await one<{ id: string; account_number: string | null; account_name: string; root_type: string | null }>(
    db,
    "SELECT id, account_number, account_name, root_type FROM accounts WHERE id = ? AND company_id = ? AND deleted_at IS NULL",
    query.account_id, companyId,
  );
  if (!account) throw new ApiError("ACCOUNT_NOT_FOUND", 404);

  // Số dư đầu = luỹ kế trước `from` (nếu có).
  let opening = 0;
  if (query.from) {
    const op = await one<{ net: number }>(
      db,
      `SELECT COALESCE(SUM(debit - credit),0) AS net FROM general_ledger_entries
        WHERE company_id = ? AND account_id = ? AND posting_date < ?`,
      companyId, query.account_id, query.from,
    );
    opening = op?.net ?? 0;
  }

  // WHERE prefix `g.` — entries query JOIN vouchers để lấy diễn giải.
  const where: string[] = ["g.company_id = ?", "g.account_id = ?"];
  const params: unknown[] = [companyId, query.account_id];
  if (query.from) {
    where.push("g.posting_date >= ?");
    params.push(query.from);
  }
  if (query.to) {
    where.push("g.posting_date <= ?");
    params.push(query.to);
  }
  const whereSql = where.join(" AND ");

  const totalRow = await one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM general_ledger_entries g WHERE ${whereSql}`,
    ...params,
  );
  const total = totalRow?.n ?? 0;

  // description: ưu tiên diễn giải theo dòng (khớp voucher_id + account_id),
  // fallback remarks header (accounting_vouchers) — để cột Diễn giải có chữ.
  const entries = await all<GlEntry>(
    db,
    `SELECT g.id, g.voucher_id, g.voucher_type, g.voucher_no, g.posting_date, g.account_id,
            g.party_type, g.party_id, g.debit, g.credit, g.is_reversal, g.created_at,
            COALESCE(
              (SELECT l.description FROM accounting_voucher_lines l
                WHERE l.voucher_id = g.voucher_id AND l.account_id = g.account_id
                  AND l.description IS NOT NULL AND l.description <> '' LIMIT 1),
              v.remarks
            ) AS description
       FROM general_ledger_entries g
       LEFT JOIN accounting_vouchers v ON v.id = g.voucher_id
      WHERE ${whereSql}
      ORDER BY g.posting_date ASC, g.created_at ASC LIMIT ? OFFSET ?`,
    ...params, query.limit, query.offset,
  );

  let running = opening;
  let sumDebit = 0;
  let sumCredit = 0;
  const rows = entries.map((e) => {
    running += e.debit - e.credit;
    sumDebit += e.debit;
    sumCredit += e.credit;
    return { ...e, balance: running };
  });

  return ok(c, {
    account,
    from: query.from ?? null,
    to: query.to ?? null,
    opening_balance: opening,
    rows,
    closing_balance: running,
    total_debit: sumDebit,
    total_credit: sumCredit,
    total,
    limit: query.limit,
    offset: query.offset,
    has_more: query.offset + entries.length < total,
  });
});

// ---------------------------------------------------------------------------
// GET /bctc/balance-sheet — B01 rút gọn: nhóm TK theo loại 1-4 (số dư đến `to`).
//   Tài sản = loại 1,2 (dư Nợ) ; Nợ phải trả = loại 3, Vốn chủ = loại 4 (dư Có).
// ---------------------------------------------------------------------------
const bsQuery = z.object({
  company_id: z.string().optional(),
  to: z.string().regex(DATE_RE).optional(),
  as_of: z.string().regex(DATE_RE).optional(),
});

reportRoutes.get("/bctc/balance-sheet", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, bsQuery);
  const to = query.to ?? query.as_of;

  const assetsRaw = await balancesByPrefixes(db, companyId, ["1", "2"], { to });
  const liabRaw = await balancesByPrefixes(db, companyId, ["3"], { to });
  const equityRaw = await balancesByPrefixes(db, companyId, ["4"], { to });
  // Lãi/lỗ TRONG KỲ chưa kết chuyển (5-8 → 911 → 421): trước bút toán kết chuyển cuối kỳ,
  // phần lãi/lỗ nằm ở loại 5-8 (ngoài 1-4) nên Tài sản ≠ Nguồn vốn dù sổ HOÀN TOÀN đúng.
  // Cộng kết quả này vào Vốn chủ (giống MISA gộp vào 421) để CĐKT cân ở mọi thời điểm.
  const pnlRaw = await balancesByPrefixes(db, companyId, ["5", "6", "7", "8"], { to });
  const currentResult = -pnlRaw.reduce((s, r) => s + r.net, 0); // -(Σ net Nợ) = lãi(+)/lỗ(−)

  const assetRows = assetsRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: r.net }))
    .filter((r) => r.amount !== 0);
  const liabRows = liabRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: -r.net }))
    .filter((r) => r.amount !== 0);
  const equityRows = equityRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: -r.net }))
    .filter((r) => r.amount !== 0);
  if (currentResult !== 0) {
    equityRows.push({
      account_id: "__pnl_current__",
      account_number: null,
      account_name: "Lợi nhuận chưa phân phối trong kỳ (chưa kết chuyển)",
      amount: currentResult,
    });
  }

  const totalAssets = assetRows.reduce((s, r) => s + r.amount, 0);
  const totalLiabilities = liabRows.reduce((s, r) => s + r.amount, 0);
  const totalEquity = equityRows.reduce((s, r) => s + r.amount, 0);
  const totalLiabEquity = totalLiabilities + totalEquity;

  return ok(c, {
    as_of: to ?? null,
    sections: [
      { code: "TAI_SAN", label: "Tài sản", total: totalAssets, rows: assetRows },
      { code: "NO_PHAI_TRA", label: "Nợ phải trả", total: totalLiabilities, rows: liabRows },
      { code: "VON_CHU_SO_HUU", label: "Vốn chủ sở hữu", total: totalEquity, rows: equityRows },
    ],
    summary: {
      total_assets: totalAssets,
      total_liabilities: totalLiabilities,
      total_equity: totalEquity,
      total_liabilities_equity: totalLiabEquity,
      balanced: totalAssets === totalLiabEquity,
    },
  });
});

// ---------------------------------------------------------------------------
// GET /bctc/income-statement — B02: doanh thu (5/7) − chi phí (6/8) = lợi nhuận.
//   Loại chứng từ chạm 911 (tránh cộng trùng phần đã kết chuyển).
// ---------------------------------------------------------------------------
const isQuery = z.object({
  company_id: z.string().optional(),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
});

reportRoutes.get("/bctc/income-statement", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, isQuery);
  const opts = { from: query.from, to: query.to, excludeTouch911: true };

  const revenueRaw = await balancesByPrefixes(db, companyId, ["5", "7"], opts);
  const expenseRaw = await balancesByPrefixes(db, companyId, ["6", "8"], opts);

  const revenueRows = revenueRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: -r.net }))
    .filter((r) => r.amount !== 0);
  const expenseRows = expenseRaw
    .map((r) => ({ account_id: r.account_id, account_number: r.account_number, account_name: r.account_name, amount: r.net }))
    .filter((r) => r.amount !== 0);

  const revenue = revenueRows.reduce((s, r) => s + r.amount, 0);
  const expense = expenseRows.reduce((s, r) => s + r.amount, 0);
  const profit = revenue - expense;

  return ok(c, {
    from: query.from ?? null,
    to: query.to ?? null,
    revenue,
    expense,
    profit,
    revenue_rows: revenueRows,
    expense_rows: expenseRows,
  });
});

// ===========================================================================
// GENERIC REPORT ENGINE — GET /reports/:code + GET /:code (Report Viewer).
// Chuẩn hóa mọi báo cáo về envelope { code,title,columns,rows,summary,meta }
// để FE dựng bảng động (doc 45 Mục 10.2, màn 44 Mục I.3). Codes (case-insensitive):
//   TRIAL_BALANCE · GL · B01 (CĐKT) · B02 (KQKD) · B03 (LCTT, not_available).
// B01/B02 chạy từ fs_template_lines (FSTemplate) — B02 loại chứng từ chạm 911.
// ===========================================================================

type ColType = "text" | "currency" | "int" | "percent";
type ReportColumn = { key: string; label: string; type: ColType; align: "left" | "right"; indent?: number };
type ReportRow = Record<string, unknown> & { _indent?: number; _bold?: boolean };
type ReportBody = {
  title: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  summary: Record<string, unknown>;
  meta?: Record<string, unknown>;
};

const reportQuerySchema = z.object({
  company_id: z.string().optional(),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  as_of: z.string().regex(DATE_RE).optional(),
  account: z.string().optional(),
  party: z.string().optional(),
  period_id: z.string().optional(),
  fiscal_year_id: z.string().optional(),
});
type ReportQuery = z.infer<typeof reportQuerySchema>;

// Tập query con đủ cho engine BCTC (dùng chung /reports/:code và /financial-statements).
type FsQuery = { from?: string; to?: string; as_of?: string; period_id?: string; fiscal_year_id?: string };

// ---------------------------------------------------------------------------
// buildTrialBalance — bảng cân đối tài khoản (tái dùng logic gl.ts trial-balance:
// số dư đầu = luỹ kế GL trước `from`, phát sinh trong kỳ, số dư cuối).
// ---------------------------------------------------------------------------
type TbAgg = { account_id: string; account_number: string | null; account_name: string; period_debit: number; period_credit: number };

async function buildTrialBalance(db: D1Database, companyId: string, q: ReportQuery): Promise<ReportBody> {
  const periodId = q.period_id ?? null;
  const where: string[] = ["g.company_id = ?"];
  const params: unknown[] = [companyId];
  if (periodId) {
    where.push("g.period_id = ?");
    params.push(periodId);
  }
  if (q.from) {
    where.push("g.posting_date >= ?");
    params.push(q.from);
  }
  if (q.to) {
    where.push("g.posting_date <= ?");
    params.push(q.to);
  }

  // Ngày mốc số dư đầu kỳ = from (hoặc start_date của kỳ nếu lọc theo period_id).
  let openingBefore: string | null = q.from ?? null;
  if (!openingBefore && periodId) {
    const p = await one<{ start_date: string }>(
      db, "SELECT start_date FROM accounting_periods WHERE id = ? AND company_id = ?", periodId, companyId,
    );
    openingBefore = p?.start_date ?? null;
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

  type Combined = {
    account_id: string; account_number: string | null; account_name: string;
    opening_net: number; period_debit: number; period_credit: number;
  };
  const map = new Map<string, Combined>();
  for (const r of aggs) {
    map.set(r.account_id, {
      account_id: r.account_id, account_number: r.account_number, account_name: r.account_name,
      opening_net: 0, period_debit: r.period_debit, period_credit: r.period_credit,
    });
  }
  if (openingBefore) {
    const openRows = await all<{ account_id: string; account_number: string | null; account_name: string; net: number }>(
      db,
      `SELECT g.account_id AS account_id, a.account_number AS account_number, a.account_name AS account_name,
              COALESCE(SUM(g.debit - g.credit),0) AS net
         FROM general_ledger_entries g
         JOIN accounts a ON a.id = g.account_id
        WHERE g.company_id = ? AND g.posting_date < ?
        GROUP BY g.account_id, a.account_number, a.account_name`,
      companyId, openingBefore,
    );
    for (const r of openRows) {
      const existing = map.get(r.account_id);
      if (existing) existing.opening_net = r.net;
      else map.set(r.account_id, {
        account_id: r.account_id, account_number: r.account_number, account_name: r.account_name,
        opening_net: r.net, period_debit: 0, period_credit: 0,
      });
    }
  }

  const combined = [...map.values()].sort((a, b) =>
    (a.account_number ?? "").localeCompare(b.account_number ?? ""),
  );

  let totalOpeningDebit = 0, totalOpeningCredit = 0;
  let totalPeriodDebit = 0, totalPeriodCredit = 0;
  let totalClosingDebit = 0, totalClosingCredit = 0;
  const rows: ReportRow[] = [];
  for (const r of combined) {
    const openingDebit = r.opening_net > 0 ? r.opening_net : 0;
    const openingCredit = r.opening_net < 0 ? -r.opening_net : 0;
    const closingNet = r.opening_net + r.period_debit - r.period_credit;
    const closingDebit = closingNet > 0 ? closingNet : 0;
    const closingCredit = closingNet < 0 ? -closingNet : 0;
    totalOpeningDebit += openingDebit;
    totalOpeningCredit += openingCredit;
    totalPeriodDebit += r.period_debit;
    totalPeriodCredit += r.period_credit;
    totalClosingDebit += closingDebit;
    totalClosingCredit += closingCredit;
    if (openingDebit === 0 && openingCredit === 0 && r.period_debit === 0 && r.period_credit === 0 && closingNet === 0) continue;
    rows.push({
      account_number: r.account_number,
      account_name: r.account_name,
      opening_debit: openingDebit,
      opening_credit: openingCredit,
      period_debit: r.period_debit,
      period_credit: r.period_credit,
      closing_debit: closingDebit,
      closing_credit: closingCredit,
    });
  }

  return {
    title: "Bảng cân đối tài khoản",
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
      total_opening_debit: totalOpeningDebit,
      total_opening_credit: totalOpeningCredit,
      total_period_debit: totalPeriodDebit,
      total_period_credit: totalPeriodCredit,
      total_closing_debit: totalClosingDebit,
      total_closing_credit: totalClosingCredit,
      balanced: totalPeriodDebit === totalPeriodCredit && totalClosingDebit === totalClosingCredit,
    },
    meta: { period_id: periodId, from: q.from ?? null, to: q.to ?? null },
  };
}

// ---------------------------------------------------------------------------
// buildGL — sổ cái 1 TK: phát sinh + số dư luỹ kế (tái dùng logic /general-ledger).
// Yêu cầu q.account (account_id). Lọc thêm q.party (party_id) nếu có.
// ---------------------------------------------------------------------------
type GlEnvEntry = {
  posting_date: string;
  voucher_no: string;
  debit: number;
  credit: number;
  description: string | null;
};

async function buildGL(db: D1Database, companyId: string, q: ReportQuery): Promise<ReportBody> {
  if (!q.account) throw new ApiError("VALIDATION_ERROR", 400, "Thiếu tham số account (tài khoản) cho báo cáo GL.");

  const account = await one<{ id: string; account_number: string | null; account_name: string }>(
    db,
    "SELECT id, account_number, account_name FROM accounts WHERE id = ? AND company_id = ? AND deleted_at IS NULL",
    q.account, companyId,
  );
  if (!account) throw new ApiError("ACCOUNT_NOT_FOUND", 404);

  // Số dư đầu = luỹ kế trước `from` (nếu có).
  let opening = 0;
  if (q.from) {
    const op = await one<{ net: number }>(
      db,
      `SELECT COALESCE(SUM(debit - credit),0) AS net FROM general_ledger_entries
        WHERE company_id = ? AND account_id = ? AND posting_date < ?`,
      companyId, q.account, q.from,
    );
    opening = op?.net ?? 0;
  }

  const where: string[] = ["g.company_id = ?", "g.account_id = ?"];
  const params: unknown[] = [companyId, q.account];
  if (q.from) {
    where.push("g.posting_date >= ?");
    params.push(q.from);
  }
  if (q.to) {
    where.push("g.posting_date <= ?");
    params.push(q.to);
  }
  if (q.party) {
    where.push("g.party_id = ?");
    params.push(q.party);
  }

  const entries = await all<GlEnvEntry>(
    db,
    `SELECT g.posting_date, g.voucher_no, g.debit, g.credit,
            COALESCE(
              (SELECT l.description FROM accounting_voucher_lines l
                WHERE l.voucher_id = g.voucher_id AND l.account_id = g.account_id
                  AND l.description IS NOT NULL AND l.description <> '' LIMIT 1),
              v.remarks
            ) AS description
       FROM general_ledger_entries g
       LEFT JOIN accounting_vouchers v ON v.id = g.voucher_id
      WHERE ${where.join(" AND ")}
      ORDER BY g.posting_date ASC, g.created_at ASC`,
    ...params,
  );

  let running = opening;
  let sumDebit = 0;
  let sumCredit = 0;
  const rows: ReportRow[] = [];
  for (const e of entries) {
    running += e.debit - e.credit;
    sumDebit += e.debit;
    sumCredit += e.credit;
    rows.push({
      posting_date: e.posting_date,
      voucher_no: e.voucher_no,
      description: e.description,
      debit: e.debit,
      credit: e.credit,
      balance: running,
    });
  }

  const title = `Sổ cái tài khoản ${account.account_number ?? ""} — ${account.account_name}`.trim();
  return {
    title,
    columns: [
      { key: "posting_date", label: "Ngày", type: "text", align: "left" },
      { key: "voucher_no", label: "Số CT", type: "text", align: "left" },
      { key: "description", label: "Diễn giải", type: "text", align: "left" },
      { key: "debit", label: "PS Nợ", type: "currency", align: "right" },
      { key: "credit", label: "PS Có", type: "currency", align: "right" },
      { key: "balance", label: "Số dư", type: "currency", align: "right" },
    ],
    rows,
    summary: {
      account_number: account.account_number,
      account_name: account.account_name,
      opening_balance: opening,
      total_debit: sumDebit,
      total_credit: sumCredit,
      closing_balance: running,
    },
    meta: { account: account.id, from: q.from ?? null, to: q.to ?? null },
  };
}

// ---------------------------------------------------------------------------
// FSTemplate helpers — số dư TK theo balance_side + số nhập tay.
// ---------------------------------------------------------------------------
type FsLine = {
  id: string; template_code: string; ma_so: string; label: string;
  indent: number; is_bold: number; sign: number; formula_type: string;
  account_prefixes: string | null; balance_side: string | null; sum_ma_so: string | null; sort_order: number;
};

/**
 * Trình bày số dư theo TÍNH CHẤT tài khoản, GIỮ DẤU (không cắt về 0) — bắt buộc cho BCTC:
 *   DU_CO → -net (dương khi dư Có; âm khi ngược tính chất, vd 421 lỗ = âm → giữ cân đối 270=440);
 *   DU_NO / NET / null → net (dương khi dư Nợ).
 * (Cắt max(...,0) sẽ làm mất số lỗ/số ngược tính chất và phá cân đối bảng — doc review 2026-07-08.)
 */
function applySide(net: number, side: string | null): number {
  if (side === "DU_CO") return -net;
  return net;
}

function splitList(csv: string | null): string[] {
  return (csv ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Số "Nhập tay" (FS Manual Value) theo company + niên độ, fallback 0. */
async function manualValue(db: D1Database, companyId: string, code: string, maSo: string, fyId: string | null): Promise<number> {
  const row = await one<{ amount: number }>(
    db,
    `SELECT amount FROM fs_manual_values
      WHERE company_id = ? AND template_code = ? AND ma_so = ? AND fiscal_year_id IS ?`,
    companyId, code, maSo, fyId,
  );
  return row?.amount ?? 0;
}

// ---------------------------------------------------------------------------
// buildFsStatement — B01/B02 từ fs_template_lines (FSTemplate).
//   B01: số dư đến ngày (to = as_of); B02: phát sinh trong kỳ + loại chứng từ 911.
//   'account_balance' → balancesByPrefixes + balance_side;
//   'sum_ma_so'       → Σ (sign con × giá trị con) — cho phép cộng/trừ;
//   'manual'          → fs_manual_values.
// ---------------------------------------------------------------------------
async function buildFsStatement(db: D1Database, companyId: string, code: "B01" | "B02", q: FsQuery): Promise<ReportBody> {
  const tpl = await one<{ code: string; name: string }>(db, "SELECT code, name FROM fs_templates WHERE code = ?", code);
  const lines = await all<FsLine>(
    db, "SELECT * FROM fs_template_lines WHERE template_code = ? ORDER BY sort_order ASC", code,
  );

  // Khoảng thời gian: cho phép suy từ period_id nếu thiếu from/to/as_of.
  let from = q.from;
  let to = q.to;
  let asOf = q.as_of ?? q.to;
  if (q.period_id && (!to || !from || !asOf)) {
    const p = await one<{ start_date: string; end_date: string }>(
      db, "SELECT start_date, end_date FROM accounting_periods WHERE id = ? AND company_id = ?", q.period_id, companyId,
    );
    if (p) {
      from = from ?? p.start_date;
      to = to ?? p.end_date;
      asOf = asOf ?? p.end_date;
    }
  }

  const fyId = q.fiscal_year_id ?? null;

  // B02 (KQKD) BẮT BUỘC khoảng kỳ: nếu FE xoá kỳ (from rỗng), khoanh về niên độ (ưu tiên
  // fiscal_year_id, else niên độ mới nhất) thay vì cộng cả đời (doc review 2026-07-08).
  if (code === "B02" && !from) {
    const fy = await one<{ start_date: string; end_date: string }>(
      db,
      fyId
        ? "SELECT start_date, end_date FROM fiscal_years WHERE id = ? AND company_id = ?"
        : "SELECT start_date, end_date FROM fiscal_years WHERE company_id = ? ORDER BY start_date DESC LIMIT 1",
      ...(fyId ? [fyId, companyId] : [companyId]),
    );
    if (fy) {
      from = fy.start_date;
      to = to ?? fy.end_date;
      asOf = to;
    }
  }

  const opts = code === "B01" ? { to: asOf } : { from, to, excludeTouch911: true };

  const value = new Map<string, number>();
  const signOf = new Map<string, number>();
  const rows: ReportRow[] = [];

  for (const ln of lines) {
    let amount = 0;
    if (ln.formula_type === "account_balance") {
      const prefixes = splitList(ln.account_prefixes);
      const net = prefixes.length
        ? (await balancesByPrefixes(db, companyId, prefixes, opts)).reduce((s, r) => s + r.net, 0)
        : 0;
      amount = applySide(net, ln.balance_side);
    } else if (ln.formula_type === "sum_ma_so") {
      amount = splitList(ln.sum_ma_so).reduce((s, k) => s + (signOf.get(k) ?? 1) * (value.get(k) ?? 0), 0);
    } else {
      amount = await manualValue(db, companyId, code, ln.ma_so, fyId);
    }
    value.set(ln.ma_so, amount);
    signOf.set(ln.ma_so, ln.sign ?? 1);
    rows.push({ ma_so: ln.ma_so, label: ln.label, amount, _indent: ln.indent ?? 0, _bold: (ln.is_bold ?? 0) === 1 });
  }

  const title = tpl ? `${tpl.name} (${code}-DN)` : code;
  const columns: ReportColumn[] = [
    { key: "label", label: "Chỉ tiêu", type: "text", align: "left" },
    { key: "ma_so", label: "Mã số", type: "text", align: "left" },
    { key: "amount", label: code === "B01" ? "Số cuối kỳ" : "Kỳ này", type: "currency", align: "right" },
  ];

  let summary: Record<string, unknown>;
  let meta: Record<string, unknown>;
  if (code === "B01") {
    const totalAssets = value.get("270") ?? 0;
    const totalResources = value.get("440") ?? 0;
    summary = { total_assets: totalAssets, total_resources: totalResources, balanced: totalAssets === totalResources };
    meta = { as_of: asOf ?? null };
  } else {
    summary = {
      doanh_thu_thuan: value.get("10") ?? 0,
      loi_nhuan_truoc_thue: value.get("50") ?? 0,
      loi_nhuan_sau_thue: value.get("60") ?? 0,
      profit: value.get("60") ?? 0,
    };
    meta = { from: from ?? null, to: to ?? null };
  }

  return { title, columns, rows, summary, meta };
}

// ---------------------------------------------------------------------------
// buildB03 — Báo cáo lưu chuyển tiền tệ (B03-DN), PHƯƠNG PHÁP TRỰC TIẾP (rút gọn).
// Dòng tiền = tác động của TK ĐỐI ỨNG (không phải tiền) trong các chứng từ CÓ chạm
// 111/112: SUM(credit − debit) > 0 = tiền vào, < 0 = tiền ra. Phân loại theo tiền tố
// TK đối ứng thành HĐKD / Đầu tư / Tài chính. Chuyển nội bộ 111↔112 tự triệt tiêu
// (không có TK đối ứng ngoài tiền). Tồn cuối [70] = tồn đầu [60] + thuần [50] → KHỚP
// đúng số dư 111+112 (mọi biến động tiền được phân loại đúng 1 lần).
// ---------------------------------------------------------------------------
const B03_INVEST_PREFIXES = ["211", "212", "213", "217", "218", "221", "222", "228", "241", "121", "128"];
const B03_FINANCE_PREFIXES = ["411", "412", "413", "414", "418", "419", "441", "341", "343", "344"];
function classifyCashFlow(accNo: string | null): "operate" | "invest" | "finance" {
  const n = accNo ?? "";
  if (B03_FINANCE_PREFIXES.some((p) => n.startsWith(p))) return "finance";
  if (B03_INVEST_PREFIXES.some((p) => n.startsWith(p))) return "invest";
  return "operate";
}

async function buildB03(db: D1Database, companyId: string, q: FsQuery): Promise<ReportBody> {
  const to = q.to ?? q.as_of ?? null;
  let from = q.from ?? null;
  if (!from && to) from = `${to.slice(0, 4)}-01-01`; // mặc định: đầu năm của `to`
  const rangeFrom = from ?? "0000-01-01";
  const rangeTo = to ?? "9999-12-31";

  // [60] Tiền tồn đầu kỳ = số dư 111+112 trước `from`.
  const openRow = await one<{ net: number }>(
    db,
    `SELECT COALESCE(SUM(g.debit - g.credit),0) AS net
       FROM general_ledger_entries g JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND (a.account_number LIKE '111%' OR a.account_number LIKE '112%') AND g.posting_date < ?`,
    companyId, rangeFrom,
  );
  const opening = openRow?.net ?? 0;

  // TK đối ứng của các chứng từ chạm tiền, gộp theo số hiệu.
  const counter = await all<{ account_number: string | null; inflow: number }>(
    db,
    `SELECT a.account_number AS account_number, COALESCE(SUM(g.credit - g.debit),0) AS inflow
       FROM general_ledger_entries g JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND g.posting_date >= ? AND g.posting_date <= ?
        AND a.account_number NOT LIKE '111%' AND a.account_number NOT LIKE '112%'
        AND g.voucher_id IN (
          SELECT DISTINCT g2.voucher_id FROM general_ledger_entries g2 JOIN accounts a2 ON a2.id = g2.account_id
           WHERE g2.company_id = ? AND g2.posting_date >= ? AND g2.posting_date <= ?
             AND (a2.account_number LIKE '111%' OR a2.account_number LIKE '112%'))
      GROUP BY a.account_number`,
    companyId, rangeFrom, rangeTo, companyId, rangeFrom, rangeTo,
  );

  const cat = { operate: { in: 0, out: 0 }, invest: { in: 0, out: 0 }, finance: { in: 0, out: 0 } };
  for (const r of counter) {
    const c = classifyCashFlow(r.account_number);
    if (r.inflow >= 0) cat[c].in += r.inflow;
    else cat[c].out += -r.inflow;
  }
  const netOp = cat.operate.in - cat.operate.out;
  const netInv = cat.invest.in - cat.invest.out;
  const netFin = cat.finance.in - cat.finance.out;
  const netChange = netOp + netInv + netFin;
  const closing = opening + netChange;

  const R = (ma: string, label: string, amount: number, indent = 0, bold = false): ReportRow => ({ ma_so: ma, label, amount, _indent: indent, _bold: bold });
  const rows: ReportRow[] = [
    R("", "I. Lưu chuyển tiền từ hoạt động kinh doanh", 0, 0, true),
    R("01", "Tiền thu từ bán hàng, cung cấp dịch vụ và doanh thu khác", cat.operate.in, 1),
    R("02", "Tiền chi cho người bán, người lao động, thuế và chi phí khác", -cat.operate.out, 1),
    R("20", "Lưu chuyển tiền thuần từ hoạt động kinh doanh", netOp, 0, true),
    R("", "II. Lưu chuyển tiền từ hoạt động đầu tư", 0, 0, true),
    R("21", "Tiền thu thanh lý, nhượng bán TSCĐ và thu hồi đầu tư", cat.invest.in, 1),
    R("27", "Tiền chi mua sắm, xây dựng TSCĐ và đầu tư", -cat.invest.out, 1),
    R("30", "Lưu chuyển tiền thuần từ hoạt động đầu tư", netInv, 0, true),
    R("", "III. Lưu chuyển tiền từ hoạt động tài chính", 0, 0, true),
    R("31", "Tiền thu từ góp vốn và đi vay", cat.finance.in, 1),
    R("34", "Tiền chi trả nợ gốc vay, cổ tức và hoàn vốn", -cat.finance.out, 1),
    R("40", "Lưu chuyển tiền thuần từ hoạt động tài chính", netFin, 0, true),
    R("50", "Lưu chuyển tiền thuần trong kỳ", netChange, 0, true),
    R("60", "Tiền và tương đương tiền đầu kỳ", opening, 0),
    R("70", "Tiền và tương đương tiền cuối kỳ", closing, 0, true),
  ];
  const columns: ReportColumn[] = [
    { key: "label", label: "Chỉ tiêu", type: "text", align: "left" },
    { key: "ma_so", label: "Mã số", type: "text", align: "left" },
    { key: "amount", label: "Kỳ này", type: "currency", align: "right" },
  ];
  return {
    title: "Báo cáo lưu chuyển tiền tệ (B03-DN)",
    columns, rows,
    summary: { net_operating: netOp, net_investing: netInv, net_financing: netFin, net_change: netChange, opening, closing, method: "direct" },
    meta: { from: from ?? null, to: to ?? null },
  };
}

// ---------------------------------------------------------------------------
// buildB09 — Thuyết minh BCTC (B09-DN, rút gọn): thông tin bổ sung số liệu cho
// các khoản mục BCĐKT (số dư đến ngày) + KQKD (phát sinh trong kỳ). Suy từ GL.
// ---------------------------------------------------------------------------
async function buildB09(db: D1Database, companyId: string, q: FsQuery): Promise<ReportBody> {
  const asOf = q.as_of ?? q.to ?? null;
  const to = q.to ?? q.as_of ?? null;
  let from = q.from ?? null;
  if (!from && to) from = `${to.slice(0, 4)}-01-01`;

  const sumNet = async (prefixes: string[], opts: { to?: string; from?: string } = {}): Promise<number> =>
    (await balancesByPrefixes(db, companyId, prefixes, opts)).reduce((s, r) => s + r.net, 0);
  const bal = (prefixes: string[]) => sumNet(prefixes, { to: asOf ?? undefined });          // dư Nợ (net)
  const balCr = async (prefixes: string[]) => -(await sumNet(prefixes, { to: asOf ?? undefined })); // dư Có
  const rev = async (prefixes: string[]) => -(await sumNet(prefixes, { from: from ?? undefined, to: to ?? undefined })); // DT (credit−debit)
  const exp = (prefixes: string[]) => sumNet(prefixes, { from: from ?? undefined, to: to ?? undefined }); // CP (debit−credit)

  const R = (label: string, amount: number | null, indent = 0, bold = false): ReportRow => ({ label, ma_so: "", amount: amount ?? 0, _indent: indent, _bold: bold });
  const rows: ReportRow[] = [];

  // V. Bổ sung BCĐKT (số dư đến ngày).
  rows.push(R("V. Thông tin bổ sung cho các khoản mục Bảng cân đối kế toán", null, 0, true));
  const tm = await bal(["111"]), tg = await bal(["112"]);
  rows.push(R("1. Tiền", tm + tg, 1, true), R("- Tiền mặt (111)", tm, 2), R("- Tiền gửi ngân hàng (112)", tg, 2));
  rows.push(R("2. Phải thu của khách hàng (131)", await bal(["131"]), 1, true));
  const [i152, i153, i154, i155, i156] = [await bal(["152"]), await bal(["153"]), await bal(["154"]), await bal(["155"]), await bal(["156"])];
  rows.push(R("3. Hàng tồn kho", i152 + i153 + i154 + i155 + i156, 1, true),
    R("- Nguyên liệu, vật liệu (152)", i152, 2), R("- Công cụ, dụng cụ (153)", i153, 2),
    R("- Chi phí SXKD dở dang (154)", i154, 2), R("- Thành phẩm (155)", i155, 2), R("- Hàng hóa (156)", i156, 2));
  const ng = await bal(["211"]), hm = await bal(["214"]); // 214 dư Có → net âm
  rows.push(R("4. Tài sản cố định hữu hình", ng + hm, 1, true),
    R("- Nguyên giá (211)", ng, 2), R("- Hao mòn lũy kế (214)", hm, 2), R("- Giá trị còn lại", ng + hm, 2));
  rows.push(R("5. Phải trả người bán (331)", await balCr(["331"]), 1, true));
  rows.push(R("6. Thuế và các khoản phải nộp Nhà nước (333)", await balCr(["333"]), 1, true));
  const von = await balCr(["411"]), lnst = await balCr(["421"]);
  rows.push(R("7. Vốn chủ sở hữu", von + lnst, 1, true), R("- Vốn góp của chủ sở hữu (411)", von, 2), R("- LNST chưa phân phối (421)", lnst, 2));

  // VI. Bổ sung KQKD (phát sinh trong kỳ).
  rows.push(R("VI. Thông tin bổ sung cho các khoản mục Báo cáo KQKD (trong kỳ)", null, 0, true));
  rows.push(R("- Doanh thu bán hàng và cung cấp DV (511)", await rev(["511"]), 1));
  rows.push(R("- Doanh thu hoạt động tài chính (515)", await rev(["515"]), 1));
  rows.push(R("- Giá vốn hàng bán (632)", await exp(["632"]), 1));
  rows.push(R("- Chi phí tài chính (635)", await exp(["635"]), 1));
  rows.push(R("- Chi phí quản lý kinh doanh (642)", await exp(["642"]), 1));
  rows.push(R("- Chi phí thuế TNDN (821)", await exp(["821"]), 1));

  const columns: ReportColumn[] = [
    { key: "label", label: "Chỉ tiêu", type: "text", align: "left" },
    { key: "ma_so", label: "", type: "text", align: "left" },
    { key: "amount", label: "Số tiền", type: "currency", align: "right" },
  ];
  return {
    title: "Bản thuyết minh Báo cáo tài chính (B09-DN)",
    columns, rows,
    summary: { method: "rút gọn — số liệu từ sổ cái" },
    meta: { as_of: asOf ?? null, from: from ?? null, to: to ?? null },
  };
}

// ---------------------------------------------------------------------------
// runReport — dispatcher chung cho /reports/:code và /:code.
// ---------------------------------------------------------------------------
async function runReport(c: AppContext) {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, reportQuerySchema);
  const code = (c.req.param("code") ?? "").toUpperCase();

  let body: ReportBody;
  switch (code) {
    case "TRIAL_BALANCE":
      body = await buildTrialBalance(db, companyId, q);
      break;
    case "GL":
      body = await buildGL(db, companyId, q);
      break;
    case "B01":
      body = await buildFsStatement(db, companyId, "B01", q);
      break;
    case "B02":
      body = await buildFsStatement(db, companyId, "B02", q);
      break;
    case "B03":
      body = await buildB03(db, companyId, q);
      break;
    case "B09":
      body = await buildB09(db, companyId, q);
      break;
    default:
      throw new ApiError("REPORT_CODE_INVALID", 400);
  }

  return ok(c, {
    code,
    title: body.title,
    columns: body.columns,
    rows: body.rows,
    summary: body.summary,
    meta: { company_id: companyId, ...(body.meta ?? {}), generated_at: nowIso() },
  });
}

// Đăng ký: các path CỤ THỂ trước, generic 1-đoạn `/:code` ĐĂNG KÝ CUỐI để không
// che /general-ledger, /bctc/*. (/general-ledger, /bctc/* static → Hono ưu tiên sẵn.)
reportRoutes.get("/reports/:code", requirePermission(RESOURCE, "view"), runReport);
reportRoutes.get("/:code", requirePermission(RESOURCE, "view"), runReport);

// ===========================================================================
// GET /api/financial-statements?type=B01|B02|B03 — alias tiện ích cho BCTC
// (doc 45 Mục 10.3). Gọi cùng engine buildFsStatement, trả cùng envelope.
// Mount ở index: app.route("/api/financial-statements", financialStatementsRoutes).
// ===========================================================================
export const financialStatementsRoutes = new Hono<AppEnv>();
financialStatementsRoutes.use("*", authMiddleware);
financialStatementsRoutes.use("*", resolveCompany);

const fsAliasQuerySchema = z.object({
  company_id: z.string().optional(),
  type: z.enum(["B01", "B02", "B03", "B09"]).optional().default("B01"),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  as_of: z.string().regex(DATE_RE).optional(),
  period_id: z.string().optional(),
  fiscal_year_id: z.string().optional(),
});

financialStatementsRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, fsAliasQuerySchema);

  const body = q.type === "B03"
    ? await buildB03(db, companyId, q)
    : q.type === "B09"
    ? await buildB09(db, companyId, q)
    : await buildFsStatement(db, companyId, q.type, q);
  return ok(c, {
    code: q.type,
    title: body.title,
    columns: body.columns,
    rows: body.rows,
    summary: body.summary,
    meta: { company_id: companyId, ...(body.meta ?? {}), generated_at: nowIso() },
  });
});
