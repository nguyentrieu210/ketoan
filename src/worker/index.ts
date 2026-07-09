import { Hono } from "hono";
import type { AppEnv, Env } from "./types";
import { fromError } from "./lib/respond";
import { authRoutes } from "./routes/auth";
import { companyRoutes } from "./routes/companies";
import { accountRoutes } from "./routes/accounts";
import { setupRoutes } from "./routes/setup";
import { voucherRoutes } from "./routes/vouchers";
import { glRoutes, trialBalanceRoutes } from "./routes/gl";
import { partyRoutes } from "./routes/parties";
import { periodRoutes } from "./routes/periods";
import { fiscalYearRoutes } from "./routes/fiscal-years";
import { closingRoutes, runAutoClose } from "./routes/closing";
import { allocationRoutes } from "./routes/allocation";
import { voucherApprovalRoutes, approvalRuleRoutes } from "./routes/approval";
import { reportRoutes, financialStatementsRoutes } from "./routes/reports";
import { dashboardRoutes } from "./routes/dashboard";
import { sequenceRoutes } from "./routes/sequences";
import { openingRoutes } from "./routes/opening";
import { invoiceRoutes } from "./routes/invoices";
import { taxRoutes } from "./routes/tax";
import { debtRoutes } from "./routes/debt";
import { bookRoutes } from "./routes/books";
import { prepaidRoutes } from "./routes/prepaid";
import { assetRoutes } from "./routes/assets";
import { inventoryRoutes } from "./routes/inventory";
import { advanceRoutes } from "./routes/advances";
import { payrollRoutes } from "./routes/payroll";
import { costingRoutes } from "./routes/costing";
import { budgetRoutes } from "./routes/budget";
import { analysisRoutes } from "./routes/analysis";
import { costReportRoutes } from "./routes/costreport";
import {
  partyGroupRoutes, itemGroupRoutes, warehouseRoutes, costCenterRoutes, projectTypeRoutes, projectRoutes,
  bankRoutes, departmentRoutes, assetCategoryRoutes, paymentTermRoutes, statisticsCodeRoutes,
  cashflowCategoryRoutes, contractRoutes,
  unitRoutes, expenseItemRoutes, currencyRoutes, bankAccountRoutes,
} from "./routes/lookups";
import { defaultAccountRoutes, transferRuleRoutes } from "./routes/config-accounts";
import { timesheetSymbolRoutes, timesheetRoutes } from "./routes/timesheets";
import { cashRoutes } from "./routes/cash";

const app = new Hono<AppEnv>();

// Lỗi tập trung → response chuẩn { ok:false, error:{code,message} } tiếng Việt.
app.onError((e, c) => fromError(c as never, e));

// Health THẬT: SELECT 1 trên cả 2 DB + R2 head (smoke test mới có ý nghĩa — RULES.md).
app.get("/api/health", async (c) => {
  const out: Record<string, string> = { version: c.env.APP_VERSION ?? "0.1.0" };
  try { await c.env.PLATFORM_DB.prepare("SELECT 1").first(); out.platform_db = "ok"; } catch { out.platform_db = "fail"; }
  try { await c.env.CUSTOMER_DB.prepare("SELECT 1").first(); out.customer_db = "ok"; } catch { out.customer_db = "fail"; }
  try { await c.env.FILES.head("__health__"); out.r2 = "ok"; } catch { out.r2 = "fail"; /* head key thiếu = null (không throw); throw = R2 lỗi thật */ }
  const ok = out.platform_db === "ok" && out.customer_db === "ok";
  return c.json({ ok, data: out }, ok ? 200 : 503);
});

// ---- API routes ----
app.route("/api/setup", setupRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/companies", companyRoutes);
app.route("/api/accounts", accountRoutes);
app.route("/api/vouchers", voucherRoutes);
// Duyệt chứng từ (submit/approve/reject) mount THÊM cùng prefix /api/vouchers — Hono thử tuần tự,
// các path /:id/submit|approve|reject không khớp voucherRoutes nên rơi xuống đây.
app.route("/api/vouchers", voucherApprovalRoutes);
app.route("/api/gl", glRoutes);
app.route("/api/trial-balance", trialBalanceRoutes);
app.route("/api/parties", partyRoutes);
app.route("/api/periods", periodRoutes);
app.route("/api/fiscal-years", fiscalYearRoutes);
app.route("/api/books-closing", closingRoutes);
app.route("/api/period-allocation", allocationRoutes);
app.route("/api/approval-rules", approvalRuleRoutes);
app.route("/api/sequences", sequenceRoutes);
app.route("/api/opening", openingRoutes);
app.route("/api/invoices", invoiceRoutes);
app.route("/api/tax", taxRoutes);
app.route("/api/debt", debtRoutes);
app.route("/api/books", bookRoutes);
app.route("/api/prepaid", prepaidRoutes);
app.route("/api/assets", assetRoutes);
app.route("/api/inventory", inventoryRoutes);
app.route("/api/advances", advanceRoutes);
app.route("/api/payroll", payrollRoutes);
app.route("/api/costing", costingRoutes);
app.route("/api/budget", budgetRoutes);
app.route("/api/analysis", analysisRoutes);
app.route("/api/cost-report", costReportRoutes);
app.route("/api/party-groups", partyGroupRoutes);
app.route("/api/item-groups", itemGroupRoutes);
app.route("/api/warehouses", warehouseRoutes);
app.route("/api/cost-centers", costCenterRoutes);
app.route("/api/project-types", projectTypeRoutes);
app.route("/api/projects", projectRoutes);
app.route("/api/banks", bankRoutes);
app.route("/api/departments", departmentRoutes);
app.route("/api/asset-categories", assetCategoryRoutes);
app.route("/api/payment-terms", paymentTermRoutes);
app.route("/api/statistics-codes", statisticsCodeRoutes);
app.route("/api/cashflow-categories", cashflowCategoryRoutes);
app.route("/api/contracts", contractRoutes);
app.route("/api/units", unitRoutes);
app.route("/api/expense-items", expenseItemRoutes);
app.route("/api/currencies", currencyRoutes);
app.route("/api/bank-accounts", bankAccountRoutes);
app.route("/api/default-accounts", defaultAccountRoutes);
app.route("/api/transfer-rules", transferRuleRoutes);
app.route("/api/timesheet-symbols", timesheetSymbolRoutes);
app.route("/api/timesheets", timesheetRoutes);
app.route("/api/cash", cashRoutes);
app.route("/api/reports", reportRoutes);
app.route("/api/financial-statements", financialStatementsRoutes);
app.route("/api/dashboard", dashboardRoutes);

// Catch-all 404 chuẩn envelope.
app.all("/api/*", (c) => c.json({ ok: false, error: { code: "NOT_FOUND", message: "Không tìm thấy API." } }, 404));

// Cloudflare Worker: fetch (HTTP) + scheduled (Cron auto-close sổ rolling-date).
export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runAutoClose(env.CUSTOMER_DB));
  },
};
