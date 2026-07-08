/**
 * SMOKE TEST — Module Hóa đơn bán/mua + Thuế GTGT (chạy trên worker dev local).
 * Kịch bản: setup → login → KH/NCC → HĐ bán (10tr+10%) + HĐ mua (6tr+10%) → ghi sổ
 * → tờ khai 01/GTGT (đầu ra 1tr, đầu vào 600k, phải nộp 400k) → kết chuyển thuế (600k).
 *
 * Dùng assertion DELTA cho tờ khai → chạy lại nhiều lần vẫn đúng.
 * Chạy: node scripts/smoke-invoices.mjs   (KETOAN_URL mặc định http://127.0.0.1:8792)
 */
const BASE = process.env.KETOAN_URL ?? "http://127.0.0.1:8792";
let pass = 0, fail = 0;
const results = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; results.push(`  \x1b[32m✓\x1b[0m ${name}`); }
  else { fail++; results.push(`  \x1b[31m✗ ${name}\x1b[0m ${extra}`); }
}

async function api(method, path, { token, companyId, body } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (companyId) headers["x-company-id"] = companyId;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}
const dataOf = (r) => (r.json && r.json.ok ? r.json.data : null);

async function main() {
  // 1) Setup (local: không cần SETUP_TOKEN) — idempotent.
  await api("POST", "/api/setup");

  // 2) Login owner.
  const login = await api("POST", "/api/auth/login", { body: { email: "owner@ketoan.local", password: "KeToan@123" } });
  const token = dataOf(login)?.token;
  check("login owner", !!token, `HTTP ${login.status}`);
  if (!token) return finish();

  // 3) Company đang làm việc.
  const companies = dataOf(await api("GET", "/api/companies", { token }));
  const companyId = companies?.items?.[0]?.id ?? companies?.[0]?.id;
  check("có company", !!companyId);
  if (!companyId) return finish();
  const ctx = { token, companyId };

  // 4) Map account_number → id.
  const accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const byNo = Object.fromEntries(accs.map((a) => [a.account_number, a.id]));
  const rev = byNo["511"], exp = byNo["642"];
  check("có TK 511 (doanh thu) + 642 (chi phí)", !!rev && !!exp);
  check("có TK 131/331/3331/133", !!byNo["131"] && !!byNo["331"] && !!byNo["3331"] && !!byNo["133"]);
  if (!rev || !exp) return finish();

  // 5) Đối tượng KH + NCC (idempotent theo code).
  async function ensureParty(party_type, code, name, tax_code) {
    const list = dataOf(await api("GET", `/api/parties?party_type=${party_type}&q=${code}`, ctx))?.items ?? [];
    const found = list.find((p) => p.code === code);
    if (found) return found.id;
    const created = dataOf(await api("POST", "/api/parties", { ...ctx, body: { party_type, code, name, tax_code } }));
    return created?.item?.id;
  }
  const customerId = await ensureParty("customer", "SMOKE-KH", "Khách smoke", "0101234567");
  const supplierId = await ensureParty("supplier", "SMOKE-NCC", "NCC smoke", "0209876543");
  check("tạo/lấy KH + NCC", !!customerId && !!supplierId);
  if (!customerId || !supplierId) return finish();

  // 6) Snapshot tờ khai TRƯỚC.
  const range = "from=2026-01-01&to=2026-12-31";
  const decl0 = dataOf(await api("GET", `/api/tax/gtgt/declaration?${range}`, ctx));
  check("tờ khai GET được", !!decl0, JSON.stringify(decl0));

  // 7) Hóa đơn BÁN: 10.000.000 + VAT 10% = 11.000.000.
  const si = dataOf(await api("POST", "/api/invoices", {
    ...ctx,
    body: {
      direction: "sales", posting_date: "2026-03-15", party_id: customerId,
      invoice_symbol: "1C26TAA", invoice_number: "0000123", invoice_date: "2026-03-15",
      description: "Bán dịch vụ smoke",
      lines: [{ account_id: rev, description: "Dịch vụ tư vấn", amount: 10000000, tax_rate: 10 }],
    },
  }));
  check("tạo HĐ bán (nháp)", si?.item?.status === "draft" && si.item.total_amount === 11000000, JSON.stringify(si?.item));
  const siPost = dataOf(await api("POST", `/api/invoices/${si.item.id}/post`, ctx));
  check("ghi sổ HĐ bán", siPost?.item?.status === "posted" && !!siPost.item.invoice_no, JSON.stringify(siPost?.item));
  check("HĐ bán sinh chứng từ SI cân Nợ=Có 11tr",
    siPost?.voucher?.voucher_type === "SI" && siPost.voucher.total_debit === 11000000 && siPost.voucher.total_credit === 11000000,
    JSON.stringify(siPost?.voucher));

  // 8) Hóa đơn MUA: 6.000.000 + VAT 10% = 6.600.000.
  const pi = dataOf(await api("POST", "/api/invoices", {
    ...ctx,
    body: {
      direction: "purchase", posting_date: "2026-03-20", party_id: supplierId,
      invoice_symbol: "1C26TBB", invoice_number: "0000456", invoice_date: "2026-03-20",
      description: "Mua chi phí smoke",
      lines: [{ account_id: exp, description: "Chi phí văn phòng", amount: 6000000, tax_rate: 10 }],
    },
  }));
  check("tạo HĐ mua (nháp)", pi?.item?.status === "draft" && pi.item.total_amount === 6600000, JSON.stringify(pi?.item));
  const piPost = dataOf(await api("POST", `/api/invoices/${pi.item.id}/post`, ctx));
  check("ghi sổ HĐ mua (PI cân 6,6tr)",
    piPost?.item?.status === "posted" && piPost?.voucher?.total_debit === 6600000, JSON.stringify(piPost?.voucher));

  // 9) Tờ khai SAU — kiểm delta.
  const decl1 = dataOf(await api("GET", `/api/tax/gtgt/declaration?${range}`, ctx));
  const dOut = decl1.output.vat - decl0.output.vat;
  const dIn = decl1.input.vat - decl0.input.vat;
  check("thuế đầu ra tăng đúng 1.000.000", dOut === 1000000, `Δ=${dOut}`);
  check("thuế đầu vào tăng đúng 600.000", dIn === 600000, `Δ=${dIn}`);

  // 10) Bảng kê.
  const sl = dataOf(await api("GET", `/api/tax/gtgt/sales-list?${range}`, ctx));
  const pl = dataOf(await api("GET", `/api/tax/gtgt/purchase-list?${range}`, ctx));
  check("bảng kê bán ra có HĐ vừa lập", sl?.items?.some((r) => r.invoice_number === "0000123"));
  check("bảng kê mua vào có HĐ vừa lập", pl?.items?.some((r) => r.invoice_number === "0000456"));

  // 11) Kết chuyển thuế GTGT.
  const settle = dataOf(await api("POST", "/api/tax/gtgt/settle", { ...ctx, body: { to: "2026-12-31" } }));
  check("kết chuyển thuế = min(đầu ra, đầu vào) > 0",
    settle && settle.settled_amount === Math.min(settle.output_vat, settle.input_vat) && settle.settled_amount > 0,
    JSON.stringify(settle));
  check("kết chuyển sinh chứng từ JV đã ghi sổ", settle?.voucher?.status === "posted" && settle.voucher.voucher_type === "JV");

  // 12) Hủy HĐ bán → chứng từ đảo.
  const cancel = dataOf(await api("POST", `/api/invoices/${si.item.id}/cancel`, { ...ctx, body: { cancel_reason: "smoke test" } }));
  check("hủy HĐ bán (bút toán đảo)", cancel?.item?.status === "cancelled", JSON.stringify(cancel?.item));

  finish();
}

function finish() {
  console.log("\n" + results.join("\n"));
  console.log(`\n\x1b[1mKẾT QUẢ: ${pass} PASS / ${fail} FAIL\x1b[0m\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Smoke crash:", e); process.exit(1); });
