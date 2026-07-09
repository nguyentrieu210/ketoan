/**
 * SMOKE — Kiểm kê quỹ (doc 52 §3). Đọc số dư sổ 111 → đếm thừa +100k (Nợ111/Có3381) →
 * đếm khớp (0 điều chỉnh) → đếm thiếu −30k (Nợ1381/Có111). Kiểm delta số dư 111 sau mỗi lần.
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
  const token = dataOf(await api("POST", "/api/auth/login", { body: { email: "owner@ketoan.local", password: "KeToan@123" } }))?.token;
  check("login", !!token); if (!token) return finish();
  const companyId = dataOf(await api("GET", "/api/companies", { token }))?.items?.[0]?.id;
  const ctx = { token, companyId };

  let accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const byPrefix = (p) => accs.find((a) => String(a.account_number ?? "").startsWith(p) && a.is_group === 0);
  async function ensure(n, name, root, nat) { if (!byPrefix(n)) await api("POST", "/api/accounts", { ...ctx, body: { account_code: n, account_number: n, account_name: name, root_type: root, nature: nat, is_group: false } }); }
  await ensure("1381", "Tài sản thiếu chờ xử lý", "Asset", "debit");
  await ensure("3381", "Tài sản thừa chờ xử lý", "Liability", "credit");
  accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  check("có TK 1381 + 3381", !!byPrefix("1381") && !!byPrefix("3381"));

  // TK quỹ MỚI sạch (book 0) để test độc lập khỏi dữ liệu 111 pollution của smoke khác.
  const suffix = Date.now().toString().slice(-6);
  const acc111 = dataOf(await api("POST", "/api/accounts", { ...ctx, body: { account_code: "111T" + suffix, account_number: "111T" + suffix, account_name: "Quỹ test kiểm kê", root_type: "Asset", nature: "debit", is_group: false } }))?.item;
  check("tạo TK quỹ test (book 0)", !!acc111?.id); if (!acc111?.id) return finish();
  const date = "2026-06-30";
  const bookOf = async () => Number(dataOf(await api("GET", `/api/cash/balance?account_id=${acc111.id}&to=${date}`, ctx))?.book_balance ?? 0);
  check("book khởi đầu = 0", (await bookOf()) === 0);

  // Đếm 5.000.000 (thừa so sổ 0) → book = 5tr.
  const r1 = dataOf(await api("POST", "/api/cash/count", { ...ctx, body: { cash_account_id: acc111.id, counted_amount: 5000000, posting_date: date } }));
  check("kiểm kê thừa: adjusted, diff +5tr, surplus", r1?.adjusted === true && r1?.diff === 5000000 && r1?.kind === "surplus", JSON.stringify(r1?.diff));
  check("book = 5tr sau kiểm kê thừa", (await bookOf()) === 5000000);

  // Khớp sổ → 0 điều chỉnh.
  const r2 = dataOf(await api("POST", "/api/cash/count", { ...ctx, body: { cash_account_id: acc111.id, counted_amount: 5000000, posting_date: date } }));
  check("kiểm kê khớp sổ → không điều chỉnh", r2?.adjusted === false && r2?.diff === 0);

  // Đếm 4.950.000 (thiếu −50k) → Nợ 1381 / Có quỹ.
  const r3 = dataOf(await api("POST", "/api/cash/count", { ...ctx, body: { cash_account_id: acc111.id, counted_amount: 4950000, posting_date: date } }));
  check("kiểm kê thiếu: diff −50k, shortage", r3?.diff === -50000 && r3?.kind === "shortage");
  check("book = 4.95tr sau kiểm kê thiếu", (await bookOf()) === 4950000);

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
