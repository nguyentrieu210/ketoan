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
import { postVoucher, cancelVoucher, assertAccountsPostable } from "../lib/posting";
import { assertCogsStock, issueStockCogs, reverseStockCogs, reverseStockReceipt, receiveStockPurchase, loadCogsItem } from "../lib/stock";
import { resolveWarehouse } from "../lib/warehouse";
import {
  computeInvoiceTotals,
  buildInvoiceVoucherLines,
  type InvoiceDirection,
} from "../lib/invoice-posting";

// Hóa đơn dùng chung RESOURCE "Voucher" (cùng vai trò quản chứng từ → khỏi seed quyền mới).
const RESOURCE = "Voucher";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DIRECTION = z.enum(["sales", "purchase"]);
const INV_STATUS = z.enum(["draft", "posted", "cancelled"]);
/** Thuế suất GTGT hợp lệ VN: 0/5/8/10 %; null = không chịu thuế (KCT). */
const TAX_RATE = z.union([z.literal(0), z.literal(5), z.literal(8), z.literal(10)]).nullable();
const money = z.number().int().min(0);

// Số hiệu/tên TK điều khiển theo chiều hóa đơn.
const CONTROL_PREFIX: Record<InvoiceDirection, string[]> = { sales: ["131"], purchase: ["331"] };
const TAX_PREFIX: Record<InvoiceDirection, string[]> = { sales: ["3331", "333"], purchase: ["133"] };
const VOUCHER_TYPE: Record<InvoiceDirection, "SI" | "PI"> = { sales: "SI", purchase: "PI" };
const PARTY_TYPE: Record<InvoiceDirection, "customer" | "supplier"> = { sales: "customer", purchase: "supplier" };

type InvoiceRow = {
  id: string;
  company_id: string;
  direction: string;
  invoice_no: string | null;
  posting_date: string;
  party_type: string;
  party_id: string;
  party_tax_code: string | null;
  party_name: string | null;
  invoice_symbol: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  control_account_id: string;
  tax_account_id: string | null;
  net_amount: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  status: string;
  voucher_id: string | null;
  description: string | null;
  created_by: string | null;
  posted_by: string | null;
  posted_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

const INVOICE_COLS =
  "id, company_id, direction, invoice_no, posting_date, party_type, party_id, party_tax_code, party_name, " +
  "invoice_symbol, invoice_number, invoice_date, control_account_id, tax_account_id, net_amount, tax_amount, " +
  "total_amount, paid_amount, status, voucher_id, description, created_by, posted_by, posted_at, cancelled_by, cancelled_at, " +
  "cancel_reason, created_at, updated_at, deleted_at";

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

export const invoiceRoutes = new Hono<AppEnv>();
invoiceRoutes.use("*", authMiddleware);
invoiceRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// GET / — danh sách hóa đơn theo company. Lọc direction/status/party/khoảng ngày/q.
// ---------------------------------------------------------------------------
const listQuerySchema = z.object({
  company_id: z.string().optional(),
  direction: DIRECTION.optional(),
  status: INV_STATUS.optional(),
  party_id: z.string().optional(),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

invoiceRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const query = parseQuery(c, listQuerySchema);

  const where: string[] = ["company_id = ?", "deleted_at IS NULL"];
  const params: unknown[] = [companyId];
  if (query.direction) {
    where.push("direction = ?");
    params.push(query.direction);
  }
  if (query.status) {
    where.push("status = ?");
    params.push(query.status);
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
  if (query.q && query.q.trim()) {
    where.push("(invoice_no LIKE ? OR invoice_number LIKE ? OR party_name LIKE ? OR description LIKE ?)");
    const like = `%${query.q.trim()}%`;
    params.push(like, like, like, like);
  }
  const whereSql = where.join(" AND ");

  const totalRow = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM invoices WHERE ${whereSql}`, ...params);
  const total = totalRow?.n ?? 0;
  const items = await all<InvoiceRow>(
    db,
    `SELECT ${INVOICE_COLS} FROM invoices WHERE ${whereSql}
      ORDER BY posting_date DESC, created_at DESC LIMIT ? OFFSET ?`,
    ...params, query.limit, query.offset,
  );
  return ok(c, { items, total, limit: query.limit, offset: query.offset, has_more: query.offset + items.length < total });
});

// ---------------------------------------------------------------------------
// GET /:id — chi tiết header + lines + chứng từ đã ghi sổ (nếu có).
// ---------------------------------------------------------------------------
invoiceRoutes.get("/:id", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const inv = await one<InvoiceRow>(
    db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ? AND company_id = ? AND deleted_at IS NULL`,
    c.req.param("id"), companyId,
  );
  if (!inv) throw new ApiError("INVOICE_NOT_FOUND", 404);
  const lines = await all(
    db,
    `SELECT l.id, l.line_no, l.description, l.quantity, l.unit_price, l.account_id, l.amount, l.tax_rate, l.tax_amount,
            l.item_id, l.warehouse_id, a.account_number AS account_number, a.account_name AS account_name
       FROM invoice_lines l LEFT JOIN accounts a ON a.id = l.account_id
      WHERE l.invoice_id = ? ORDER BY l.line_no ASC`,
    inv.id,
  );
  let voucher = null;
  if (inv.voucher_id) {
    voucher = await one(
      db, "SELECT id, voucher_no, voucher_type, status, posting_date FROM accounting_vouchers WHERE id = ?",
      inv.voucher_id,
    );
  }
  const payments = await all(
    db,
    `SELECT p.id, p.payment_date, p.amount, p.cash_account_id, p.voucher_id, p.description,
            v.voucher_no AS voucher_no, a.account_number AS cash_account_number
       FROM invoice_payments p
       LEFT JOIN accounting_vouchers v ON v.id = p.voucher_id
       LEFT JOIN accounts a ON a.id = p.cash_account_id
      WHERE p.invoice_id = ? ORDER BY p.created_at ASC`,
    inv.id,
  );
  return ok(c, { item: inv, lines, voucher, payments, remaining: inv.total_amount - inv.paid_amount });
});

// ---------------------------------------------------------------------------
// Helper: nạp + validate đối tượng (KH/NCC) đúng chiều, đúng company, còn active.
// ---------------------------------------------------------------------------
async function loadParty(db: D1Database, companyId: string, direction: InvoiceDirection, partyId: string) {
  const p = await one<{ id: string; party_type: string; name: string; tax_code: string | null; status: string; deleted_at: string | null }>(
    db, "SELECT id, party_type, name, tax_code, status, deleted_at FROM parties WHERE id = ? AND company_id = ?",
    partyId, companyId,
  );
  if (!p || p.deleted_at) throw new ApiError("PARTY_NOT_FOUND", 422);
  if (p.party_type !== PARTY_TYPE[direction]) {
    throw new ApiError("VALIDATION_ERROR", 422, `Hóa đơn ${direction === "sales" ? "bán" : "mua"} yêu cầu đối tượng là ${PARTY_TYPE[direction]}.`);
  }
  if (p.status !== "active") throw new ApiError("PARTY_NOT_FOUND", 422, "Đối tượng đang ngừng hoạt động.");
  return p;
}

/** Resolve TK điều khiển (131/331) + TK thuế (3331/133) theo số hiệu. Bắt buộc có control. */
async function resolveControlAccounts(db: D1Database, companyId: string, direction: InvoiceDirection) {
  const control = await pickTarget(db, companyId, CONTROL_PREFIX[direction]);
  if (!control) {
    throw new ApiError("CONTROL_ACCOUNT_NOT_FOUND", 422, `Chưa có tài khoản ${CONTROL_PREFIX[direction][0]} trong hệ thống tài khoản.`);
  }
  const tax = await pickTarget(db, companyId, TAX_PREFIX[direction]); // có thể null → chỉ lỗi khi hóa đơn có thuế
  return { controlAccountId: control.id, taxAccountId: tax?.id ?? null };
}

// ---------------------------------------------------------------------------
// POST / — tạo hóa đơn nháp (draft). Tính thuế server-side, snapshot MST đối tác.
// ---------------------------------------------------------------------------
const lineSchema = z.object({
  account_id: z.string().min(1),
  description: z.string().trim().max(500).nullable().optional(),
  quantity: z.number().nonnegative().nullable().optional(),
  unit_price: money.nullable().optional(),
  amount: money,
  tax_rate: TAX_RATE.optional().default(10),
  item_id: z.string().trim().max(64).nullable().optional(),       // doc 50: hàng hóa → giá vốn tự động
  warehouse_id: z.string().trim().max(64).nullable().optional(),  // kho xuất
});

const createSchema = z.object({
  direction: DIRECTION,
  posting_date: z.string().regex(DATE_RE),
  party_id: z.string().min(1),
  invoice_symbol: z.string().trim().max(32).nullable().optional(),
  invoice_number: z.string().trim().max(32).nullable().optional(),
  invoice_date: z.string().regex(DATE_RE).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(lineSchema).min(1),
});

invoiceRoutes.post("/", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, createSchema);
  const direction = body.direction as InvoiceDirection;

  const party = await loadParty(db, companyId, direction, body.party_id);
  const { lines, netAmount, taxAmount, totalAmount } = computeInvoiceTotals(
    body.lines.map((l) => ({ account_id: l.account_id, amount: l.amount, tax_rate: l.tax_rate ?? null, description: l.description ?? null })),
  );
  const { controlAccountId, taxAccountId } = await resolveControlAccounts(db, companyId, direction);
  if (taxAmount > 0 && !taxAccountId) {
    throw new ApiError("TAX_ACCOUNT_NOT_FOUND", 422, `Hóa đơn có thuế nhưng chưa có tài khoản ${TAX_PREFIX[direction][0]}.`);
  }
  // Validate mọi TK hạch toán (dòng + điều khiển + thuế): tồn tại/đúng company/không group/active.
  const accIds = [controlAccountId, ...(taxAmount > 0 && taxAccountId ? [taxAccountId] : []), ...lines.map((l) => l.account_id)];
  await assertAccountsPostable(db, companyId, accIds);

  const id = genId("inv");
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO invoices
           (id, company_id, direction, invoice_no, posting_date, party_type, party_id, party_tax_code, party_name,
            invoice_symbol, invoice_number, invoice_date, control_account_id, tax_account_id,
            net_amount, tax_amount, total_amount, status, description, created_by, created_at, updated_at)
         VALUES (?,?,?, NULL, ?,?,?,?,?, ?,?,?, ?,?, ?,?,?, 'draft', ?, ?, ?, ?)`,
      )
      .bind(
        id, companyId, direction, body.posting_date, PARTY_TYPE[direction], party.id, party.tax_code, party.name,
        body.invoice_symbol ?? null, body.invoice_number ?? null, body.invoice_date ?? null,
        controlAccountId, taxAccountId, netAmount, taxAmount, totalAmount, body.description ?? null, user.id, now, now,
      ),
  ];
  lines.forEach((l, i) => {
    const src = body.lines[i];
    stmts.push(
      db
        .prepare(
          `INSERT INTO invoice_lines (id, invoice_id, line_no, description, quantity, unit_price, account_id, amount, tax_rate, tax_amount, item_id, warehouse_id)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(genId("ivl"), id, i + 1, l.description ?? null, src.quantity ?? null, src.unit_price ?? null, l.account_id, l.amount, l.tax_rate ?? null, l.tax_amount, src.item_id ?? null, src.warehouse_id ?? null),
    );
  });
  await db.batch(stmts);

  const created = await one<InvoiceRow>(db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "invoice.create", actor_user_id: user.id, target_type: "Invoice", target_id: id,
    company_id: companyId, after: created, ip: ipOf(c),
  });
  return ok(c, { item: created }, 201);
});

// ---------------------------------------------------------------------------
// PATCH /:id — sửa hóa đơn nháp (chỉ status='draft'). Ghi đè lines nếu gửi.
// ---------------------------------------------------------------------------
const patchSchema = z
  .object({
    posting_date: z.string().regex(DATE_RE).optional(),
    party_id: z.string().min(1).optional(),
    invoice_symbol: z.string().trim().max(32).nullable().optional(),
    invoice_number: z.string().trim().max(32).nullable().optional(),
    invoice_date: z.string().regex(DATE_RE).nullable().optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    lines: z.array(lineSchema).min(1).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Không có trường nào để cập nhật." });

invoiceRoutes.patch("/:id", requirePermission(RESOURCE, "update"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const before = await one<InvoiceRow>(
    db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId,
  );
  if (!before) throw new ApiError("INVOICE_NOT_FOUND", 404);
  if (before.status !== "draft") throw new ApiError("INVOICE_NOT_DRAFT", 409);
  const direction = before.direction as InvoiceDirection;
  const body = await parseBody(c, patchSchema);

  const sets: string[] = [];
  const params: unknown[] = [];
  if (body.posting_date !== undefined) {
    sets.push("posting_date = ?");
    params.push(body.posting_date);
  }
  if (body.party_id !== undefined) {
    const party = await loadParty(db, companyId, direction, body.party_id);
    sets.push("party_id = ?", "party_tax_code = ?", "party_name = ?");
    params.push(party.id, party.tax_code, party.name);
  }
  if (body.invoice_symbol !== undefined) {
    sets.push("invoice_symbol = ?");
    params.push(body.invoice_symbol);
  }
  if (body.invoice_number !== undefined) {
    sets.push("invoice_number = ?");
    params.push(body.invoice_number);
  }
  if (body.invoice_date !== undefined) {
    sets.push("invoice_date = ?");
    params.push(body.invoice_date);
  }
  if (body.description !== undefined) {
    sets.push("description = ?");
    params.push(body.description);
  }

  let newLines: ReturnType<typeof computeInvoiceTotals> | null = null;
  if (body.lines) {
    newLines = computeInvoiceTotals(
      body.lines.map((l) => ({ account_id: l.account_id, amount: l.amount, tax_rate: l.tax_rate ?? null, description: l.description ?? null })),
    );
    if (newLines.taxAmount > 0 && !before.tax_account_id) {
      throw new ApiError("TAX_ACCOUNT_NOT_FOUND", 422, `Hóa đơn có thuế nhưng chưa có tài khoản ${TAX_PREFIX[direction][0]}.`);
    }
    await assertAccountsPostable(db, companyId, newLines.lines.map((l) => l.account_id));
    sets.push("net_amount = ?", "tax_amount = ?", "total_amount = ?");
    params.push(newLines.netAmount, newLines.taxAmount, newLines.totalAmount);
  }

  const now = nowIso();
  sets.push("updated_at = ?");
  params.push(now);

  const stmts: D1PreparedStatement[] = [
    db.prepare(`UPDATE invoices SET ${sets.join(", ")} WHERE id = ? AND company_id = ? AND status = 'draft'`).bind(...params, id, companyId),
  ];
  if (body.lines && newLines) {
    stmts.push(db.prepare("DELETE FROM invoice_lines WHERE invoice_id = ?").bind(id));
    newLines.lines.forEach((l, i) => {
      const src = body.lines![i];
      stmts.push(
        db
          .prepare(
            `INSERT INTO invoice_lines (id, invoice_id, line_no, description, quantity, unit_price, account_id, amount, tax_rate, tax_amount, item_id, warehouse_id)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .bind(genId("ivl"), id, i + 1, l.description ?? null, src.quantity ?? null, src.unit_price ?? null, l.account_id, l.amount, l.tax_rate ?? null, l.tax_amount, src.item_id ?? null, src.warehouse_id ?? null),
      );
    });
  }
  await db.batch(stmts);

  const after = await one<InvoiceRow>(db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "invoice.update", actor_user_id: user.id, target_type: "Invoice", target_id: id,
    company_id: companyId, before, after, ip: ipOf(c),
  });
  return ok(c, { item: after });
});

// ---------------------------------------------------------------------------
// DELETE /:id — xóa hóa đơn nháp (soft-delete). Chỉ khi chưa ghi sổ.
// ---------------------------------------------------------------------------
invoiceRoutes.delete("/:id", requirePermission(RESOURCE, "delete"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const inv = await one<InvoiceRow>(
    db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId,
  );
  if (!inv) throw new ApiError("INVOICE_NOT_FOUND", 404);
  if (inv.status !== "draft") throw new ApiError("INVOICE_NOT_DRAFT", 409, "Chỉ xóa được hóa đơn nháp.");
  const now = nowIso();
  await db.prepare("UPDATE invoices SET deleted_at = ?, updated_at = ? WHERE id = ? AND company_id = ? AND status = 'draft'")
    .bind(now, now, id, companyId).run();
  await writeAudit(c.env.PLATFORM_DB, {
    action: "invoice.delete", actor_user_id: user.id, target_type: "Invoice", target_id: id,
    company_id: companyId, before: inv, ip: ipOf(c),
  });
  return ok(c, { id, deleted: true });
});

// ---------------------------------------------------------------------------
// POST /:id/post — ghi sổ hóa đơn: sinh accounting_voucher (SI/PI) + lines rồi
// postVoucher() (engine bút toán kép). invoice_no = voucher_no. Draft mồ côi bị
// xóa nếu postVoucher lỗi (kỳ đóng/khóa sổ...).
// ---------------------------------------------------------------------------
invoiceRoutes.post("/:id/post", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");

  const inv = await one<InvoiceRow>(
    db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId,
  );
  if (!inv) throw new ApiError("INVOICE_NOT_FOUND", 404);
  if (inv.status !== "draft") throw new ApiError("INVOICE_ALREADY_POSTED", 409);
  const direction = inv.direction as InvoiceDirection;

  const rawLines = await all<{ account_id: string; amount: number; tax_rate: number | null; description: string | null }>(
    db, "SELECT account_id, amount, tax_rate, description FROM invoice_lines WHERE invoice_id = ? ORDER BY line_no ASC", id,
  );
  const { lines, netAmount, taxAmount, totalAmount } = computeInvoiceTotals(rawLines);

  // doc 50/51: hàng hóa trên dòng hóa đơn → tự động kho. Bán = GIÁ VỐN (632/156, pre-check
  // tồn TRƯỚC khi ghi doanh thu). Mua = NHẬP KHO (chỉ tăng tồn — hóa đơn đã Nợ15x/Có331).
  const stockPlan: Array<{ item: NonNullable<Awaited<ReturnType<typeof loadCogsItem>>>; warehouseId: string; qty: number; value: number }> = [];
  {
    const itemLines = await all<{ item_id: string | null; warehouse_id: string | null; quantity: number | null; amount: number }>(
      db, "SELECT item_id, warehouse_id, quantity, amount FROM invoice_lines WHERE invoice_id = ? AND item_id IS NOT NULL ORDER BY line_no ASC", id,
    );
    for (const il of itemLines) {
      const qty = Number(il.quantity ?? 0);
      if (!il.item_id || qty <= 0) continue;
      const item = await loadCogsItem(db, companyId, il.item_id);
      if (!item || item.track_inventory === 0) continue; // dịch vụ / không theo dõi tồn → bỏ qua
      const warehouseId = await resolveWarehouse(db, companyId, il.warehouse_id);
      stockPlan.push({ item, warehouseId, qty, value: Number(il.amount) });
    }
    // Bán: pre-check tồn CỘNG DỒN theo (item, kho). Nhiều dòng cùng item trên 1 hóa đơn
    // phải được cộng lại — nếu chỉ kiểm từng dòng riêng (mỗi dòng ≤ tồn gốc) thì tổng có thể
    // vượt tồn, khiến ghi doanh thu xong mới INSUFFICIENT_STOCK ở dòng sau → giá vốn thiếu,
    // lãi gộp bị thổi phồng. Kiểm tổng TRƯỚC khi ghi sổ để fail sạch (chưa ghi gì).
    if (direction === "sales") {
      const need = new Map<string, number>();
      for (const p of stockPlan) {
        const k = `${p.item.id} ${p.warehouseId}`;
        need.set(k, (need.get(k) ?? 0) + p.qty);
      }
      for (const [k, totalQty] of need) {
        const [itemId, warehouseId] = k.split(" ");
        await assertCogsStock(db, companyId, itemId, warehouseId, totalQty);
      }
    }
  }

  const voucherLines = buildInvoiceVoucherLines({
    direction,
    controlAccountId: inv.control_account_id,
    taxAccountId: inv.tax_account_id,
    party: { type: inv.party_type, id: inv.party_id },
    lines,
    taxAmount,
    totalAmount,
  });

  // 1) Tạo chứng từ nháp (SI/PI) + lines.
  const voucherId = genId("vch");
  const now = nowIso();
  const vstmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO accounting_vouchers
           (id, company_id, voucher_type, voucher_no, posting_date, status, party_type, party_id,
            total_debit, total_credit, remarks, created_by, created_at, updated_at)
         VALUES (?,?,?, NULL, ?, 'draft', ?,?,?,?,?,?,?,?)`,
      )
      .bind(
        voucherId, companyId, VOUCHER_TYPE[direction], inv.posting_date, inv.party_type, inv.party_id,
        totalAmount, totalAmount, inv.description ?? `Hóa đơn ${direction === "sales" ? "bán" : "mua"} ${inv.invoice_number ?? ""}`.trim(),
        user.id, now, now,
      ),
  ];
  voucherLines.forEach((l, i) => {
    vstmts.push(
      db
        .prepare(
          `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
           VALUES (?,?,?,?,?,?,?,?,?)`,
        )
        .bind(genId("vln"), voucherId, l.account_id, l.debit, l.credit, l.party_type, l.party_id, l.description, i + 1),
    );
  });
  await db.batch(vstmts);

  // 2) Ghi sổ qua engine. Lỗi (kỳ đóng/khóa sổ/không cân) → xóa chứng từ mồ côi, rethrow.
  let voucher;
  try {
    const res = await postVoucher(db, companyId, voucherId, user.id);
    voucher = res.voucher;
  } catch (e) {
    await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run();
    throw e;
  }

  // 3) Gắn hóa đơn với chứng từ đã ghi sổ.
  await db
    .prepare(
      `UPDATE invoices SET status = 'posted', voucher_id = ?, invoice_no = ?, net_amount = ?, tax_amount = ?,
              total_amount = ?, posted_by = ?, posted_at = ?, updated_at = ?
        WHERE id = ? AND company_id = ? AND status = 'draft'`,
    )
    .bind(voucher.id, voucher.voucher_no, netAmount, taxAmount, totalAmount, user.id, now, now, id, companyId)
    .run();

  // doc 50/51: tự động kho từng dòng hàng + liên kết invoice_cogs (để đảo khi hủy).
  // Bán → giá vốn Nợ632/Có156 (voucher riêng, đã pre-check tồn). Mua → nhập kho (voucher_id
  // = chứng từ mua, không voucher phụ). Mỗi dòng 1 liên kết.
  const stockResults: Array<{ item_id: string; value: number; voucher_id: string | null }> = [];
  let stockTotal = 0;
  for (const plan of stockPlan) {
    const res = direction === "sales"
      ? await issueStockCogs(db, companyId, user.id, plan.item, plan.warehouseId, plan.qty, inv.posting_date, inv.party_id)
      : await receiveStockPurchase(db, companyId, user.id, plan.item, plan.warehouseId, plan.qty, plan.value, inv.posting_date, voucher.id, inv.party_id);
    await db.prepare(
      `INSERT INTO invoice_cogs (id, company_id, invoice_id, item_id, warehouse_id, qty, value, voucher_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(genId("icg"), companyId, id, plan.item.id, plan.warehouseId, plan.qty, res.value, res.voucher_id, nowIso()).run();
    stockResults.push({ item_id: plan.item.id, value: res.value, voucher_id: res.voucher_id });
    stockTotal += res.value;
  }

  const after = await one<InvoiceRow>(db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "invoice.posted", actor_user_id: user.id, target_type: "Invoice", target_id: id,
    company_id: companyId, before: inv, after: { ...after, stock_total: stockTotal }, ip: ipOf(c),
  });
  return ok(c, { item: after, voucher, stock: stockResults, stock_total: stockTotal, cogs: direction === "sales" ? stockResults : [], cogs_total: direction === "sales" ? stockTotal : 0 });
});

// ---------------------------------------------------------------------------
// POST /:id/cancel — hủy hóa đơn đã ghi sổ = hủy chứng từ (bút toán đảo).
// ---------------------------------------------------------------------------
const cancelSchema = z.object({ cancel_reason: z.string().trim().min(1, "Vui lòng nhập lý do hủy.") });

invoiceRoutes.post("/:id/cancel", requirePermission(RESOURCE, "delete"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, cancelSchema);

  const inv = await one<InvoiceRow>(
    db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId,
  );
  if (!inv) throw new ApiError("INVOICE_NOT_FOUND", 404);
  if (inv.status !== "posted" || !inv.voucher_id) throw new ApiError("INVOICE_NOT_POSTED", 409);

  // Hủy chứng từ gốc (sinh GL đảo) — giữ nguyên guard hạn mức/khóa sổ của engine.
  await cancelVoucher(db, companyId, inv.voucher_id, body.cancel_reason, user.id, user.roles);

  // doc 50/51: đảo tự động kho cho từng liên kết chưa đảo. Bán → hủy chứng từ giá vốn +
  // nhập lại tồn. Mua → giảm tồn (chứng từ mua đã được cancelVoucher ở trên).
  const stockLinks = await all<{ id: string; item_id: string; warehouse_id: string; qty: number; value: number; voucher_id: string | null }>(
    db, "SELECT id, item_id, warehouse_id, qty, value, voucher_id FROM invoice_cogs WHERE company_id = ? AND invoice_id = ? AND reversed = 0", companyId, id,
  );
  for (const link of stockLinks) {
    if (inv.direction === "sales") await reverseStockCogs(db, companyId, user.id, user.roles, link, `Hủy hóa đơn: ${body.cancel_reason.trim()}`);
    else await reverseStockReceipt(db, companyId, user.id, link);
  }

  const now = nowIso();
  await db
    .prepare(
      `UPDATE invoices SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = ?, updated_at = ?
        WHERE id = ? AND company_id = ? AND status = 'posted'`,
    )
    .bind(body.cancel_reason.trim(), user.id, now, now, id, companyId)
    .run();

  const after = await one<InvoiceRow>(db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "invoice.cancelled", actor_user_id: user.id, target_type: "Invoice", target_id: id,
    company_id: companyId, before: inv, after, ip: ipOf(c),
  });
  return ok(c, { item: after });
});

// ---------------------------------------------------------------------------
// POST /:id/pay — thu/chi tiền theo hóa đơn (đối trừ công nợ 131/331).
//   Bán (RV): Nợ tiền / Có 131 (party). Mua (PV): Nợ 331 (party) / Có tiền.
//   Cộng dồn paid_amount; chặn thu/chi vượt số còn lại.
// ---------------------------------------------------------------------------
const paySchema = z.object({
  payment_date: z.string().regex(DATE_RE),
  amount: z.number().int().min(1),
  cash_account_id: z.string().min(1),
  description: z.string().trim().max(500).nullable().optional(),
});

invoiceRoutes.post("/:id/pay", requirePermission(RESOURCE, "post"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await parseBody(c, paySchema);

  const inv = await one<InvoiceRow>(
    db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ? AND company_id = ? AND deleted_at IS NULL`, id, companyId,
  );
  if (!inv) throw new ApiError("INVOICE_NOT_FOUND", 404);
  if (inv.status !== "posted") throw new ApiError("INVOICE_NOT_POSTED", 409, "Chỉ thu/chi được hóa đơn đã ghi sổ.");
  const remaining = inv.total_amount - inv.paid_amount;
  if (body.amount > remaining) throw new ApiError("PAYMENT_EXCEEDS_REMAINING", 422, `Vượt số còn phải thanh toán (${remaining}).`);
  await assertAccountsPostable(db, companyId, [body.cash_account_id, inv.control_account_id]);

  const isSales = inv.direction === "sales";
  const vType = isSales ? "RV" : "PV";
  // Dòng chạm 131/331 gắn party; dòng tiền không party.
  const cashLine = { account_id: body.cash_account_id, debit: isSales ? body.amount : 0, credit: isSales ? 0 : body.amount, party_type: null as string | null, party_id: null as string | null };
  const ctrlLine = { account_id: inv.control_account_id, debit: isSales ? 0 : body.amount, credit: isSales ? body.amount : 0, party_type: inv.party_type, party_id: inv.party_id };
  const lines = isSales ? [cashLine, ctrlLine] : [ctrlLine, cashLine];

  const voucherId = genId("vch");
  const now = nowIso();
  const remark = `${isSales ? "Thu tiền" : "Chi trả"} HĐ ${inv.invoice_no ?? ""}`.trim();
  const stmts: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO accounting_vouchers (id, company_id, voucher_type, voucher_no, posting_date, status, party_type, party_id, total_debit, total_credit, remarks, created_by, created_at, updated_at)
       VALUES (?,?,?, NULL, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(voucherId, companyId, vType, body.payment_date, inv.party_type, inv.party_id, body.amount, body.amount, remark, user.id, now, now),
  ];
  lines.forEach((l, i) => stmts.push(
    db.prepare(
      `INSERT INTO accounting_voucher_lines (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(genId("vln"), voucherId, l.account_id, l.debit, l.credit, l.party_type, l.party_id, remark, i + 1),
  ));
  await db.batch(stmts);

  let voucher;
  try { voucher = (await postVoucher(db, companyId, voucherId, user.id)).voucher; }
  catch (e) { await db.prepare("DELETE FROM accounting_vouchers WHERE id = ? AND company_id = ? AND status = 'draft'").bind(voucherId, companyId).run(); throw e; }

  const newPaid = inv.paid_amount + body.amount;
  await db.batch([
    db.prepare(
      `INSERT INTO invoice_payments (id, company_id, invoice_id, payment_date, amount, cash_account_id, voucher_id, description, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).bind(genId("ipm"), companyId, id, body.payment_date, body.amount, body.cash_account_id, voucher.id, body.description ?? null, user.id, now),
    db.prepare("UPDATE invoices SET paid_amount = ?, updated_at = ? WHERE id = ? AND company_id = ?").bind(newPaid, now, id, companyId),
  ]);

  const after = await one<InvoiceRow>(db, `SELECT ${INVOICE_COLS} FROM invoices WHERE id = ?`, id);
  await writeAudit(c.env.PLATFORM_DB, {
    action: "invoice.pay", actor_user_id: user.id, target_type: "Invoice", target_id: id,
    company_id: companyId, after: { amount: body.amount, paid: newPaid }, ip: ipOf(c),
  });
  return ok(c, { item: after, voucher, remaining: inv.total_amount - newPaid });
});
