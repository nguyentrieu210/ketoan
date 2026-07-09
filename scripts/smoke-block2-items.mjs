/** SMOKE Khối 2 — Vật tư hàng hóa: scalar ngầm định + bảng con (chiết khấu/ĐVT/combo/nhóm) + PUT. */
const BASE = process.env.KETOAN_URL ?? "http://127.0.0.1:8792";
let pass = 0, fail = 0; const out = [];
const check = (n, c, e = "") => { if (c) { pass++; out.push(`  \x1b[32m✓\x1b[0m ${n}`); } else { fail++; out.push(`  \x1b[31m✗ ${n}\x1b[0m ${e}`); } };
async function api(method, path, { token, companyId, body } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (companyId) headers["x-company-id"] = companyId;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await res.json(); } catch { /**/ }
  return { status: res.status, json };
}
const dataOf = (r) => (r.json && r.json.ok ? r.json.data : null);
async function main() {
  await api("POST", "/api/setup");
  const token = dataOf(await api("POST", "/api/auth/login", { body: { email: "owner@ketoan.local", password: "KeToan@123" } }))?.token;
  check("login owner", !!token); if (!token) return finish();
  const companyId = dataOf(await api("GET", "/api/companies", { token }))?.items?.[0]?.id;
  check("có company", !!companyId); if (!companyId) return finish();
  const ctx = { token, companyId };

  const accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const rev = accs.find((a) => String(a.account_number ?? "").startsWith("511"))?.id ?? null;

  // Nhóm VTHH để test multi-tag.
  async function ensureGroup(code, name) {
    const found = (dataOf(await api("GET", `/api/item-groups?q=${code}`, ctx))?.items ?? []).find((g) => g.code === code);
    if (found) return found.id;
    return dataOf(await api("POST", "/api/item-groups", { ...ctx, body: { code, name } }))?.item?.id;
  }
  const g1 = await ensureGroup("SMKG1", "Nhóm smoke 1");
  const g2 = await ensureGroup("SMKG2", "Nhóm smoke 2");
  check("tạo 2 nhóm VTHH", !!g1 && !!g2);

  // Tạo hàng hóa đầy đủ.
  const code = "SMK-VT1";
  const old = (dataOf(await api("GET", `/api/inventory/items?q=${code}`, ctx))?.items ?? []).find((i) => i.code === code);
  // (không có DELETE item — bỏ qua cleanup; tên có timestamp để tránh trùng)
  const uniq = old ? code + "-" + Date.now().toString().slice(-5) : code;

  const created = dataOf(await api("POST", "/api/inventory/items", { ...ctx, body: {
    code: uniq, name: "Hàng smoke đầy đủ", unit: "cái", item_type: "goods",
    sale_price: 150000, fixed_purchase_price: 100000, vat_rate: "10", import_tax_rate: "5", ckmh_rate: "2",
    revenue_account_id: rev, tax_reduction: "reduce_vat_8", warranty_months: 12, min_stock: 5, origin: "Việt Nam",
    purchase_desc: "Mua smoke", sale_desc: "Bán smoke", ttdb_group: "Rượu bia",
    group_ids: [g1, g2],
    discount_tiers: [{ qty_from: 10, qty_to: 50, discount_pct: 5 }, { qty_from: 51, qty_to: null, discount_pct: 8 }],
    uom_conversions: [{ unit: "thùng", ratio: 24 }],
  } }));
  const itemId = created?.item?.id;
  check("tạo hàng hóa đầy đủ", !!itemId, JSON.stringify(created?.item)?.slice(0, 200));
  if (!itemId) return finish();
  check("scalar lưu đúng (giá bán/thuế/bảo hành/giảm thuế)", created.item.sale_price === 150000 && created.item.vat_rate === "10" && created.item.warranty_months === 12 && created.item.tax_reduction === "reduce_vat_8");
  check("nhóm chính = nhóm đầu multi-tag", created.item.group_id === g1);

  // GET chi tiết → bảng con.
  const detail = dataOf(await api("GET", `/api/inventory/items/${itemId}`, ctx));
  check("chiết khấu bậc lưu 2 dòng", (detail?.discount_tiers ?? []).length === 2, `len=${detail?.discount_tiers?.length}`);
  check("ĐVT chuyển đổi lưu 1 dòng (thùng ×24)", (detail?.uom_conversions ?? []).length === 1 && Number(detail.uom_conversions[0].ratio) === 24);
  check("multi-nhóm lưu 2 nhóm", (detail?.group_ids ?? []).length === 2 && detail.group_ids.includes(g1) && detail.group_ids.includes(g2));

  // PUT sửa: đổi giá bán + giảm tiers còn 1 + đổi nhóm còn g2.
  await api("PUT", `/api/inventory/items/${itemId}`, { ...ctx, body: {
    sale_price: 200000, group_ids: [g2],
    discount_tiers: [{ qty_from: 100, qty_to: null, discount_pct: 10 }],
    uom_conversions: [],
  } });
  const d2 = dataOf(await api("GET", `/api/inventory/items/${itemId}`, ctx));
  check("PUT đổi giá bán", d2?.item?.sale_price === 200000);
  check("PUT thay tiers còn 1", (d2?.discount_tiers ?? []).length === 1 && Number(d2.discount_tiers[0].discount_pct) === 10);
  check("PUT thay nhóm còn g2 + group_id sync", (d2?.group_ids ?? []).length === 1 && d2.group_ids[0] === g2 && d2.item.group_id === g2);
  check("PUT xóa hết ĐVT quy đổi", (d2?.uom_conversions ?? []).length === 0);

  // Combo: tạo combo gồm item vừa tạo.
  const comboCreated = dataOf(await api("POST", "/api/inventory/items", { ...ctx, body: {
    name: "Combo smoke", item_type: "combo", track_inventory: 0,
    combo_details: [{ component_item_id: itemId, qty: 3 }],
  } }));
  const comboId = comboCreated?.item?.id;
  check("tạo combo", !!comboId);
  if (comboId) {
    const cd = dataOf(await api("GET", `/api/inventory/items/${comboId}`, ctx));
    check("combo có 1 mặt hàng chi tiết (qty 3)", (cd?.combo_details ?? []).length === 1 && Number(cd.combo_details[0].qty) === 3 && cd.combo_details[0].component_item_id === itemId);
  }
  finish();
}
function finish() { console.log(out.join("\n")); console.log(`\n  ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
