import { Hono } from "hono";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { one, all } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { hashPassword } from "../lib/password";

/**
 * POST /api/setup — khởi tạo DEV, IDEMPOTENT.
 * Nếu CHƯA có user nào: tạo owner + gán role (tenant_admin + chief_accountant),
 * tạo 1 company demo, seed ~10 TK COA TT99 lõi, gán user_companies='*'.
 * Gọi lại khi đã có user → trả trạng thái đã seed (không tạo trùng).
 */
export const setupRoutes = new Hono<AppEnv>();

const OWNER_EMAIL = "owner@ketoan.local";
const OWNER_PASSWORD = "KeToan@123";
const OWNER_NAME = "Chủ tài khoản";
const SEED_ROLE_CODES = ["tenant_admin", "chief_accountant"];

/** ~10 tài khoản TT99 lõi (đủ để smoke ledger sau này). is_group=0 (hạch toán trực tiếp). */
const COA_SEED: Array<{
  code: string;
  number: string;
  name: string;
  type: "asset" | "liability" | "equity" | "income" | "expense" | null;
  root: "Asset" | "Liability" | "Equity" | "Income" | "Expense" | null;
}> = [
  { code: "111", number: "111", name: "Tiền mặt", type: "asset", root: "Asset" },
  { code: "112", number: "112", name: "Tiền gửi ngân hàng", type: "asset", root: "Asset" },
  { code: "131", number: "131", name: "Phải thu của khách hàng", type: "asset", root: "Asset" },
  { code: "331", number: "331", name: "Phải trả cho người bán", type: "liability", root: "Liability" },
  { code: "411", number: "411", name: "Vốn đầu tư của chủ sở hữu", type: "equity", root: "Equity" },
  { code: "421", number: "421", name: "Lợi nhuận sau thuế chưa phân phối", type: "equity", root: "Equity" },
  { code: "511", number: "511", name: "Doanh thu bán hàng và cung cấp dịch vụ", type: "income", root: "Income" },
  { code: "632", number: "632", name: "Giá vốn hàng bán", type: "expense", root: "Expense" },
  { code: "642", number: "642", name: "Chi phí quản lý kinh doanh", type: "expense", root: "Expense" },
  { code: "911", number: "911", name: "Xác định kết quả kinh doanh", type: null, root: null },
];

setupRoutes.post("/", async (c) => {
  const pdb = c.env.PLATFORM_DB;
  const cdb = c.env.CUSTOMER_DB;

  // Idempotent: đã có user → không seed lại.
  const existing = await one<{ n: number }>(pdb, "SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL");
  if (existing && existing.n > 0) {
    const owner = await one<{ id: string; email: string }>(
      pdb,
      "SELECT id, email FROM users ORDER BY created_at ASC LIMIT 1",
    );
    return ok(c, {
      already: true,
      message: "Hệ thống đã được khởi tạo trước đó.",
      owner: owner ?? null,
    });
  }

  // --- PLATFORM_DB: user + roles + company scope ---
  const now = nowIso();
  const ownerId = genId("usr");
  const passwordHash = await hashPassword(OWNER_PASSWORD, c.env.PASSWORD_SALT ?? "");

  const roleRows = await all<{ id: string; code: string }>(
    pdb,
    `SELECT id, code FROM roles WHERE code IN (${SEED_ROLE_CODES.map(() => "?").join(",")})`,
    ...SEED_ROLE_CODES,
  );

  const platformStmts: D1PreparedStatement[] = [
    pdb
      .prepare(
        "INSERT INTO users (id, email, full_name, password_hash, status, created_at, updated_at) VALUES (?,?,?,?, 'active', ?, ?)",
      )
      .bind(ownerId, OWNER_EMAIL, OWNER_NAME, passwordHash, now, now),
    ...roleRows.map((r) =>
      pdb.prepare("INSERT INTO user_roles (user_id, role_id, created_at) VALUES (?,?,?)").bind(ownerId, r.id, now),
    ),
    pdb
      .prepare("INSERT INTO user_companies (id, user_id, company_id, created_at) VALUES (?,?,?,?)")
      .bind(genId("uc"), ownerId, "*", now),
  ];
  await pdb.batch(platformStmts);

  // --- CUSTOMER_DB: company demo + COA TT99 ---
  const companyId = genId("com");
  const customerStmts: D1PreparedStatement[] = [
    cdb
      .prepare(
        `INSERT INTO companies (id, code, name, tax_code, accounting_regime, base_currency, status, created_at, updated_at)
         VALUES (?,?,?,?, 'TT99', 'VND', 'active', ?, ?)`,
      )
      .bind(companyId, "ABC", "Công ty ABC", null, now, now),
    ...COA_SEED.map((a) =>
      cdb
        .prepare(
          `INSERT INTO accounts
             (id, company_id, account_code, account_number, account_name, account_type, root_type,
              parent_account_id, is_group, currency, status, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?, NULL, 0, 'VND', 'active', ?, ?)`,
        )
        .bind(genId("acc"), companyId, a.code, a.number, a.name, a.type, a.root, now, now),
    ),
  ];
  await cdb.batch(customerStmts);

  return ok(
    c,
    {
      already: false,
      owner: { id: ownerId, email: OWNER_EMAIL, password: OWNER_PASSWORD },
      roles: roleRows.map((r) => r.code),
      company: { id: companyId, code: "ABC", name: "Công ty ABC" },
      accounts_seeded: COA_SEED.length,
      note: "Đăng nhập bằng owner@ketoan.local / KeToan@123, dùng X-Company-Id = company.id.",
    },
    201,
  );
});
