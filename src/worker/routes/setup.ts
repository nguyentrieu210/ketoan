import { Hono } from "hono";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { ApiError } from "../lib/errors";
import { one, all } from "../lib/db";
import { genId } from "../lib/id";
import { nowIso } from "../lib/time";
import { hashPassword } from "../lib/password";
import { COA_SEED, buildCoaSeedStmts } from "../lib/coa-seed";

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

// Niên độ + 12 kỳ tháng năm 2026 (2026 không nhuận → tháng 2 có 28 ngày).
const FY_CODE = "2026";
const FY_START = "2026-01-01";
const FY_END = "2026-12-31";
const MONTH_LAST_DAY = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Seed niên độ 2026 + 12 kỳ tháng cho 1 company — IDEMPOTENT.
 * Trả về statements để nhồi chung 1 batch (chỉ những gì còn thiếu).
 */
async function buildCalendarStmts(
  cdb: D1Database,
  companyId: string,
  now: string,
): Promise<{ stmts: D1PreparedStatement[]; fiscalYearId: string; periodsCreated: number }> {
  const stmts: D1PreparedStatement[] = [];

  // Niên độ (UNIQUE company_id, code) — tạo nếu chưa có.
  let fy = await one<{ id: string }>(
    cdb,
    "SELECT id FROM fiscal_years WHERE company_id = ? AND code = ?",
    companyId, FY_CODE,
  );
  let fiscalYearId: string;
  if (fy) {
    fiscalYearId = fy.id;
  } else {
    fiscalYearId = genId("fy");
    stmts.push(
      cdb
        .prepare(
          `INSERT INTO fiscal_years (id, company_id, code, start_date, end_date, status, created_at, updated_at)
           VALUES (?,?,?,?,?, 'open', ?, ?)`,
        )
        .bind(fiscalYearId, companyId, FY_CODE, FY_START, FY_END, now, now),
    );
  }

  // 12 kỳ tháng (UNIQUE company_id, fiscal_year_id, period_type, period_no) — thêm kỳ còn thiếu.
  const existing = await all<{ period_no: number }>(
    cdb,
    "SELECT period_no FROM accounting_periods WHERE company_id = ? AND fiscal_year_id = ? AND period_type = 'month'",
    companyId, fiscalYearId,
  );
  const have = new Set(existing.map((r) => r.period_no));
  let periodsCreated = 0;
  for (let m = 1; m <= 12; m++) {
    if (have.has(m)) continue;
    const start = `${FY_CODE}-${pad2(m)}-01`;
    const end = `${FY_CODE}-${pad2(m)}-${pad2(MONTH_LAST_DAY[m - 1])}`;
    stmts.push(
      cdb
        .prepare(
          `INSERT INTO accounting_periods
             (id, company_id, fiscal_year_id, period_type, period_no, start_date, end_date, status, created_at, updated_at)
           VALUES (?,?,?, 'month', ?,?,?, 'open', ?, ?)`,
        )
        .bind(genId("prd"), companyId, fiscalYearId, m, start, end, now, now),
    );
    periodsCreated++;
  }

  return { stmts, fiscalYearId, periodsCreated };
}

setupRoutes.post("/", async (c) => {
  // Guard bootstrap: BẮT BUỘC SETUP_TOKEN. Không cấu hình (kể cả prod quên set) → chặn luôn,
  // KHÔNG để /setup mở ẩn danh (endpoint này ghi dữ liệu: tạo/bổ sung niên độ-kỳ mọi công ty).
  const required = c.env.SETUP_TOKEN;
  if (!required) {
    throw new ApiError("FORBIDDEN", 403, "Chưa cấu hình SETUP_TOKEN — /setup bị khóa (đặt secret trước khi khởi tạo).");
  }
  if (c.req.header("x-setup-token") !== required) {
    throw new ApiError("FORBIDDEN", 403, "Thiếu hoặc sai X-Setup-Token.");
  }
  const pdb = c.env.PLATFORM_DB;
  const cdb = c.env.CUSTOMER_DB;

  // Idempotent: đã có user → không seed user/company lại, nhưng vẫn TOP-UP niên độ/kỳ.
  const existing = await one<{ n: number }>(pdb, "SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL");
  if (existing && existing.n > 0) {
    // Bảo đảm mọi company hiện có đều có niên độ 2026 + 12 kỳ (idempotent).
    const now = nowIso();
    const companies = await all<{ id: string }>(cdb, "SELECT id FROM companies WHERE deleted_at IS NULL");
    let fiscalYearId: string | null = null;
    let periodsCreated = 0;
    for (const co of companies) {
      const cal = await buildCalendarStmts(cdb, co.id, now);
      if (cal.stmts.length > 0) await cdb.batch(cal.stmts);
      if (!fiscalYearId) fiscalYearId = cal.fiscalYearId;
      periodsCreated += cal.periodsCreated;
    }
    return ok(c, {
      already: true,
      message: "Hệ thống đã được khởi tạo trước đó (đã kiểm tra/bổ sung niên độ + kỳ).",
      fiscal_year_id: fiscalYearId,
      periods_created: periodsCreated,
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
    ...buildCoaSeedStmts(cdb, companyId, now),
  ];

  // Niên độ 2026 + 12 kỳ tháng (company mới → chắc chắn chưa có, nhồi chung batch).
  const cal = await buildCalendarStmts(cdb, companyId, now);
  customerStmts.push(...cal.stmts);

  await cdb.batch(customerStmts);

  return ok(
    c,
    {
      already: false,
      owner: { id: ownerId, email: OWNER_EMAIL, password: OWNER_PASSWORD },
      roles: roleRows.map((r) => r.code),
      company: { id: companyId, code: "ABC", name: "Công ty ABC" },
      accounts_seeded: COA_SEED.length,
      fiscal_year: { id: cal.fiscalYearId, code: FY_CODE, start: FY_START, end: FY_END },
      periods_created: cal.periodsCreated,
      note: "Đăng nhập bằng owner@ketoan.local / KeToan@123, dùng X-Company-Id = company.id.",
    },
    201,
  );
});
