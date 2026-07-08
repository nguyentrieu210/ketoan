import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";

/* ============================================================================
 * CÔNG NỢ AR/AP — báo cáo suy diễn từ general_ledger_entries (gắn party trên
 * dòng 131/331). KHÔNG bảng mới. type='receivable' (131, dư Nợ) | 'payable'
 * (331, dư Có). Số dư trình bày DƯƠNG theo bản chất từng loại.
 *   GET /debt/summary?type&from&to     — bảng tổng hợp (dư đầu/PS/dư cuối theo đối tượng)
 *   GET /debt/ledger?type&party_id&from&to — sổ chi tiết công nợ (số dư lũy kế)
 *   GET /debt/aging?type&as_of         — phân tích tuổi nợ theo đối tượng
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEBT_TYPE = z.enum(["receivable", "payable"]);
type DebtType = z.infer<typeof DEBT_TYPE>;

const PREFIX: Record<DebtType, string> = { receivable: "131", payable: "331" };
/** Số dư dương theo loại: receivable = Nợ−Có; payable = Có−Nợ. */
const signed = (type: DebtType, debit: number, credit: number): number => (type === "receivable" ? debit - credit : credit - debit);

export const debtRoutes = new Hono<AppEnv>();
debtRoutes.use("*", authMiddleware);
debtRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET /debt/summary — bảng tổng hợp công nợ theo đối tượng.
// ---------------------------------------------------------------------------
const summarySchema = z.object({
  company_id: z.string().optional(),
  type: DEBT_TYPE.default("receivable"),
  from: z.string().regex(DATE_RE),
  to: z.string().regex(DATE_RE),
});

debtRoutes.get("/summary", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, summarySchema);
  const like = `${PREFIX[q.type]}%`;

  const rows = await all<{ party_id: string; party_code: string | null; party_name: string | null; open_net: number; debit: number; credit: number }>(
    db,
    `SELECT g.party_id AS party_id, p.code AS party_code, p.name AS party_name,
            COALESCE(SUM(CASE WHEN g.posting_date <  ? THEN g.debit - g.credit ELSE 0 END),0) AS open_net,
            COALESCE(SUM(CASE WHEN g.posting_date >= ? AND g.posting_date <= ? THEN g.debit  ELSE 0 END),0) AS debit,
            COALESCE(SUM(CASE WHEN g.posting_date >= ? AND g.posting_date <= ? THEN g.credit ELSE 0 END),0) AS credit
       FROM general_ledger_entries g
       JOIN accounts a ON a.id = g.account_id
       LEFT JOIN parties p ON p.id = g.party_id
      WHERE g.company_id = ? AND a.account_number LIKE ? AND g.party_id IS NOT NULL AND g.posting_date <= ?
      GROUP BY g.party_id, p.code, p.name
      ORDER BY p.code ASC`,
    q.from, q.from, q.to, q.from, q.to, companyId, like, q.to,
  );

  const items = rows
    .map((r) => {
      const opening = q.type === "receivable" ? r.open_net : -r.open_net;
      const closing = opening + signed(q.type, r.debit, r.credit);
      return { party_id: r.party_id, party_code: r.party_code, party_name: r.party_name ?? "(không rõ)", opening, debit: r.debit, credit: r.credit, closing };
    })
    .filter((r) => r.opening !== 0 || r.debit !== 0 || r.credit !== 0); // bỏ đối tượng không phát sinh

  const totals = items.reduce(
    (a, r) => ({ opening: a.opening + r.opening, debit: a.debit + r.debit, credit: a.credit + r.credit, closing: a.closing + r.closing }),
    { opening: 0, debit: 0, credit: 0, closing: 0 },
  );
  return ok(c, { type: q.type, from: q.from, to: q.to, items, totals });
});

// ---------------------------------------------------------------------------
// GET /debt/ledger — sổ chi tiết công nợ 1 đối tượng (số dư lũy kế từng chứng từ).
// ---------------------------------------------------------------------------
const ledgerSchema = z.object({
  company_id: z.string().optional(),
  type: DEBT_TYPE.default("receivable"),
  party_id: z.string().min(1),
  from: z.string().regex(DATE_RE),
  to: z.string().regex(DATE_RE),
});

debtRoutes.get("/ledger", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, ledgerSchema);
  const like = `${PREFIX[q.type]}%`;

  const party = await one<{ id: string; code: string; name: string; tax_code: string | null }>(
    db, "SELECT id, code, name, tax_code FROM parties WHERE id = ? AND company_id = ?", q.party_id, companyId,
  );
  if (!party) throw new ApiError("PARTY_NOT_FOUND", 404);

  const openRow = await one<{ debit: number; credit: number }>(
    db,
    `SELECT COALESCE(SUM(g.debit),0) AS debit, COALESCE(SUM(g.credit),0) AS credit
       FROM general_ledger_entries g JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND a.account_number LIKE ? AND g.party_id = ? AND g.posting_date < ?`,
    companyId, like, q.party_id, q.from,
  );
  const opening = signed(q.type, openRow?.debit ?? 0, openRow?.credit ?? 0);

  const raw = await all<{ posting_date: string; voucher_no: string; voucher_type: string; account_number: string | null; debit: number; credit: number; description: string | null }>(
    db,
    `SELECT g.posting_date AS posting_date, g.voucher_no AS voucher_no, g.voucher_type AS voucher_type,
            a.account_number AS account_number, g.debit AS debit, g.credit AS credit,
            (SELECT l.description FROM accounting_voucher_lines l WHERE l.voucher_id = g.voucher_id AND l.account_id = g.account_id LIMIT 1) AS description
       FROM general_ledger_entries g JOIN accounts a ON a.id = g.account_id
      WHERE g.company_id = ? AND a.account_number LIKE ? AND g.party_id = ?
        AND g.posting_date >= ? AND g.posting_date <= ?
      ORDER BY g.posting_date ASC, g.created_at ASC`,
    companyId, like, q.party_id, q.from, q.to,
  );

  let balance = opening;
  let debitTotal = 0, creditTotal = 0;
  const rows = raw.map((r) => {
    balance += signed(q.type, r.debit, r.credit);
    debitTotal += r.debit; creditTotal += r.credit;
    return { posting_date: r.posting_date, voucher_no: r.voucher_no, voucher_type: r.voucher_type, account_number: r.account_number, description: r.description, debit: r.debit, credit: r.credit, balance };
  });

  return ok(c, { type: q.type, party, from: q.from, to: q.to, opening, rows, debit_total: debitTotal, credit_total: creditTotal, closing: balance });
});

// ---------------------------------------------------------------------------
// GET /debt/aging — phân tích tuổi nợ theo đối tượng (bucket theo tuổi giao dịch cuối).
// XẤP XỈ: core chưa có hạn thanh toán → tuổi = số ngày kể từ posting_date gần nhất.
// ---------------------------------------------------------------------------
const agingSchema = z.object({
  company_id: z.string().optional(),
  type: DEBT_TYPE.default("receivable"),
  as_of: z.string().regex(DATE_RE).optional(),
});

debtRoutes.get("/aging", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, agingSchema);
  const like = `${PREFIX[q.type]}%`;
  const asOf = q.as_of ?? null;

  const rows = await all<{ party_id: string; party_code: string | null; party_name: string | null; debit: number; credit: number; last_date: string | null }>(
    db,
    `SELECT g.party_id AS party_id, p.code AS party_code, p.name AS party_name,
            COALESCE(SUM(g.debit),0) AS debit, COALESCE(SUM(g.credit),0) AS credit, MAX(g.posting_date) AS last_date
       FROM general_ledger_entries g JOIN accounts a ON a.id = g.account_id
       LEFT JOIN parties p ON p.id = g.party_id
      WHERE g.company_id = ? AND a.account_number LIKE ? AND g.party_id IS NOT NULL
        ${asOf ? "AND g.posting_date <= ?" : ""}
      GROUP BY g.party_id, p.code, p.name`,
    ...(asOf ? [companyId, like, asOf] : [companyId, like]),
  );

  const refMs = asOf ? Date.parse(asOf) : Date.now();
  const items = rows
    .map((r) => {
      const bal = signed(q.type, r.debit, r.credit);
      const ts = r.last_date ? Date.parse(r.last_date) : NaN;
      const age = Number.isFinite(ts) ? Math.floor((refMs - ts) / 86_400_000) : 9999;
      return {
        party_id: r.party_id, party_code: r.party_code, party_name: r.party_name ?? "(không rõ)",
        total: bal,
        b0_30: age <= 30 ? bal : 0, b31_60: age > 30 && age <= 60 ? bal : 0,
        b61_90: age > 60 && age <= 90 ? bal : 0, b90p: age > 90 ? bal : 0,
      };
    })
    .filter((r) => r.total !== 0)
    .sort((a, b) => b.total - a.total);

  const totals = items.reduce(
    (a, r) => ({ total: a.total + r.total, b0_30: a.b0_30 + r.b0_30, b31_60: a.b31_60 + r.b31_60, b61_90: a.b61_90 + r.b61_90, b90p: a.b90p + r.b90p }),
    { total: 0, b0_30: 0, b31_60: 0, b61_90: 0, b90p: 0 },
  );
  return ok(c, { type: q.type, as_of: asOf, items, totals });
});
