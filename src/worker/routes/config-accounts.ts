import { z } from "zod";
import { createLookupRoutes } from "../lib/simpleLookup";
import { one, all, run } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { ok } from "../lib/respond";
import { requirePermission } from "../middleware/permission";

/* ============================================================================
 * Cấu hình định khoản (doc 48 §4C.1) — 2 danh mục cấu hình được, thay hardcode:
 *   · default_accounts  = Tài khoản ngầm định (loại chứng từ → TK Nợ/Có gợi ý)
 *   · transfer_rules    = Tài khoản kết chuyển (5/7→911, 6/8→911, 911→4212)
 * CRUD theo khuôn createLookupRoutes; thêm /seed-defaults (nạp bộ mặc định) + /resolve.
 * allocation.ts đọc transfer_rules nếu cấu hình hợp lệ, không thì fallback hardcode.
 * ========================================================================== */

const RESOURCE = "Voucher";

/** account_number bắt đầu bằng 1 trong prefixes, ưu tiên TK chi tiết (is_group=0). */
async function findAccountByPrefix(db: D1Database, companyId: string, prefixes: string[]): Promise<{ id: string } | null> {
  for (const p of prefixes) {
    const row = await one<{ id: string }>(
      db,
      `SELECT id FROM accounts WHERE company_id = ? AND deleted_at IS NULL AND account_number LIKE ?
        ORDER BY is_group ASC, account_number ASC LIMIT 1`,
      companyId, `${p}%`,
    );
    if (row) return row;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Tài khoản ngầm định.
// ---------------------------------------------------------------------------
export const defaultAccountRoutes = createLookupRoutes({
  table: "default_accounts",
  idPrefix: "dfa",
  extra: [
    { key: "voucher_type", create: z.string().trim().max(32).nullable().optional() },
    { key: "debit_account_id", create: z.string().trim().max(64).nullable().optional() },
    { key: "credit_account_id", create: z.string().trim().max(64).nullable().optional() },
  ],
  extraFilters: [{ key: "voucher_type", zod: z.string().trim().max(32) }],
});

// GET /resolve?voucher_type=RV → {debit_account_id, credit_account_id} (để FE pre-fill).
defaultAccountRoutes.get("/resolve", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const vt = c.req.query("voucher_type") ?? "";
  const row = await one<{ debit_account_id: string | null; credit_account_id: string | null }>(
    db,
    `SELECT debit_account_id, credit_account_id FROM default_accounts
      WHERE company_id = ? AND deleted_at IS NULL AND status = 'active' AND voucher_type = ? ORDER BY code ASC LIMIT 1`,
    companyId, vt,
  );
  return ok(c, { item: row ?? null });
});

// POST /seed-defaults — nạp bộ Tài khoản ngầm định phổ biến (chỉ khi đang trống).
const DEFAULT_ACCOUNT_SEED: Array<{ code: string; name: string; voucher_type: string; debit?: string[]; credit?: string[] }> = [
  { code: "TN-TM", name: "Thu tiền mặt", voucher_type: "RV", debit: ["1111", "111"] },
  { code: "CT-TM", name: "Chi tiền mặt", voucher_type: "PV", credit: ["1111", "111"] },
  { code: "TN-NH", name: "Thu tiền gửi ngân hàng", voucher_type: "BR", debit: ["1121", "112"] },
  { code: "CT-NH", name: "Chi tiền gửi ngân hàng", voucher_type: "BP", credit: ["1121", "112"] },
  { code: "BAN-NoiDia", name: "Bán hàng trong nước", voucher_type: "SA", debit: ["131"], credit: ["5111", "511"] },
  { code: "MUA-NoiDia", name: "Mua hàng trong nước", voucher_type: "PU", credit: ["331"] },
];

defaultAccountRoutes.post("/seed-defaults", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const existing = await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM default_accounts WHERE company_id = ? AND deleted_at IS NULL", companyId);
  if (existing && existing.n > 0) return ok(c, { seeded: 0, skipped: true });
  const now = nowIso();
  let seeded = 0;
  for (const s of DEFAULT_ACCOUNT_SEED) {
    const dr = s.debit ? await findAccountByPrefix(db, companyId, s.debit) : null;
    const cr = s.credit ? await findAccountByPrefix(db, companyId, s.credit) : null;
    await run(
      db,
      `INSERT INTO default_accounts (id, company_id, code, name, voucher_type, debit_account_id, credit_account_id, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?, 'active', ?, ?)`,
      genId("dfa"), companyId, s.code, s.name, s.voucher_type, dr?.id ?? null, cr?.id ?? null, now, now,
    );
    seeded++;
  }
  return ok(c, { seeded });
});

// ---------------------------------------------------------------------------
// Tài khoản kết chuyển.
// ---------------------------------------------------------------------------
export const transferRuleRoutes = createLookupRoutes({
  table: "transfer_rules",
  idPrefix: "tfr",
  extra: [
    { key: "seq", create: z.coerce.number().int().min(0).max(999).nullable().optional() },
    { key: "rule_type", create: z.enum(["income", "expense", "result"]).nullable().optional() },
    { key: "source_prefixes", create: z.string().trim().max(128).nullable().optional() },
    { key: "target_account_id", create: z.string().trim().max(64).nullable().optional() },
  ],
});

// POST /seed-defaults — nạp 3 quy tắc kết chuyển chuẩn (5/7→911, 6/8→911, 911→4212).
transferRuleRoutes.post("/seed-defaults", requirePermission(RESOURCE, "create"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const existing = await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM transfer_rules WHERE company_id = ? AND deleted_at IS NULL", companyId);
  if (existing && existing.n > 0) return ok(c, { seeded: 0, skipped: true });
  const acc911 = await findAccountByPrefix(db, companyId, ["911"]);
  const acc4212 = await findAccountByPrefix(db, companyId, ["4212", "421"]);
  const now = nowIso();
  const rows = [
    { code: "KC-DT", name: "Kết chuyển doanh thu, thu nhập (5,7 → 911)", seq: 1, rule_type: "income", source_prefixes: "5,7", target_account_id: acc911?.id ?? null },
    { code: "KC-CP", name: "Kết chuyển chi phí (6,8 → 911)", seq: 2, rule_type: "expense", source_prefixes: "6,8", target_account_id: acc911?.id ?? null },
    { code: "KC-LL", name: "Kết chuyển lãi lỗ (911 → 4212)", seq: 3, rule_type: "result", source_prefixes: "911", target_account_id: acc4212?.id ?? null },
  ];
  let seeded = 0;
  for (const r of rows) {
    await run(
      db,
      `INSERT INTO transfer_rules (id, company_id, code, name, seq, rule_type, source_prefixes, target_account_id, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?, 'active', ?, ?)`,
      genId("tfr"), companyId, r.code, r.name, r.seq, r.rule_type, r.source_prefixes, r.target_account_id, now, now,
    );
    seeded++;
  }
  return ok(c, { seeded });
});

// ---------------------------------------------------------------------------
// Resolver dùng bởi allocation.ts — đọc cấu hình kết chuyển của company.
// Trả null nếu chưa cấu hình đủ/hợp lệ → allocation FALLBACK hardcode.
// ---------------------------------------------------------------------------
export type TransferConfig = {
  incomePrefixes: string[];
  expensePrefixes: string[];
  acc911: { id: string; account_number: string | null; account_name: string };
  acc4212: { id: string; account_number: string | null; account_name: string };
};

const splitPrefixes = (s: string | null): string[] =>
  (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);

export async function resolveTransferConfig(db: D1Database, companyId: string): Promise<TransferConfig | null> {
  const rules = await all<{ rule_type: string | null; source_prefixes: string | null; target_account_id: string | null }>(
    db,
    "SELECT rule_type, source_prefixes, target_account_id FROM transfer_rules WHERE company_id = ? AND deleted_at IS NULL AND status = 'active' ORDER BY seq ASC",
    companyId,
  );
  if (!rules.length) return null;

  const incomeRule = rules.find((r) => r.rule_type === "income");
  const expenseRule = rules.find((r) => r.rule_type === "expense");
  const resultRule = rules.find((r) => r.rule_type === "result");
  if (!incomeRule || !expenseRule || !resultRule) return null;

  const pnlId = incomeRule.target_account_id ?? expenseRule.target_account_id;
  const resultId = resultRule.target_account_id;
  if (!pnlId || !resultId) return null;

  const acc911 = await one<{ id: string; account_number: string | null; account_name: string }>(db, "SELECT id, account_number, account_name FROM accounts WHERE id = ? AND company_id = ?", pnlId, companyId);
  const acc4212 = await one<{ id: string; account_number: string | null; account_name: string }>(db, "SELECT id, account_number, account_name FROM accounts WHERE id = ? AND company_id = ?", resultId, companyId);
  if (!acc911 || !acc4212) return null;

  const incomePrefixes = splitPrefixes(incomeRule.source_prefixes);
  const expensePrefixes = splitPrefixes(expenseRule.source_prefixes);
  if (!incomePrefixes.length || !expensePrefixes.length) return null;

  return { incomePrefixes, expensePrefixes, acc911, acc4212 };
}
