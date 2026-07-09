/**
 * SMOKE — Lắp ráp / tháo dỡ kho (doc 53 §5). Nhập A 100@5k (152) + B 200@3k (152) →
 * LẮP RÁP 10 TP (155) từ 5A+10B/cái → xuất 50A(250k)+100B(300k), nhập TP 10/550k
 * (Nợ155/Có152 cân). THÁO DỠ 5 TP → xuất TP 275k, nhập lại A/B theo tỷ trọng.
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
const qtyVal = async (ctx, id) => { const it = dataOf(await api("GET", `/api/inventory/items/${id}`, ctx))?.item; return [Number(it?.qty_on_hand), Number(it?.value_on_hand)]; };

async function main() {
  await api("POST", "/api/setup");
  const token = dataOf(await api("POST", "/api/auth/login", { body: { email: "owner@ketoan.local", password: "KeToan@123" } }))?.token;
  check("login", !!token); if (!token) return finish();
  const companyId = dataOf(await api("GET", "/api/companies", { token }))?.items?.[0]?.id;
  const ctx = { token, companyId };

  let accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const byPrefix = (p) => accs.find((a) => String(a.account_number ?? "").startsWith(p) && a.is_group === 0);
  async function ensure(n, name, root, nat) { if (!byPrefix(n)) await api("POST", "/api/accounts", { ...ctx, body: { account_code: n, account_number: n, account_name: name, root_type: root, nature: nat, is_group: false } }); }
  await ensure("152", "Nguyên vật liệu", "Asset", "debit");
  await ensure("155", "Thành phẩm", "Asset", "debit");
  accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const acc152 = byPrefix("152"), acc155 = byPrefix("155"), acc331 = byPrefix("331");
  check("có 152/155/331", !!acc152 && !!acc155 && !!acc331);

  const sfx = Date.now().toString().slice(-6);
  const mk = async (name, code, acc) => dataOf(await api("POST", "/api/inventory/items", { ...ctx, body: { name, code, item_type: "material", inventory_account_id: acc } }))?.item;
  const A = await mk("Linh kiện A", "LKA" + sfx, acc152.id);
  const B = await mk("Linh kiện B", "LKB" + sfx, acc152.id);
  const TP = await mk("Thành phẩm X", "TPX" + sfx, acc155.id);
  check("tạo A/B/TP", !!A?.id && !!B?.id && !!TP?.id); if (!TP?.id) return finish();
  await api("POST", "/api/inventory/receipt", { ...ctx, body: { item_id: A.id, posting_date: "2026-02-01", qty: 100, unit_cost: 5000, source_account_id: acc331.id } });
  await api("POST", "/api/inventory/receipt", { ...ctx, body: { item_id: B.id, posting_date: "2026-02-01", qty: 200, unit_cost: 3000, source_account_id: acc331.id } });

  // Lắp ráp 10 TP từ 5A + 10B/cái.
  const asm = dataOf(await api("POST", "/api/inventory/assemble", { ...ctx, body: { product_item_id: TP.id, qty: 10, posting_date: "2026-02-10", components: [{ item_id: A.id, qty_per_unit: 5 }, { item_id: B.id, qty_per_unit: 10 }] } }));
  check("lắp ráp: tổng giá trị 550k (250k+300k)", asm?.total_value === 550000, JSON.stringify(asm?.total_value));
  check("lắp ráp sinh chứng từ ghi sổ (cân)", asm?.voucher?.status === "posted");
  const [qa, va] = await qtyVal(ctx, A.id); const [qb, vb] = await qtyVal(ctx, B.id); const [qt, vt] = await qtyVal(ctx, TP.id);
  check("A còn 50/250k, B còn 100/300k", qa === 50 && va === 250000 && qb === 100 && vb === 300000, `A${qa}/${va} B${qb}/${vb}`);
  check("TP có 10/550k", qt === 10 && vt === 550000, `${qt}/${vt}`);

  // Lắp ráp thiếu linh kiện → chặn.
  const asmBad = await api("POST", "/api/inventory/assemble", { ...ctx, body: { product_item_id: TP.id, qty: 999, posting_date: "2026-02-10", components: [{ item_id: A.id, qty_per_unit: 5 }] } });
  check("lắp ráp thiếu tồn bị chặn", asmBad.status === 422);

  // Tháo dỡ 5 TP → xuất TP 275k, nhập lại A/B.
  const dis = dataOf(await api("POST", "/api/inventory/disassemble", { ...ctx, body: { product_item_id: TP.id, qty: 5, posting_date: "2026-02-15", components: [{ item_id: A.id, qty_per_unit: 5 }, { item_id: B.id, qty_per_unit: 10 }] } }));
  check("tháo dỡ: giá trị TP xuất 275k", dis?.total_value === 275000, JSON.stringify(dis?.total_value));
  const [qt2, vt2] = await qtyVal(ctx, TP.id); const [qa2] = await qtyVal(ctx, A.id); const [qb2] = await qtyVal(ctx, B.id);
  check("TP còn 5/275k sau tháo", qt2 === 5 && vt2 === 275000, `${qt2}/${vt2}`);
  check("A nhập lại +25 (→75), B +50 (→150)", qa2 === 75 && qb2 === 150, `A${qa2} B${qb2}`);

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
