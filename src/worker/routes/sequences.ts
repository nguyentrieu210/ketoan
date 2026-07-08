import { Hono } from "hono";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { one } from "../lib/db";
import { pad4 } from "../lib/money";
import { todayVN } from "../lib/time";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";

/**
 * GET /api/sequences — quy tắc đánh số chứng từ (read-only, phục vụ Masters Hub C.1).
 * Cấp số THẬT là nội bộ trong transaction POST (accounting_sequences) — không mutate ở đây.
 * Trả next_no + preview theo (voucher_type, năm hiện tại) cho các loại chuẩn.
 */
const RESOURCE = "Voucher";

// Loại chứng từ hiển thị + nhãn tiếng Việt (bỏ REV — sinh nội bộ khi đảo).
const VOUCHER_TYPES: Array<{ type: string; label: string }> = [
  { type: "PV", label: "Phiếu chi" },
  { type: "RV", label: "Phiếu thu" },
  { type: "JV", label: "Chứng từ nghiệp vụ khác" },
  { type: "SI", label: "Hóa đơn bán" },
  { type: "PI", label: "Hóa đơn mua" },
  { type: "PA", label: "Kết chuyển" },
];

export const sequenceRoutes = new Hono<AppEnv>();
sequenceRoutes.use("*", authMiddleware);
sequenceRoutes.use("*", resolveCompany);

sequenceRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const year = todayVN().slice(0, 4);

  const items = [];
  for (const t of VOUCHER_TYPES) {
    const row = await one<{ last_no: number }>(
      db,
      "SELECT last_no FROM accounting_sequences WHERE company_id = ? AND voucher_type = ? AND year = ?",
      companyId, t.type, year,
    );
    const nextNo = (row?.last_no ?? 0) + 1;
    items.push({
      voucher_type: t.type,
      label: t.label,
      year,
      next_no: nextNo,
      prefix: `${t.type}-${year}`,
      format: "{TYPE}-{YYYY}-{NNNN}",
      preview: `${t.type}-${year}-${pad4(nextNo)}`,
    });
  }
  return ok(c, { items });
});
