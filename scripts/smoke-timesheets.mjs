/**
 * SMOKE — Chấm công (doc 49 §8): danh mục Ký hiệu chấm công + bảng chấm công tháng
 * → tổng công. Seed 7 ký hiệu → chấm 1 NV (20×"+" + 2×"H" + "P" + "KL") → tổng công
 * = 20 + 1 + 1 + 0 = 22 → tổng hợp.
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

  // Seed ký hiệu chấm công.
  const seed = dataOf(await api("POST", "/api/timesheet-symbols/seed-defaults", ctx));
  check("seed ký hiệu chấm công", (seed?.seeded ?? 0) >= 0);
  const syms = dataOf(await api("GET", "/api/timesheet-symbols", ctx))?.items ?? [];
  check("có ký hiệu '+' pay_rate 100%", syms.some((s) => s.code === "+" && Number(s.pay_rate) === 10000), `got ${syms.length}`);
  const seed2 = dataOf(await api("POST", "/api/timesheet-symbols/seed-defaults", ctx));
  check("seed idempotent", seed2?.skipped === true || seed2?.seeded === 0);

  // Nhân viên.
  const suffix = Date.now().toString().slice(-6);
  const emp = dataOf(await api("POST", "/api/parties", { ...ctx, body: { party_type: "employee", code: "NV" + suffix, name: "Lê Văn Công" } }))?.item;
  check("tạo nhân viên", !!emp?.id); if (!emp?.id) return finish();

  // Chấm công tháng 6/2026: 20×"+" + 2×"H" + "P" + "KL" = 22 công.
  const days = [...Array(20).fill("+"), "H", "H", "P", "KL"];
  const put = dataOf(await api("PUT", "/api/timesheets", { ...ctx, body: { year: 2026, month: 6, rows: [{ employee_id: emp.id, days }] } }));
  check("lưu chấm công", put?.saved === 1, JSON.stringify(put));

  const list = dataOf(await api("GET", "/api/timesheets?year=2026&month=6", ctx))?.items ?? [];
  const row = list.find((r) => r.employee_id === emp.id);
  check("bảng chấm công có NV vừa chấm", !!row);
  check("tổng công = 22 (20 + 2×0.5 + 1 + 0)", row?.work_days === 22, `got ${row?.work_days}`);
  check("lưu đủ 24 ngày ký hiệu", (row?.days?.length ?? 0) === 24);

  // Tổng hợp chấm công.
  const summary = dataOf(await api("GET", "/api/timesheets/summary?year=2026&month=6", ctx));
  check("tổng hợp công gồm NV (>=22)", (summary?.total_work_days ?? 0) >= 22, JSON.stringify(summary?.total_work_days));

  // Sửa lại: thêm 1 ngày "+" → 23 công.
  const days2 = [...days, "+"];
  await api("PUT", "/api/timesheets", { ...ctx, body: { year: 2026, month: 6, rows: [{ employee_id: emp.id, days: days2 }] } });
  const list2 = dataOf(await api("GET", "/api/timesheets?year=2026&month=6", ctx))?.items ?? [];
  check("sửa chấm công → tổng công 23", list2.find((r) => r.employee_id === emp.id)?.work_days === 23);

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
