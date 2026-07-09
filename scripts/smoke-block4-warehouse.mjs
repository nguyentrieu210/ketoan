/** SMOKE Khối 4 — Kho + Tài khoản kho ngầm định (warehouses.gl_account_id). */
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
  const login = await api("POST", "/api/auth/login", { body: { email: "owner@ketoan.local", password: "KeToan@123" } });
  const token = dataOf(login)?.token; check("login owner", !!token, `HTTP ${login.status}`); if (!token) return finish();
  const companies = dataOf(await api("GET", "/api/companies", { token }));
  const companyId = companies?.items?.[0]?.id; check("có company", !!companyId); if (!companyId) return finish();
  const ctx = { token, companyId };

  const accs = dataOf(await api("GET", "/api/accounts", { ...ctx }))?.items ?? [];
  const acc15 = accs.find((a) => Number(a.is_group) === 0 && String(a.account_number ?? "").startsWith("15"))
    ?? accs.find((a) => Number(a.is_group) === 0); // fallback nếu COA tối giản chưa có 15x
  check("có TK để gắn kho", !!acc15, `accounts=${accs.length}`);

  const code = "SMOKE-KHO";
  const list0 = dataOf(await api("GET", `/api/warehouses?q=${code}`, ctx))?.items ?? [];
  const existing = list0.find((w) => w.code === code);
  if (existing) await api("DELETE", `/api/warehouses/${existing.id}`, ctx);

  const created = dataOf(await api("POST", "/api/warehouses", { ...ctx, body: { code, name: "Kho smoke", address: "123 Test", gl_account_id: acc15?.id ?? null } }));
  check("tạo kho có gl_account_id", !!created?.item?.id && created.item.gl_account_id === (acc15?.id ?? null), JSON.stringify(created?.item));

  const reload = dataOf(await api("GET", `/api/warehouses?q=${code}`, ctx))?.items ?? [];
  const w = reload.find((x) => x.code === code);
  check("list trả về gl_account_id đã lưu", !!w && w.gl_account_id === (acc15?.id ?? null), JSON.stringify(w));

  // đổi sang null rồi kiểm
  await api("PUT", `/api/warehouses/${w.id}`, { ...ctx, body: { gl_account_id: null } });
  const reload2 = dataOf(await api("GET", `/api/warehouses?q=${code}`, ctx))?.items ?? [];
  check("PUT gl_account_id=null OK", reload2.find((x) => x.code === code)?.gl_account_id === null);

  await api("DELETE", `/api/warehouses/${w.id}`, ctx); // cleanup
  finish();
}
function finish() { console.log(out.join("\n")); console.log(`\n  ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
