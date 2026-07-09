/** SMOKE Khối 1 — Nhân viên: lưới TK ngân hàng nhiều dòng (employee_bank_accounts) + sync parties + dependents. */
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

  // cleanup NV cũ
  const code = "SMOKE-NV";
  const old = (dataOf(await api("GET", `/api/parties?party_type=employee&q=${code}`, ctx))?.items ?? []).find((p) => p.code === code);
  if (old) await api("DELETE", `/api/parties/${old.id}`, ctx);

  const emp = dataOf(await api("POST", "/api/parties", { ...ctx, body: { party_type: "employee", code, name: "NV Smoke", contract_type: "resident_3m", base_salary: 20000000 } }));
  const empId = emp?.item?.id; check("tạo nhân viên", !!empId, JSON.stringify(emp)); if (!empId) return finish();
  check("contract_type lưu đúng", emp.item.contract_type === "resident_3m");

  // Lưới TK ngân hàng 2 dòng
  await api("PUT", `/api/parties/${empId}/bank-accounts`, { ...ctx, body: { items: [
    { account_number: "111222333", bank_id: null, branch: "CN Q1", province: "TP.HCM" },
    { account_number: "999888777", bank_id: null, branch: "CN Q3", province: "TP.HCM" },
  ] } });
  const banks = dataOf(await api("GET", `/api/parties/${empId}/bank-accounts`, ctx))?.items ?? [];
  check("lưới TK ngân hàng lưu 2 dòng", banks.length === 2, `len=${banks.length}`);
  check("dòng 1 đúng số TK", banks[0]?.account_number === "111222333");

  // Sync dòng đầu lên parties.bank_account
  const reload = dataOf(await api("GET", `/api/parties/${empId}`, ctx))?.item;
  check("parties.bank_account sync = dòng đầu", reload?.bank_account === "111222333", `got=${reload?.bank_account}`);

  // Xóa tất cả → parties.bank_account về null
  await api("PUT", `/api/parties/${empId}/bank-accounts`, { ...ctx, body: { items: [] } });
  const reload2 = dataOf(await api("GET", `/api/parties/${empId}`, ctx))?.item;
  check("Xóa tất cả → bank_account null + 0 dòng", reload2?.bank_account == null && (dataOf(await api("GET", `/api/parties/${empId}/bank-accounts`, ctx))?.items ?? []).length === 0);

  // Dependents vẫn hoạt động (có document_type/number)
  await api("PUT", `/api/parties/${empId}/dependents`, { ...ctx, body: { items: [
    { full_name: "Con A", relationship: "Con", document_type: "birth_cert", document_number: "GKS-001", deduction_from: "2026-01" },
  ] } });
  const deps = dataOf(await api("GET", `/api/parties/${empId}/dependents`, ctx))?.items ?? [];
  check("dependents lưu kèm loại/số giấy tờ", deps.length === 1 && deps[0].document_type === "birth_cert" && deps[0].document_number === "GKS-001");

  await api("DELETE", `/api/parties/${empId}`, ctx); // cleanup
  finish();
}
function finish() { console.log(out.join("\n")); console.log(`\n  ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
