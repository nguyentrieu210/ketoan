/**
 * SMOKE — Thuế mở rộng (doc 49 §9): 03/TNDN quyết toán + hạch toán · 05/QTT-TNCN ·
 * Giấy nộp tiền. Kiểm tính nhất quán tờ khai (CIT = max(0, lãi×20%)) + provision/payment
 * sinh chứng từ ghi sổ cân đối.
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
  async function ensureAcc(number, name, root_type, nature) {
    if (byPrefix(number)) return;
    await api("POST", "/api/accounts", { ...ctx, body: { account_code: number, account_number: number, account_name: name, root_type, nature, is_group: false } });
  }
  await ensureAcc("8211", "Chi phí thuế TNDN hiện hành", "Expense", "debit");
  await ensureAcc("3334", "Thuế thu nhập doanh nghiệp", "Liability", "credit");
  await ensureAcc("3335", "Thuế thu nhập cá nhân", "Liability", "credit");
  accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const acc8211 = byPrefix("8211"), acc3334 = byPrefix("3334"), acc3331 = byPrefix("3331"), acc111 = byPrefix("111") || byPrefix("112");
  check("có 8211/3334/3331 + tiền", !!acc8211 && !!acc3334 && !!acc3331 && !!acc111);

  // 03/TNDN — tờ khai tự nhất quán.
  const decl = dataOf(await api("GET", "/api/tax/tndn/declaration?year=2026", ctx));
  check("tờ khai TNDN có đủ trường", decl && ["revenue", "expense", "accounting_profit", "tax_rate", "cit_payable"].every((k) => k in decl), JSON.stringify(decl));
  check("thuế suất mặc định 20% (2000bp)", decl?.tax_rate === 2000);
  const expectCit = decl?.accounting_profit > 0 ? Math.round((decl.accounting_profit * 2000) / 10000) : 0;
  check("CIT = max(0, lãi×20%) nhất quán", decl?.cit_payable === expectCit, `got ${decl?.cit_payable} expect ${expectCit}`);
  check("lãi = doanh thu − chi phí", decl?.accounting_profit === decl?.revenue - decl?.expense);
  const decl15 = dataOf(await api("GET", "/api/tax/tndn/declaration?year=2026&rate=1500", ctx));
  check("đổi thuế suất 15% được", decl15?.tax_rate === 1500);

  // TNDN provision với amount cố định → Nợ 8211 / Có 3334.
  const prov = dataOf(await api("POST", "/api/tax/tndn/provision", { ...ctx, body: { year: 2026, amount: 1000000, posting_date: "2026-12-31", cit_account_id: acc8211.id, payable_account_id: acc3334.id } }));
  check("hạch toán TNDN sinh chứng từ ghi sổ", prov?.voucher?.status === "posted" && prov?.cit_payable === 1000000, JSON.stringify(prov?.voucher?.status));

  // 05/QTT-TNCN.
  const fin = dataOf(await api("GET", "/api/tax/tncn/finalization?year=2026", ctx));
  check("quyết toán TNCN có đủ trường", fin && ["tax_withheld", "tax_paid", "tax_payable"].every((k) => k in fin));
  check("TNCN phải nộp = khấu trừ − đã nộp", fin?.tax_payable === fin?.tax_withheld - fin?.tax_paid);

  // Giấy nộp tiền: nộp 3331 từ 111 = 500k.
  const pay = dataOf(await api("POST", "/api/tax/payment", { ...ctx, body: { tax_account_id: acc3331.id, source_account_id: acc111.id, amount: 500000, posting_date: "2026-12-31", note: "Nộp thuế GTGT tháng 12" } }));
  check("giấy nộp tiền sinh chứng từ ghi sổ", pay?.voucher?.status === "posted" && pay?.amount === 500000);

  // Giấy nộp tiền âm/0 bị chặn.
  const payBad = await api("POST", "/api/tax/payment", { ...ctx, body: { tax_account_id: acc3331.id, source_account_id: acc111.id, amount: 0, posting_date: "2026-12-31" } });
  check("nộp tiền số tiền ≤ 0 bị chặn", payBad.status === 400 || payBad.status === 422);

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
