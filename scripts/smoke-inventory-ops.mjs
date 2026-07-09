/**
 * SMOKE — Kho: Chuyển kho + Kiểm kê (doc 49 §5). Nhập 100@10k vào Kho A → chuyển 40
 * sang Kho B (khác TK kho → sinh GL) → kiểm kê thiếu (−5) rồi thừa (+5). Kiểm tồn per
 * kho + tổng item bất biến khi chuyển + bút toán kiểm kê 1381/3381.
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
const qtyAt = (stocks, whId) => Number((stocks.find((s) => s.warehouse_id === whId) || {}).qty_on_hand ?? 0);
const valAt = (stocks, whId) => Number((stocks.find((s) => s.warehouse_id === whId) || {}).value_on_hand ?? 0);

async function main() {
  await api("POST", "/api/setup");
  const token = dataOf(await api("POST", "/api/auth/login", { body: { email: "owner@ketoan.local", password: "KeToan@123" } }))?.token;
  check("login", !!token); if (!token) return finish();
  const companyId = dataOf(await api("GET", "/api/companies", { token }))?.items?.[0]?.id;
  const ctx = { token, companyId };

  let accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const byPrefix = (p) => accs.find((a) => String(a.account_number ?? "").startsWith(p) && a.is_group === 0);
  // COA tối giản (TT99) có thể thiếu 1381/3381 — tạo nếu chưa có (precondition kiểm kê).
  async function ensureAcc(number, name, root_type, nature) {
    if (byPrefix(number)) return;
    await api("POST", "/api/accounts", { ...ctx, body: { account_code: number, account_number: number, account_name: name, root_type, nature, is_group: false } });
  }
  await ensureAcc("1381", "Tài sản thiếu chờ xử lý", "Asset", "debit");
  await ensureAcc("3381", "Tài sản thừa chờ xử lý", "Liability", "credit");
  accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const acc156 = byPrefix("156") || byPrefix("15");
  const acc331 = byPrefix("331");
  const acc152 = byPrefix("152");
  check("có TK 156 + 331", !!acc156 && !!acc331);
  check("có TK 1381 + 3381 (kiểm kê)", !!byPrefix("1381") && !!byPrefix("3381"));

  // Kho A (mặc định) + Kho B (gắn TK 152 để chuyển kho sinh GL).
  const suffix = Date.now().toString().slice(-6);
  const whA = dataOf(await api("POST", "/api/warehouses", { ...ctx, body: { code: "KA" + suffix, name: "Kho A" } }))?.item;
  const whB = dataOf(await api("POST", "/api/warehouses", { ...ctx, body: { code: "KB" + suffix, name: "Kho B", gl_account_id: (acc152 || acc156)?.id } }))?.item;
  check("tạo 2 kho A/B", !!whA && !!whB);

  // Item + nhập 100 @ 10.000 vào Kho A.
  const item = dataOf(await api("POST", "/api/inventory/items", { ...ctx, body: { name: "Thép tấm", code: "TT" + suffix, item_type: "goods", inventory_account_id: acc156.id } }))?.item;
  check("tạo item", !!item?.id); if (!item?.id) return finish();
  await api("POST", "/api/inventory/receipt", { ...ctx, body: { item_id: item.id, posting_date: "2026-03-10", qty: 100, unit_cost: 10000, source_account_id: acc331.id, warehouse_id: whA.id } });
  let stocks = dataOf(await api("GET", "/api/inventory/stock", { ...ctx, body: undefined }))?.items ?? [];
  stocks = dataOf(await api("GET", `/api/inventory/stock?item_id=${item.id}`, ctx))?.items ?? [];
  check("nhập kho A: 100 tồn", qtyAt(stocks, whA.id) === 100 && valAt(stocks, whA.id) === 1000000);

  // Chuyển 40 A → B (TK khác → posted).
  const tr = dataOf(await api("POST", "/api/inventory/transfer", { ...ctx, body: { item_id: item.id, from_warehouse_id: whA.id, to_warehouse_id: whB.id, posting_date: "2026-03-11", qty: 40 } }));
  check("chuyển kho trả value=400k", tr?.value === 400000, JSON.stringify(tr));
  check("chuyển kho có sinh GL (khác TK kho)", tr?.posted === true, `posted=${tr?.posted}`);
  stocks = dataOf(await api("GET", `/api/inventory/stock?item_id=${item.id}`, ctx))?.items ?? [];
  check("Kho A còn 60 / 600k", qtyAt(stocks, whA.id) === 60 && valAt(stocks, whA.id) === 600000);
  check("Kho B có 40 / 400k", qtyAt(stocks, whB.id) === 40 && valAt(stocks, whB.id) === 400000);
  const itemAfterTr = dataOf(await api("GET", `/api/inventory/items/${item.id}`, ctx))?.item;
  check("TỔNG tồn item bất biến khi chuyển (100 / 1tr)", Number(itemAfterTr?.qty_on_hand) === 100 && Number(itemAfterTr?.value_on_hand) === 1000000, `${itemAfterTr?.qty_on_hand}/${itemAfterTr?.value_on_hand}`);

  // Chuyển thiếu tồn → chặn.
  const trBad = await api("POST", "/api/inventory/transfer", { ...ctx, body: { item_id: item.id, from_warehouse_id: whA.id, to_warehouse_id: whB.id, posting_date: "2026-03-11", qty: 999 } });
  check("chuyển quá tồn bị chặn", trBad.status === 422);

  // Kiểm kê Kho A: đếm 55 (sổ 60) → thiếu 5 (Nợ 1381/Có 156, value 50k).
  const st1 = dataOf(await api("POST", "/api/inventory/stocktake", { ...ctx, body: { warehouse_id: whA.id, posting_date: "2026-03-12", lines: [{ item_id: item.id, counted_qty: 55 }] } }));
  check("kiểm kê thiếu 5 → shortage 50k", st1?.shortage_total === 50000 && st1?.adjusted?.[0]?.kind === "shortage", JSON.stringify(st1));
  stocks = dataOf(await api("GET", `/api/inventory/stock?item_id=${item.id}`, ctx))?.items ?? [];
  check("Kho A sau kiểm kê thiếu: 55 / 550k", qtyAt(stocks, whA.id) === 55 && valAt(stocks, whA.id) === 550000);

  // Kiểm kê Kho A: đếm 60 (sổ 55) → thừa 5 (Nợ 156/Có 3381).
  const st2 = dataOf(await api("POST", "/api/inventory/stocktake", { ...ctx, body: { warehouse_id: whA.id, posting_date: "2026-03-13", lines: [{ item_id: item.id, counted_qty: 60 }] } }));
  check("kiểm kê thừa 5 → surplus 50k", st2?.surplus_total === 50000 && st2?.adjusted?.[0]?.kind === "surplus");
  stocks = dataOf(await api("GET", `/api/inventory/stock?item_id=${item.id}`, ctx))?.items ?? [];
  check("Kho A sau kiểm kê thừa: 60 / 600k", qtyAt(stocks, whA.id) === 60 && valAt(stocks, whA.id) === 600000);

  // Kiểm kê không lệch → 0 điều chỉnh.
  const st3 = dataOf(await api("POST", "/api/inventory/stocktake", { ...ctx, body: { warehouse_id: whA.id, posting_date: "2026-03-14", lines: [{ item_id: item.id, counted_qty: 60 }] } }));
  check("kiểm kê khớp sổ → 0 điều chỉnh", (st3?.adjusted?.length ?? -1) === 0);

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
