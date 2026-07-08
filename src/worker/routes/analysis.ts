import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../types";
import { ok } from "../lib/respond";
import { parseQuery } from "../lib/validate";
import { authMiddleware } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { resolveCompany } from "../middleware/company";
import { balancesByPrefixes } from "../lib/ledger";

/* ============================================================================
 * PHÂN TÍCH TÀI CHÍNH — tỷ số suy từ số dư/phát sinh GL.
 *   GET /analysis?as_of&from&to → nhóm chỉ số + số liệu gốc.
 * Số dư đến `as_of` (mặc định `to`); chỉ tiêu KQKD theo khoảng [from,to].
 * ========================================================================== */

const RESOURCE = "Voucher";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const analysisRoutes = new Hono<AppEnv>();
analysisRoutes.use("*", authMiddleware);
analysisRoutes.use("*", resolveCompany);

const schema = z.object({
  company_id: z.string().optional(),
  from: z.string().regex(DATE_RE).optional(),
  to: z.string().regex(DATE_RE).optional(),
  as_of: z.string().regex(DATE_RE).optional(),
});

analysisRoutes.get("/", requirePermission(RESOURCE, "view"), async (c) => {
  const db = c.env.CUSTOMER_DB;
  const companyId = c.get("companyId");
  const q = parseQuery(c, schema);
  const to = q.to ?? q.as_of ?? null;
  const asOf = q.as_of ?? to ?? undefined;
  const from = q.from ?? (to ? `${to.slice(0, 4)}-01-01` : undefined);

  const sumNet = async (prefixes: string[], opts: { to?: string; from?: string; excludeTouch911?: boolean } = {}): Promise<number> =>
    (await balancesByPrefixes(db, companyId, prefixes, opts)).reduce((s, r) => s + r.net, 0); // Σ(Nợ−Có)

  // Số dư đến ngày (as_of).
  const currentAssets = await sumNet(["1"], { to: asOf });                 // TS ngắn hạn (loại 1, dư Nợ)
  const inventory = await sumNet(["15"], { to: asOf });                    // hàng tồn kho
  const cash = await sumNet(["111", "112"], { to: asOf });                 // tiền
  const shortTermLiab = -(await sumNet(["331", "333", "334", "335", "338"], { to: asOf })); // nợ ngắn hạn (dư Có)
  const totalLiab = -(await sumNet(["3"], { to: asOf }));                  // tổng nợ phải trả
  const equity = -(await sumNet(["4"], { to: asOf }));                     // vốn chủ sở hữu
  const totalAssets = await sumNet(["1", "2"], { to: asOf });             // tổng tài sản

  // KQKD trong kỳ (loại trừ chứng từ kết chuyển 911).
  const revenue = -(await sumNet(["5", "7"], { from, to: to ?? undefined, excludeTouch911: true })); // doanh thu + thu nhập
  const expense = await sumNet(["6", "8"], { from, to: to ?? undefined, excludeTouch911: true });    // chi phí
  const profit = revenue - expense;                                       // LNST (xấp xỉ)

  const div = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 1000 : null);
  const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);

  const groups = [
    {
      group: "Khả năng thanh toán", ratios: [
        { name: "Hệ số thanh toán hiện hành", value: div(currentAssets, shortTermLiab), unit: "lần", note: "TS ngắn hạn / Nợ ngắn hạn" },
        { name: "Hệ số thanh toán nhanh", value: div(currentAssets - inventory, shortTermLiab), unit: "lần", note: "(TSNH − Tồn kho) / Nợ NH" },
        { name: "Hệ số thanh toán tức thời", value: div(cash, shortTermLiab), unit: "lần", note: "Tiền / Nợ NH" },
      ],
    },
    {
      group: "Cơ cấu nguồn vốn", ratios: [
        { name: "Hệ số nợ", value: pct(totalLiab, totalLiab + equity), unit: "%", note: "Nợ phải trả / Tổng nguồn vốn" },
        { name: "Hệ số tự tài trợ", value: pct(equity, totalLiab + equity), unit: "%", note: "Vốn chủ sở hữu / Tổng nguồn vốn" },
      ],
    },
    {
      group: "Khả năng sinh lời (trong kỳ)", ratios: [
        { name: "Tỷ suất LN/Doanh thu (ROS)", value: pct(profit, revenue), unit: "%", note: "LNST / Doanh thu thuần" },
        { name: "Tỷ suất LN/Tài sản (ROA)", value: pct(profit, totalAssets), unit: "%", note: "LNST / Tổng tài sản" },
        { name: "Tỷ suất LN/Vốn CSH (ROE)", value: pct(profit, equity), unit: "%", note: "LNST / Vốn chủ sở hữu" },
      ],
    },
  ];

  return ok(c, {
    as_of: asOf ?? null, from: from ?? null, to: to ?? null,
    figures: { current_assets: currentAssets, inventory, cash, short_term_liab: shortTermLiab, total_liab: totalLiab, equity, total_assets: totalAssets, revenue, expense, profit },
    groups,
  });
});
