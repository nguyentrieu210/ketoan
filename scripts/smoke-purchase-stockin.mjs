/**
 * SMOKE — Mua hàng kiêm nhập kho tự động (doc 51). Lập HĐ mua 50 cái @8k (dòng hàng
 * hóa) + 1 dòng dịch vụ → POST: Nợ156/Nợ133/Có331 + NHẬP KHO tự động (tồn +50, giá trị
 * +400k, last_purchase_price=8000). Hủy → đảo: tồn về 0. Dòng dịch vụ không nhập kho.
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
const itemOf = async (ctx, id) => dataOf(await api("GET", `/api/inventory/items/${id}`, ctx))?.item;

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
  await ensure("1331", "Thuế GTGT được khấu trừ", "Asset", "debit");
  accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const acc156 = byPrefix("156");
  check("có 156/133/331", !!acc156 && !!byPrefix("133") && !!byPrefix("331"));

  const suffix = Date.now().toString().slice(-6);
  const ncc = dataOf(await api("POST", "/api/parties", { ...ctx, body: { party_type: "supplier", code: "NCC" + suffix, name: "NCC Vải" } }))?.item;
  const item = dataOf(await api("POST", "/api/inventory/items", { ...ctx, body: { name: "Vải mét", code: "VM" + suffix, item_type: "material", inventory_account_id: acc156.id } }))?.item;
  check("tạo NCC + hàng hóa (tồn 0)", !!ncc?.id && Number((await itemOf(ctx, item.id)).qty_on_hand) === 0);

  const inv = dataOf(await api("POST", "/api/invoices", { ...ctx, body: {
    direction: "purchase", posting_date: "2026-02-10", party_id: ncc.id,
    lines: [
      { account_id: acc156.id, description: "Mua vải", quantity: 50, unit_price: 8000, amount: 400000, tax_rate: 10, item_id: item.id },
      { account_id: acc156.id, description: "Phí vận chuyển (dịch vụ)", quantity: 1, amount: 30000, tax_rate: 10 },
    ],
  } }))?.item;
  check("tạo HĐ mua (draft)", !!inv?.id); if (!inv?.id) return finish();

  const posted = dataOf(await api("POST", `/api/invoices/${inv.id}/post`, ctx));
  check("ghi sổ HĐ mua có chứng từ", posted?.item?.status === "posted" && !!posted?.voucher?.id);
  check("NHẬP KHO tự động 400k (1 dòng hàng)", posted?.stock_total === 400000 && (posted?.stock?.length ?? 0) === 1, JSON.stringify(posted?.stock_total));
  const it1 = await itemOf(ctx, item.id);
  check("tồn +50 / +400k, đơn giá mua gần nhất 8000", Number(it1.qty_on_hand) === 50 && Number(it1.value_on_hand) === 400000 && Number(it1.last_purchase_price) === 8000, `${it1.qty_on_hand}/${it1.value_on_hand}/${it1.last_purchase_price}`);

  const cancelled = dataOf(await api("POST", `/api/invoices/${inv.id}/cancel`, { ...ctx, body: { cancel_reason: "Nhập nhầm" } }));
  check("hủy HĐ mua", cancelled?.item?.status === "cancelled");
  const it2 = await itemOf(ctx, item.id);
  check("ĐẢO nhập kho: tồn về 0 / 0", Number(it2.qty_on_hand) === 0 && Number(it2.value_on_hand) === 0, `${it2.qty_on_hand}/${it2.value_on_hand}`);

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
