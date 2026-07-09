/**
 * SMOKE — Nộp bảo hiểm + Khấu trừ TNCN 05/KK (doc 55 §5/§6). GET /tax/tncn/withholding
 * (05/KK tháng) tự nhất quán; nộp bảo hiểm qua /tax/payment (Nợ 3383/Có 112).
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
  await ensure("3383", "BHXH phải nộp", "Liability", "credit");
  await ensure("1121", "Tiền gửi ngân hàng", "Asset", "debit");
  accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const acc3383 = byPrefix("3383"), acc112 = byPrefix("112") || byPrefix("1121");
  check("có 3383 + 112", !!acc3383 && !!acc112);

  // 05/KK-TNCN tháng — tự nhất quán.
  const kk = dataOf(await api("GET", "/api/tax/tncn/withholding?year=2026&month=6", ctx));
  check("05/KK có đủ trường", kk && ["tax_withheld", "tax_paid", "net"].every((k) => k in kk), JSON.stringify(kk));
  check("net = khấu trừ − đã nộp", kk?.net === kk?.tax_withheld - kk?.tax_paid);

  // Nộp bảo hiểm qua /tax/payment: Nợ 3383 / Có 112 = 2.150.000.
  const pay = dataOf(await api("POST", "/api/tax/payment", { ...ctx, body: { tax_account_id: acc3383.id, source_account_id: acc112.id, amount: 2150000, posting_date: "2026-06-30", note: "Nộp BHXH tháng 6" } }));
  check("nộp bảo hiểm sinh chứng từ ghi sổ (Nợ338/Có112)", pay?.voucher?.status === "posted" && pay?.amount === 2150000, JSON.stringify(pay?.voucher?.status));

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
