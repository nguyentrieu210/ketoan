import { z } from "zod";
import { createLookupRoutes } from "../lib/simpleLookup";

/* ============================================================================
 * Mount 13 danh mục đơn giản qua factory (xem simpleLookup.ts). Mỗi router độc
 * lập theo path riêng /api/<path> — khớp convention REST-per-resource của app,
 * chỉ dùng chung LOGIC (không chung URL) để giữ nhất quán với các module khác.
 * ========================================================================== */

// parent_id: cây phân cấp cha-con (self-ref, nullable) — thêm ở migration 0015.
const parentField = { key: "parent_id", create: z.string().nullable().optional() };

export const partyGroupRoutes = createLookupRoutes({
  table: "party_groups",
  idPrefix: "pgr",
  extra: [{ key: "group_type", create: z.enum(["customer", "supplier"]) }, parentField],
  extraFilters: [{ key: "group_type", zod: z.enum(["customer", "supplier"]) }],
});

export const itemGroupRoutes = createLookupRoutes({ table: "item_groups", idPrefix: "igr", extra: [parentField] });

export const warehouseRoutes = createLookupRoutes({
  table: "warehouses",
  idPrefix: "whs",
  extra: [
    { key: "address", create: z.string().trim().max(500).nullable().optional() },
    { key: "gl_account_id", create: z.string().nullable().optional() }, // TK kho ngầm định 15x (FK accounts)
    parentField,
  ],
});

export const costCenterRoutes = createLookupRoutes({
  table: "cost_centers",
  idPrefix: "ccn",
  extra: [
    parentField,
    { key: "object_type", create: z.enum(["workshop", "product", "stage", "process"]).nullable().optional() },
  ],
});

export const projectTypeRoutes = createLookupRoutes({ table: "project_types", idPrefix: "pjt" });

export const projectRoutes = createLookupRoutes({
  table: "projects",
  idPrefix: "prj",
  extra: [
    { key: "project_type_id", create: z.string().nullable().optional() },
    { key: "start_date", create: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() },
    { key: "end_date", create: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() },
  ],
});

export const bankRoutes = createLookupRoutes({
  table: "banks",
  idPrefix: "bnk",
  extra: [{ key: "short_name", create: z.string().trim().max(64).nullable().optional() }],
});

export const departmentRoutes = createLookupRoutes({ table: "departments", idPrefix: "dpt" });

export const assetCategoryRoutes = createLookupRoutes({
  table: "asset_categories",
  idPrefix: "act",
  extra: [{ key: "category_type", create: z.enum(["fixed_asset", "tool"]) }],
  extraFilters: [{ key: "category_type", zod: z.enum(["fixed_asset", "tool"]) }],
});

export const paymentTermRoutes = createLookupRoutes({
  table: "payment_terms",
  idPrefix: "pmt",
  extra: [
    { key: "net_days", create: z.coerce.number().int().min(0).max(3650).optional().default(0) },
    { key: "discount_days", create: z.coerce.number().int().min(0).max(3650).nullable().optional() },
    { key: "discount_rate", create: z.coerce.number().int().min(0).max(100_00).nullable().optional() }, // basis point %×100
  ],
});

export const statisticsCodeRoutes = createLookupRoutes({ table: "statistics_codes", idPrefix: "stc" });

export const cashflowCategoryRoutes = createLookupRoutes({
  table: "cashflow_categories",
  idPrefix: "cfc",
  extra: [
    { key: "direction", create: z.enum(["in", "out"]) },
    { key: "is_recurring", create: z.coerce.number().int().min(0).max(1).optional().default(0) },
  ],
  extraFilters: [{ key: "direction", zod: z.enum(["in", "out"]) }],
});

export const contractRoutes = createLookupRoutes({
  table: "contracts",
  idPrefix: "ctr",
  extra: [
    { key: "party_id", create: z.string().nullable().optional() },
    { key: "amount", create: z.coerce.number().int().min(0).optional().default(0) },
    { key: "start_date", create: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() },
    { key: "end_date", create: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() },
  ],
});

/* ---- Đợt 2: danh mục đụng module cũ nhưng làm non-destructive (migration 0014) ---- */

export const unitRoutes = createLookupRoutes({ table: "units", idPrefix: "uom" });

export const expenseItemRoutes = createLookupRoutes({
  table: "expense_items",
  idPrefix: "exp",
  extra: [
    parentField,
    { key: "cost_nature", create: z.enum(["direct", "indirect"]).nullable().optional() },
    { key: "production_cost_type", create: z.enum(["621", "622", "627"]).nullable().optional() },
  ],
});

export const currencyRoutes = createLookupRoutes({
  table: "currencies",
  idPrefix: "cur",
  extra: [
    { key: "symbol", create: z.string().trim().max(8).nullable().optional() },
    { key: "exchange_rate", create: z.coerce.number().int().min(0).max(1_000_000_000).optional().default(1) },
    { key: "read_as_vi", create: z.string().trim().max(64).nullable().optional() },
    { key: "read_as_en", create: z.string().trim().max(64).nullable().optional() },
    { key: "decimal_places", create: z.coerce.number().int().min(0).max(6).nullable().optional() },
  ],
});

export const bankAccountRoutes = createLookupRoutes({
  table: "bank_accounts",
  idPrefix: "bacc",
  extra: [
    { key: "bank_id", create: z.string().nullable().optional() },
    { key: "branch", create: z.string().trim().max(255).nullable().optional() },
    { key: "account_holder", create: z.string().trim().max(255).nullable().optional() },
    { key: "currency", create: z.string().trim().max(8).optional().default("VND") },
    { key: "gl_account_id", create: z.string().nullable().optional() },
    { key: "is_default", create: z.coerce.number().int().min(0).max(1).optional().default(0) },
    { key: "province", create: z.string().trim().max(128).nullable().optional() },
  ],
  extraFilters: [{ key: "bank_id", zod: z.string() }],
  // Tài khoản ngân hàng = dữ liệu tiền/thu chi nhạy cảm: chỉ Kế toán trưởng / quản trị được
  // thêm-sửa-xóa (segregation of duties). Kế toán viên nhập liệu vẫn XEM được.
  writeRoles: ["chief_accountant", "tenant_admin"],
});
