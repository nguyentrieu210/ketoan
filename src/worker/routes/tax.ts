import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { writeAudit } from "../lib/audit";
import { parseQuery, parseBody } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { pickTarget } from "../lib/ledger";
import { postVoucher } from "../lib/posting";

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

export const taxRoutes = new Hono<AppEnv>();
taxRoutes.use("*", authMiddleware);
taxRoutes.use("*", resolveCompany);

const rangeSchema = z.object({
  company_id: z.string().optional(),
  from: z.string().regex(DATE_RE),
  to: z.string().regex(DATE_RE),
});

// ---------------------------------------------------------------------------
// Bảng kê hóa đơn (dùng chung cho bán ra / mua vào) — từ hóa đơn đã ghi sổ.
// ---------------------------------------------------------------------------
async function invoiceListing(db: D1Database, companyId: string, direction: "sales" | "purchase", from: string, to: string) {
  const rows = await all<{
    id: string; invoice_no: string | null; posting_date: string;
    invoice_symbol: string | null; invoice_number: string | null; invoice_date: string | null;
    party_name: string | null; party_tax_code: string | null;
    net_amount: number; tax_amount: number; total_amount: number;
  }>(
    db,
    `SELECT id, invoice_no, posting_date, invoice_symbol, invoice_number, invoice_date,
            party_name, party_tax_code, net_amount, tax_amount, total_amount
       FROM invoices
      WHERE company_id = ? AND direction = ? AND status = 'posted' AND deleted_at IS NULL
        AND posting_date >= ? AND posting_date <= ?
      ORDER BY posting_date ASC, invoice_no ASC`,
    companyId, direction, from, to,
  );
  const summary = rows.reduce(
    (a, r) => ({ net: a.net + r.net_amount, tax: a.tax + r.tax_amount, total: a.total + r.total_amount }),
    { net: 0, tax: 0, total: 0 },
  );
  return { items: rows, summary, count: rows.length };
}

// GET /api/tax/gtgt/sales-list — bảng kê hóa đơn, chứng từ HH-DV BÁN RA.
taxRoutes.get("/gtgt/sales-list", requirePermission(RESOURCE, "view"), async (c) => {
  const q = parseQuery(c, rangeSchema);
  const data = await invoiceListing(c.env.CUSTOMER_DB, c.get("companyId"), "sales", q.from, q.to);
  return ok(c, { direction: "sales", from: q.from, to: q.to, ...data });
});

// GET /api/tax/gtgt/purchase-list — bảng kê hóa đơn, chứng từ HH-DV MUA VÀO.
taxRoutes.get("/gtgt/purchase-list", requirePermission(RESOURCE, "view"), async (c) => {
  const q = parseQuery(c, rangeSchema);
  const data = await invoiceListing(c.env.CUSTOMER_DB, c.get("companyId"), "purchase", q.from, q.to);
  return ok(c, { direction: "purchase", from: q.from, to: q.to, ...data });
});

// ---------------------------------------------------------------------------
// GET /api/tax/gtgt/declaration — Tờ khai thuế GTGT (mẫu 01/GTGT, rút gọn).
// Gom theo thuế suất. LƯU Ý: MVP CHƯA cấn trừ thuế kỳ trước chuyển sang ([22]).
// ---------------------------------------------------------------------------
taxRoutes.get("/gtgt/declaration", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, rangeSchema);

  const rows = await all<{ direction: string; tax_rate: number | null; net: number; tax: number }>(
    db,
    `SELECT i.direction AS direction, l.tax_rate AS tax_rate,
            COALESCE(SUM(l.amount),0) AS net, COALESCE(SUM(l.tax_amount),0) AS tax
       FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
      WHERE i.company_id = ? AND i.status = 'posted' AND i.deleted_at IS NULL
        AND i.posting_date >= ? AND i.posting_date <= ?
      GROUP BY i.direction, l.tax_rate
      ORDER BY i.direction, l.tax_rate`,
    companyId, q.from, q.to,
  );

  const side = (dir: string) => {
    const byRate = rows
      .filter((r) => r.direction === dir)
      .map((r) => ({ rate: r.tax_rate, net: r.net, vat: r.tax }));
    return {
      net: byRate.reduce((a, r) => a + r.net, 0),
      vat: byRate.reduce((a, r) => a + r.vat, 0),
      by_rate: byRate,
    };
  };
  const output = side("sales");   // thuế GTGT đầu ra
  const input = side("purchase"); // thuế GTGT đầu vào được khấu trừ

  const vatPayable = Math.max(0, output.vat - input.vat);       // [40] phải nộp
  const vatCarryForward = Math.max(0, input.vat - output.vat);  // [43] còn được khấu trừ kỳ sau

  return ok(c, {
    from: q.from, to: q.to,
    output, input,
    vat_payable: vatPayable,
    vat_carry_forward: vatCarryForward,
    note: "Rút gọn — chưa cấn trừ thuế còn được khấu trừ kỳ trước chuyển sang.",
  });
});

// ---------------------------------------------------------------------------
// POST /api/tax/gtgt/settle — kết chuyển thuế GTGT cuối kỳ.
// Nợ 3331 / Có 133 = min(số dư Có 3331, số dư Nợ 133) tính đến ngày `to`.
// Sinh chứng từ JV + ghi sổ qua engine. Idempotent yếu: chỉ chạy khi còn dư cấn trừ.
// ---------------------------------------------------------------------------
const settleSchema = z.object({
  to: z.string().regex(DATE_RE),
  posting_date: z.string().regex(DATE_RE).optional(),
});

async function accountBalance(db: D1Database, companyId: string, accountId: string, to: string): Promise<{ debit: number; credit: number }> {
  const r = await one<{ debit: number; credit: number }>(
    db,
    `SELECT COALESCE(SUM(debit),0) AS debit, COALESCE(SUM(credit),0) AS credit
       FROM general_ledger_entries WHERE company_id = ? AND account_id = ? AND posting_date <= ?`,
    companyId, accountId, to,
  );
  return { debit: r?.debit ?? 0, credit: r?.credit ?? 0 };
}

taxRoutes.post("/gtgt/settle", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, settleSchema);
  const postingDate = body.posting_date ?? body.to;

  const outputAcc = await pickTarget(db, companyId, ["3331", "333"]); // thuế đầu ra (dư Có)
  const inputAcc = await pickTarget(db, companyId, ["133"]);          // thuế đầu vào (dư Nợ)
  if (!outputAcc || !inputAcc) throw new ApiError("TAX_ACCOUNT_NOT_FOUND", 422, "Thiếu tài khoản 3331 hoặc 133.");

  const ob = await accountBalance(db, companyId, outputAcc.id, body.to);
  const ib = await accountBalance(db, companyId, inputAcc.id, body.to);
  const outputVat = ob.credit - ob.debit; // dư Có
  const inputVat = ib.debit - ib.credit;  // dư Nợ
  const offset = Math.min(outputVat, inputVat);
  if (offset <= 0) {
    throw new ApiError("NOTHING_TO_SETTLE", 422, "Không có số thuế GTGT để kết chuyển (đầu ra hoặc đầu vào ≤ 0).");
  }

  // Tạo chứng từ JV: Nợ 3331 / Có 133 = offset.
  const voucherId = genId("vch");
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO accounting_vouchers
           (id, company_id, voucher_type, voucher_no, posting_date, status, total_debit, total_credit, remarks, created_by, created_at, updated_at)
         VALUES (?,?, 'JV', NULL, ?, 'draft', ?, ?, ?, ?, ?, ?)`,
      )
      .bind(voucherId, companyId, postingDate, offset, offset, `Kết chuyển thuế GTGT đến ${body.to}`, user.id, now, now),
    db
      .prepare(
        `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
         VALUES (?,?,?,?,0,NULL,NULL,?,1)`,
      )
      .bind(genId("vln"), voucherId, outputAcc.id, offset, "Kết chuyển thuế GTGT đầu ra"),
    db
      .prepare(
        `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
         VALUES (?,?,?,0,?,NULL,NULL,?,2)`,
      )
      .bind(genId("vln"), voucherId, inputAcc.id, offset, "Kết chuyển thuế GTGT được khấu trừ"),
  ];
  await db.batch(stmts);

  let voucher;
  try {
    const res = await postVoucher(db, companyId, voucherId, user.id);
    voucher = res.voucher;
  } catch (e) {
    await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run();
    throw e;
  }

  await writeAudit(c.env.PLATFORM_DB, {
    action: "tax.gtgt.settle", actor_user_id: user.id, target_type: "Voucher", target_id: voucherId,
    company_id: companyId, after: { offset, output_vat: outputVat, input_vat: inputVat }, ip: ipOf(c),
  });
  return ok(c, {
    voucher,
    settled_amount: offset,
    output_vat: outputVat,
    input_vat: inputVat,
    remaining_output_vat: outputVat - offset,
    remaining_input_vat: inputVat - offset,
  });
});
