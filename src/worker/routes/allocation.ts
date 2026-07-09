import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { writeAudit } from "../lib/audit";
import { parseBody } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { pickTarget, turnoverByPrefixes, type TargetAccount } from "../lib/ledger";
import { postVoucher, VOUCHER_COLS, type VoucherRow } from "../lib/posting";
import { resolveTransferConfig } from "./config-accounts";

const RESOURCE_VIEW = "GeneralLedger";
const RESOURCE_VOUCHER = "Voucher";

function ipOf(c: { req: { header: (k: string) => string | undefined } }): string | null {
  return c.req.header("cf-connecting-ip") ?? null;
}

type PeriodRow = { id: string; start_date: string; end_date: string };

/** Dòng kết chuyển (1 chuyển khoản Nợ→Có, số tiền dương). */
type TransferLine = {
  description: string;
  debit_account_id: string;
  debit_account_number: string | null;
  credit_account_id: string;
  credit_account_number: string | null;
  amount: number;
};

async function resolvePeriodById(db: D1Database, companyId: string, periodId: string): Promise<PeriodRow> {
  const p = await one<PeriodRow>(
    db,
    "SELECT id, start_date, end_date FROM accounting_periods WHERE id = ? AND company_id = ?",
    periodId, companyId,
  );
  if (!p) throw new ApiError("PERIOD_NOT_FOUND", 404);
  return p;
}

/** Đã kết chuyển kỳ? = có chứng từ PA posted với posting_date trong [from,to]. */
async function existsPostedPA(db: D1Database, companyId: string, from: string, to: string): Promise<boolean> {
  const row = await one<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM accounting_vouchers
      WHERE company_id = ? AND voucher_type = 'PA' AND status = 'posted'
        AND posting_date >= ? AND posting_date <= ?`,
    companyId, from, to,
  );
  return !!row && row.n > 0;
}

/**
 * Tính danh sách dòng kết chuyển 5/7→911, 6/8→911, 911→4212 từ số dư GL trong kỳ.
 * Loại mọi chứng từ chạm 911 (tránh cộng trùng lần kết chuyển trước).
 */
async function computeAllocation(
  db: D1Database,
  companyId: string,
  from: string,
  to: string,
): Promise<{
  lines: TransferLine[];
  acc911: TargetAccount;
  acc4212: TargetAccount;
  summary: { total_income: number; total_expense: number; profit: number };
}> {
  // Cấu hình kết chuyển (danh mục transfer_rules, doc 48 §4C.1) nếu có & hợp lệ;
  // KHÔNG cấu hình → fallback về mặc định hardcode (giữ nguyên hành vi cũ).
  const cfg = await resolveTransferConfig(db, companyId);
  const acc911 = cfg?.acc911 ?? (await pickTarget(db, companyId, ["911"]));
  const acc4212 = cfg?.acc4212 ?? (await pickTarget(db, companyId, ["4212", "421"]));
  if (!acc911 || !acc4212) throw new ApiError("TARGET_ACCOUNT_NOT_FOUND", 422);
  const incomePrefixes = cfg?.incomePrefixes ?? ["5", "7"];
  const expensePrefixes = cfg?.expensePrefixes ?? ["6", "8"];

  const incomeRows = await turnoverByPrefixes(db, companyId, incomePrefixes, from, to, "credit_minus_debit");
  const expenseRows = await turnoverByPrefixes(db, companyId, expensePrefixes, from, to, "debit_minus_credit");

  const lines: TransferLine[] = [];
  const push = (
    debit: TargetAccount | { id: string; account_number: string | null },
    credit: TargetAccount | { id: string; account_number: string | null },
    amount: number,
    description: string,
  ) => {
    if (amount === 0) return;
    // amount>0: debit→credit như truyền; amount<0: đảo chiều để số tiền luôn dương.
    const d = amount > 0 ? debit : credit;
    const cr = amount > 0 ? credit : debit;
    lines.push({
      description,
      debit_account_id: d.id,
      debit_account_number: d.account_number,
      credit_account_id: cr.id,
      credit_account_number: cr.account_number,
      amount: Math.abs(amount),
    });
  };

  let totalIncome = 0;
  let totalExpense = 0;
  for (const r of incomeRows) {
    if (r.net === 0) continue;
    // Doanh thu dư Có → Nợ TK doanh thu / Có 911.
    push({ id: r.account_id, account_number: r.account_number }, acc911, r.net, `Kết chuyển doanh thu ${r.account_number ?? ""}`.trim());
    totalIncome += r.net;
  }
  for (const r of expenseRows) {
    if (r.net === 0) continue;
    // Chi phí dư Nợ → Nợ 911 / Có TK chi phí.
    push(acc911, { id: r.account_id, account_number: r.account_number }, r.net, `Kết chuyển chi phí ${r.account_number ?? ""}`.trim());
    totalExpense += r.net;
  }

  const profit = totalIncome - totalExpense;
  // profit>0 (lãi): Nợ 911 / Có 4212 ; profit<0 (lỗ): Nợ 4212 / Có 911.
  push(acc911, acc4212, profit, profit >= 0 ? "Kết chuyển lãi" : "Kết chuyển lỗ");

  return { lines, acc911, acc4212, summary: { total_income: totalIncome, total_expense: totalExpense, profit } };
}

export const allocationRoutes = new Hono<AppEnv>();

allocationRoutes.use("*", authMiddleware);
allocationRoutes.use("*", resolveCompany);

// ---------------------------------------------------------------------------
// POST /preview — {period_id} → danh sách dòng kết chuyển (số tiền FE sửa được).
// ---------------------------------------------------------------------------
const previewSchema = z.object({
  period_id: z.string().min(1),
});

allocationRoutes.post("/preview", requirePermission(RESOURCE_VIEW, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const body = await parseBody(c, previewSchema);

  const period = await resolvePeriodById(db, companyId, body.period_id);
  const already = await existsPostedPA(db, companyId, period.start_date, period.end_date);
  const { lines, summary } = await computeAllocation(db, companyId, period.start_date, period.end_date);

  return ok(c, {
    period_id: period.id,
    from: period.start_date,
    to: period.end_date,
    already_allocated: already,
    lines,
    summary,
  });
});

// ---------------------------------------------------------------------------
// POST /commit — {period_id, lines?} → sinh 1 voucher PA + post ra GL.
// lines? (đã sửa ở FE): [{debit_account_id, credit_account_id, amount, description?}].
// Nếu bỏ lines → server tự tính lại từ preview. Chặn nếu kỳ đã kết chuyển.
// ---------------------------------------------------------------------------
const commitLineSchema = z.object({
  debit_account_id: z.string().min(1),
  credit_account_id: z.string().min(1),
  amount: z.number().int().min(1),
  description: z.string().trim().max(500).nullable().optional(),
});

const commitSchema = z.object({
  period_id: z.string().min(1),
  lines: z.array(commitLineSchema).min(1).optional(),
});

allocationRoutes.post("/commit", requirePermission(RESOURCE_VOUCHER, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const user = c.get("user");
  const body = await parseBody(c, commitSchema);

  const period = await resolvePeriodById(db, companyId, body.period_id);
  if (await existsPostedPA(db, companyId, period.start_date, period.end_date)) {
    throw new ApiError("PERIOD_ALREADY_ALLOCATED", 409);
  }

  // Nguồn dòng: FE gửi (đã chỉnh) hoặc tính lại từ preview.
  let transfers: Array<{ debit_account_id: string; credit_account_id: string; amount: number; description?: string | null }>;
  if (body.lines && body.lines.length > 0) {
    transfers = body.lines;
  } else {
    const computed = await computeAllocation(db, companyId, period.start_date, period.end_date);
    transfers = computed.lines.map((l) => ({
      debit_account_id: l.debit_account_id,
      credit_account_id: l.credit_account_id,
      amount: l.amount,
      description: l.description,
    }));
  }
  if (transfers.length === 0) {
    throw new ApiError("VOUCHER_NOT_BALANCED", 422, "Không có dòng kết chuyển (kỳ không phát sinh lãi lỗ).");
  }

  // Mỗi dòng chuyển khoản = 2 dòng hạch toán (Nợ + Có), tự cân Nợ=Có.
  const id = genId("vch");
  const now = nowIso();
  const postingDate = period.end_date;
  let total = 0;
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO accounting_vouchers
           (id, company_id, voucher_type, voucher_no, posting_date, status, total_debit, total_credit, remarks, created_by, created_at, updated_at)
         VALUES (?,?, 'PA', NULL, ?, 'draft', 0, 0, ?, ?, ?, ?)`,
      )
      .bind(id, companyId, postingDate, `Kết chuyển kỳ ${period.start_date}..${period.end_date}`, user.id, now, now),
  ];
  let lineNo = 0;
  for (const t of transfers) {
    total += t.amount;
    stmts.push(
      db
        .prepare(
          `INSERT INTO accounting_voucher_lines
             (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
           VALUES (?,?,?,?,0, NULL, NULL, ?, ?)`,
        )
        .bind(genId("vln"), id, t.debit_account_id, t.amount, t.description ?? null, ++lineNo),
    );
    stmts.push(
      db
        .prepare(
          `INSERT INTO accounting_voucher_lines
             (id, voucher_id, account_id, debit, credit, party_type, party_id, description, line_no)
           VALUES (?,?,?,0,?, NULL, NULL, ?, ?)`,
        )
        .bind(genId("vln"), id, t.credit_account_id, t.amount, t.description ?? null, ++lineNo),
    );
  }
  // Cập nhật tổng ở header draft (post engine sẽ tính lại + cân).
  stmts.push(
    db.prepare("UPDATE accounting_vouchers SET total_debit = ?, total_credit = ? WHERE id = ?").bind(total, total, id),
  );
  await db.batch(stmts);

  // Ghi sổ (validate cân Nợ=Có + kỳ/khóa sổ + sinh GL) — 1 D1 batch trong engine.
  const { voucher, gl_entries } = await postVoucher(db, companyId, id, user.id);

  await writeAudit(c.env.PLATFORM_DB, {
    action: "period_allocation.commit",
    actor_user_id: user.id,
    target_type: "Voucher",
    target_id: id,
    company_id: companyId,
    after: { voucher_id: id, period_id: period.id, voucher_no: voucher.voucher_no, total },
    ip: ipOf(c),
  });

  const full = await one<VoucherRow>(db, `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ?`, id);
  return ok(c, { item: full, gl_entries, period_id: period.id }, 201);
});
