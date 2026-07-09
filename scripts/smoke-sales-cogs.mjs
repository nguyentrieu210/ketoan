/**
 * SMOKE — Bán hàng đa chứng từ + giá vốn tự động (doc 50). Nhập 100@10k → lập hóa đơn
 * bán 10 cái (dòng hàng hóa) + 1 dòng dịch vụ → POST: doanh thu (131/511/3331) + GIÁ VỐN
 * TỰ ĐỘNG (632/156 = 100k) + trừ kho (còn 90). Hủy → đảo giá vốn + nhập lại kho (100).
 * Kiểm: dòng dịch vụ KHÔNG sinh giá vốn; bán quá tồn bị chặn (không ghi doanh thu).
 */
const BASE = process.env.KETOAN_URL ?? "http://127.0.0.1:8792";
let pass = 0, fail = 0; const results = [];
const check = (n, cond, extra = "") => { if (cond) { pass++; results.push(`  \x1b[32m✓\x1b[0m ${n}`); } else { fail++; results.push(`  \x1b[31m✗ ${n}\x1b[0m ${extra}`); } };
async function api(method, path, { token, companyId, body } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (companyId) headers["x-company-id"] = companyId;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await res.json(); } catch { /* */ }
  return { status: res.status, json };
}
const dataOf = (r) => (r.json && r.json.ok ? r.json.data : null);
const itemQty = async (ctx, id) => Number(dataOf(await api("GET", `/api/inventory/items/${id}`, ctx))?.item?.qty_on_hand ?? -1);
const itemVal = async (ctx, id) => Number(dataOf(await api("GET", `/api/inventory/items/${id}`, ctx))?.item?.value_on_hand ?? -1);

async function main() {
  await api("POST", "/api/setup");
  const token = dataOf(await api("POST", "/api/auth/login", { body: { email: "owner@ketoan.local", password: "KeToan@123" } }))?.token;
  check("login", !!token); if (!token) return finish();
  const companyId = dataOf(await api("GET", "/api/companies", { token }))?.items?.[0]?.id;
  const ctx = { token, companyId };

  let accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const byPrefix = (p) => accs.find((a) => String(a.account_number ?? "").startsWith(p) && a.is_group === 0);
  async function ensure(number, name, root, nature) { if (!byPrefix(number)) await api("POST", "/api/accounts", { ...ctx, body: { account_code: number, account_number: number, account_name: name, root_type: root, nature, is_group: false } }); }
  await ensure("156", "Hàng hóa", "Asset", "debit");
  await ensure("632", "Giá vốn hàng bán", "Expense", "debit");
  await ensure("5111", "Doanh thu bán hàng hóa", "Income", "credit");
  accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const acc156 = byPrefix("156"), acc632 = byPrefix("632"), acc511 = byPrefix("5111") || byPrefix("511"), acc331 = byPrefix("331");
  check("có 156/632/511/131/3331/331", !!acc156 && !!acc632 && !!acc511 && !!byPrefix("131") && !!byPrefix("3331") && !!acc331);

  const suffix = Date.now().toString().slice(-6);
  const cust = dataOf(await api("POST", "/api/parties", { ...ctx, body: { party_type: "customer", code: "KH" + suffix, name: "KH Bán Lẻ" } }))?.item;
  const item = dataOf(await api("POST", "/api/inventory/items", { ...ctx, body: { name: "Áo thun", code: "AO" + suffix, item_type: "goods", inventory_account_id: acc156.id, cogs_account_id: acc632.id } }))?.item;
  check("tạo KH + hàng hóa", !!cust?.id && !!item?.id); if (!item?.id) return finish();
  await api("POST", "/api/inventory/receipt", { ...ctx, body: { item_id: item.id, posting_date: "2026-02-01", qty: 100, unit_cost: 10000, source_account_id: acc331.id } });
  check("nhập kho 100 @10k", (await itemQty(ctx, item.id)) === 100 && (await itemVal(ctx, item.id)) === 1000000);

  // Hóa đơn bán: 1 dòng hàng hóa (10 cái) + 1 dòng dịch vụ (không item).
  const inv = dataOf(await api("POST", "/api/invoices", { ...ctx, body: {
    direction: "sales", posting_date: "2026-02-10", party_id: cust.id,
    lines: [
      { account_id: acc511.id, description: "Bán áo thun", quantity: 10, unit_price: 20000, amount: 200000, tax_rate: 10, item_id: item.id },
      { account_id: acc511.id, description: "Phí đóng gói (dịch vụ)", quantity: 1, amount: 50000, tax_rate: 10 },
    ],
  } }))?.item;
  check("tạo hóa đơn bán (draft)", !!inv?.id); if (!inv?.id) return finish();

  const posted = dataOf(await api("POST", `/api/invoices/${inv.id}/post`, ctx));
  check("ghi sổ hóa đơn → có chứng từ doanh thu", posted?.item?.status === "posted" && !!posted?.voucher?.id, JSON.stringify(posted?.item?.status));
  check("GIÁ VỐN TỰ ĐỘNG = 100k (10×10k)", posted?.cogs_total === 100000, `got ${posted?.cogs_total}`);
  check("chỉ 1 dòng sinh giá vốn (dịch vụ bỏ qua)", (posted?.cogs?.length ?? 0) === 1);
  check("kho trừ còn 90 / 900k", (await itemQty(ctx, item.id)) === 90 && (await itemVal(ctx, item.id)) === 900000);

  // Hủy → đảo giá vốn + nhập lại kho.
  const cancelled = dataOf(await api("POST", `/api/invoices/${inv.id}/cancel`, { ...ctx, body: { cancel_reason: "Khách trả lại" } }));
  check("hủy hóa đơn", cancelled?.item?.status === "cancelled");
  check("ĐẢO giá vốn: kho về lại 100 / 1tr", (await itemQty(ctx, item.id)) === 100 && (await itemVal(ctx, item.id)) === 1000000);

  // Bán quá tồn → chặn, KHÔNG ghi doanh thu (giữ draft).
  const inv2 = dataOf(await api("POST", "/api/invoices", { ...ctx, body: {
    direction: "sales", posting_date: "2026-02-11", party_id: cust.id,
    lines: [{ account_id: acc511.id, quantity: 999, unit_price: 20000, amount: 19980000, tax_rate: 10, item_id: item.id }],
  } }))?.item;
  const post2 = await api("POST", `/api/invoices/${inv2.id}/post`, ctx);
  check("bán quá tồn bị chặn (422)", post2.status === 422);
  const inv2After = dataOf(await api("GET", `/api/invoices/${inv2.id}`, ctx))?.item;
  check("hóa đơn lỗi giữ nguyên draft (không ghi doanh thu)", inv2After?.status === "draft");
  check("kho không đổi sau lần post lỗi (vẫn 100)", (await itemQty(ctx, item.id)) === 100);

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
