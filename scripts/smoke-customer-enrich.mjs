/**
 * SMOKE — Đào sâu danh mục Khách hàng/NCC (doc 48 §6/§7, migration 0027).
 * setup → login → tạo KH tổ chức với field mới (ĐVQHNS, legal_rep, note, ext_*,
 * điều khoản TT, TK 131) + lưới TK ngân hàng + địa chỉ giao hàng → đọc lại đối chiếu.
 * Chạy: node scripts/smoke-customer-enrich.mjs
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

async function main() {
  await api("POST", "/api/setup");
  const login = await api("POST", "/api/auth/login", { body: { email: "owner@ketoan.local", password: "KeToan@123" } });
  const token = dataOf(login)?.token;
  check("login owner", !!token, `HTTP ${login.status}`);
  if (!token) return finish();
  const companies = dataOf(await api("GET", "/api/companies", { token }));
  const companyId = companies?.items?.[0]?.id;
  check("có company", !!companyId);
  if (!companyId) return finish();
  const ctx = { token, companyId };

  const accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const acc131 = accs.find((a) => (a.account_number ?? "").startsWith("131") && a.is_group === 0);

  const code = "KHX" + Date.now().toString().slice(-6);
  const body = {
    party_type: "customer", code, name: "Công ty CP Đào Sâu",
    is_organization: 1, is_supplier: 1, is_internal: 0,
    tax_code: "0312999888", budget_unit_code: "DVQHNS-01",
    website: "https://daosau.vn", address: "12 Nguyễn Huệ, Q1, TP.HCM",
    contact_title: "Ông", contact_person: "Trần Văn B", contact_email: "b@daosau.vn", contact_phone: "0909111222",
    legal_rep: "Nguyễn Thị C", invoice_email: "hd@daosau.vn;acc@daosau.vn",
    payment_days: 45, credit_limit: 500000000,
    ar_account_id: acc131?.id ?? null,
    note: "Khách VIP, ưu tiên giao nhanh.",
    ext_label_1: "Zalo OA", ext_value_1: "daosau_oa", ext_label_5: "Mã CRM", ext_value_5: "CRM-9001",
  };
  const created = dataOf(await api("POST", "/api/parties", { ...ctx, body }));
  const id = created?.item?.id;
  check("tạo KH tổ chức + field mở rộng", !!id);
  if (!id) return finish();

  // Lưới TK ngân hàng (dùng lại employee_bank_accounts).
  await api("PUT", `/api/parties/${id}/bank-accounts`, { ...ctx, body: { items: [
    { account_number: "0123456789", bank_id: null, branch: "CN Sài Gòn", province: "TP.HCM" },
    { account_number: "9876543210", bank_id: null, branch: "CN Hà Nội", province: "Hà Nội" },
  ] } });
  const banks = dataOf(await api("GET", `/api/parties/${id}/bank-accounts`, ctx))?.items ?? [];
  check("lưới TK ngân hàng KH lưu 2 dòng", banks.length === 2, `got ${banks.length}`);

  // Lưới địa chỉ giao hàng.
  await api("PUT", `/api/parties/${id}/shipping-addresses`, { ...ctx, body: { items: [
    { recipient: "Kho A", phone: "02838001", address: "KCN Tân Bình", province: "TP.HCM", district: "Tân Phú", ward: "Tây Thạnh", is_default: 1 },
  ] } });
  const ships = dataOf(await api("GET", `/api/parties/${id}/shipping-addresses`, ctx))?.items ?? [];
  check("lưới địa chỉ giao hàng lưu 1 dòng", ships.length === 1, `got ${ships.length}`);
  check("địa chỉ giao có Quận/Xã", ships[0]?.district === "Tân Phú" && ships[0]?.ward === "Tây Thạnh");

  // Đọc lại đối chiếu field mở rộng.
  const got = dataOf(await api("GET", `/api/parties/${id}`, ctx))?.item;
  check("đọc lại budget_unit_code", got?.budget_unit_code === "DVQHNS-01", `got ${got?.budget_unit_code}`);
  check("đọc lại legal_rep", got?.legal_rep === "Nguyễn Thị C");
  check("đọc lại note", got?.note === "Khách VIP, ưu tiên giao nhanh.");
  check("đọc lại ext_1 + ext_5", got?.ext_value_1 === "daosau_oa" && got?.ext_value_5 === "CRM-9001");
  check("dual-role is_supplier=1", Number(got?.is_supplier) === 1);
  check("credit_limit INTEGER 500tr", Number(got?.credit_limit) === 500000000);
  check("ar_account_id (131) set", !acc131 || got?.ar_account_id === acc131.id);

  // Update partial không mất field cũ.
  await api("PUT", `/api/parties/${id}`, { ...ctx, body: { note: "Đổi ghi chú." } });
  const got2 = dataOf(await api("GET", `/api/parties/${id}`, ctx))?.item;
  check("update partial giữ ext_5", got2?.ext_value_5 === "CRM-9001" && got2?.note === "Đổi ghi chú.");

  finish();
}
function finish() {
  console.log("\n" + results.join("\n"));
  console.log(`\n  ${pass} pass, ${fail} fail\n`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
