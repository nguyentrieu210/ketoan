/**
 * SMOKE — CCDC/242 nghiệp vụ mở rộng (doc 54): Điều chuyển bộ phận · Điều chỉnh số kỳ ·
 * Kiểm kê. Ghi nhận CCDC 12tr/12 kỳ → phân bổ 1 kỳ → điều chuyển → điều chỉnh 12→24 kỳ →
 * kiểm kê → đối chiếu lịch sử 3 sự kiện. Không GL ở 3 nghiệp vụ này.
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
  await ensure("242", "Chi phí trả trước", "Asset", "debit");
  await ensure("642", "Chi phí quản lý DN", "Expense", "debit");
  await ensure("153", "Công cụ dụng cụ", "Asset", "debit");
  accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const acc242 = byPrefix("242"), acc642 = byPrefix("642"), acc153 = byPrefix("153");
  const acc642b = accs.find((a) => String(a.account_number ?? "").startsWith("641") && a.is_group === 0) || acc642;
  check("có 242/642/153", !!acc242 && !!acc642 && !!acc153);

  const suffix = Date.now().toString().slice(-6);
  const dept = dataOf(await api("POST", "/api/departments", { ...ctx, body: { code: "BP" + suffix, name: "Phòng KD" } }))?.item;

  // Ghi nhận CCDC 12tr / 12 kỳ.
  const p = dataOf(await api("POST", "/api/prepaid", { ...ctx, body: { type: "ccdc", name: "Máy in", total_amount: 12000000, allocation_months: 12, start_date: "2026-01-01", asset_account_id: acc242.id, expense_account_id: acc642.id, source_account_id: acc153.id } }))?.item;
  check("ghi nhận CCDC 12tr/12 kỳ", p?.allocation_months === 12); if (!p?.id) return finish();
  await api("POST", `/api/prepaid/${p.id}/allocate`, { ...ctx, body: {} }); // phân bổ kỳ 1

  // Điều chuyển bộ phận + đổi TK chi phí.
  const tr = dataOf(await api("POST", `/api/prepaid/${p.id}/transfer`, { ...ctx, body: { department_id: dept.id, expense_account_id: acc642b.id, event_date: "2026-02-01", note: "Chuyển KD" } }));
  check("điều chuyển: department_id cập nhật", tr?.item?.department_id === dept.id);
  check("điều chuyển: đổi TK chi phí phân bổ", tr?.item?.expense_account_id === acc642b.id);

  // Điều chỉnh 12 → 24 kỳ.
  const adj = dataOf(await api("POST", `/api/prepaid/${p.id}/adjust`, { ...ctx, body: { allocation_months: 24, event_date: "2026-02-15" } }));
  check("điều chỉnh: 24 kỳ", adj?.item?.allocation_months === 24, `${adj?.item?.allocation_months}`);
  const adjSame = await api("POST", `/api/prepaid/${p.id}/adjust`, { ...ctx, body: { allocation_months: 24 } });
  check("điều chỉnh cùng số kỳ bị chặn", adjSame.status === 422);

  // Kiểm kê.
  const st = await api("POST", `/api/prepaid/${p.id}/stocktake`, { ...ctx, body: { event_date: "2026-03-01", found: true, note: "Còn dùng tốt" } });
  check("kiểm kê OK", st.status === 200);

  // Lịch sử 3 sự kiện.
  const detail = dataOf(await api("GET", `/api/prepaid/${p.id}`, ctx));
  const events = detail?.events ?? [];
  check("lịch sử có 3 sự kiện (transfer/adjust/stocktake)", events.length === 3 && ["transfer", "adjust", "stocktake"].every((t) => events.some((e) => e.event_type === t)), `got ${events.length}`);

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
