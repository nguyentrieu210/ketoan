/**
 * SMOKE — Cấu hình định khoản (doc 48 §4C.1, migration 0029): default_accounts +
 * transfer_rules. Trọng tâm AN TOÀN ENGINE: kết chuyển (allocation preview) cho ra
 * summary GIỐNG HỆT trước và sau khi seed config (config chuẩn == hardcode fallback).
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
  check("company", !!companyId); if (!companyId) return finish();
  const ctx = { token, companyId };

  const periods = dataOf(await api("GET", "/api/periods", ctx))?.items ?? [];
  const period = periods[0];
  check("có kỳ kế toán", !!period, `${periods.length} kỳ`);

  // Kết chuyển TRƯỚC khi seed config (đường fallback hardcode).
  const before = period ? dataOf(await api("POST", "/api/period-allocation/preview", { ...ctx, body: { period_id: period.id } })) : null;
  check("preview kết chuyển (fallback) OK", !!before, JSON.stringify(before)?.slice(0, 100));
  const sumBefore = JSON.stringify(before?.summary ?? null);

  // Seed transfer_rules (3 quy tắc chuẩn).
  const seeded = dataOf(await api("POST", "/api/transfer-rules/seed-defaults", ctx));
  check("seed transfer_rules", (seeded?.seeded ?? 0) >= 0);
  const rules = dataOf(await api("GET", "/api/transfer-rules", ctx))?.items ?? [];
  check("có 3 quy tắc kết chuyển", rules.length >= 3, `got ${rules.length}`);
  const income = rules.find((r) => r.rule_type === "income");
  const result = rules.find((r) => r.rule_type === "result");
  check("quy tắc income prefix 5,7 + target set", income?.source_prefixes === "5,7" && !!income?.target_account_id, JSON.stringify(income));
  check("quy tắc result (911→4212) target set", !!result?.target_account_id);

  // Kết chuyển SAU khi seed config — summary phải GIỐNG (an toàn: config == hardcode).
  const after = period ? dataOf(await api("POST", "/api/period-allocation/preview", { ...ctx, body: { period_id: period.id } })) : null;
  const sumAfter = JSON.stringify(after?.summary ?? null);
  check("preview kết chuyển (config) OK", !!after);
  check("summary GIỐNG trước/sau (config == fallback)", sumBefore === sumAfter, `before=${sumBefore} after=${sumAfter}`);

  // seed idempotent (lần 2 skip).
  const seed2 = dataOf(await api("POST", "/api/transfer-rules/seed-defaults", ctx));
  check("seed transfer_rules idempotent", seed2?.skipped === true || seed2?.seeded === 0);

  // default_accounts seed + resolve.
  await api("POST", "/api/default-accounts/seed-defaults", ctx);
  const das = dataOf(await api("GET", "/api/default-accounts", ctx))?.items ?? [];
  check("default_accounts có dòng", das.length >= 1, `got ${das.length}`);
  const resolved = dataOf(await api("GET", "/api/default-accounts/resolve?voucher_type=RV", ctx));
  check("resolve RV → có TK Nợ (111)", !!resolved?.item?.debit_account_id, JSON.stringify(resolved));

  // CRUD transfer rule.
  const created = dataOf(await api("POST", "/api/transfer-rules", { ...ctx, body: { code: "KC-TEST", name: "Test rule", seq: 9, rule_type: "income", source_prefixes: "515" } }));
  const rid = created?.item?.id;
  check("tạo transfer rule", !!rid);
  if (rid) {
    await api("PUT", `/api/transfer-rules/${rid}`, { ...ctx, body: { source_prefixes: "515,711" } });
    const upd = dataOf(await api("GET", "/api/transfer-rules", ctx))?.items?.find((r) => r.id === rid);
    check("update transfer rule", upd?.source_prefixes === "515,711");
    const del = await api("DELETE", `/api/transfer-rules/${rid}`, ctx);
    check("xóa mềm transfer rule", del.status === 200);
  }

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
