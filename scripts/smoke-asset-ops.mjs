/**
 * SMOKE — TSCĐ nghiệp vụ mở rộng (doc 49 §7): Điều chuyển bộ phận · Đánh giá lại
 * (211↔412) · Kiểm kê. Ghi tăng TSCĐ 12tr/12th → điều chuyển → đánh giá lại +3tr rồi
 * −1tr → kiểm kê → đối chiếu cost/revalued_amount/lịch sử sự kiện.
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
  await ensureAcc("2111", "Nhà cửa vật kiến trúc", "Asset", "debit");
  await ensureAcc("2141", "Hao mòn TSCĐ hữu hình", "Asset", "credit");
  await ensureAcc("412", "Chênh lệch đánh giá lại tài sản", "Equity", "credit");
  accs = dataOf(await api("GET", "/api/accounts", ctx))?.items ?? [];
  const exp = byPrefix("642") || byPrefix("627") || byPrefix("6");
  const src = byPrefix("111") || byPrefix("112") || byPrefix("331");
  const acc412 = byPrefix("412");
  check("có TK 211/214/412 + chi phí + nguồn", !!byPrefix("211") && !!byPrefix("214") && !!acc412 && !!exp && !!src);

  const suffix = Date.now().toString().slice(-6);
  const dept = dataOf(await api("POST", "/api/departments", { ...ctx, body: { code: "BP" + suffix, name: "Phòng Kỹ thuật" } }))?.item;
  check("tạo bộ phận", !!dept?.id);

  // Ghi tăng TSCĐ 12tr / 12 tháng.
  const asset = dataOf(await api("POST", "/api/assets", { ...ctx, body: { name: "Máy CNC", cost: 12000000, useful_life_months: 12, start_date: "2026-01-01", expense_account_id: exp.id, source_account_id: src.id } }))?.item;
  check("ghi tăng TSCĐ cost 12tr", asset?.cost === 12000000); if (!asset?.id) return finish();

  // Điều chuyển bộ phận.
  const tr = dataOf(await api("POST", `/api/assets/${asset.id}/transfer`, { ...ctx, body: { department_id: dept.id, event_date: "2026-02-01", note: "Chuyển sang Kỹ thuật" } }));
  check("điều chuyển: department_id cập nhật", tr?.item?.department_id === dept.id, JSON.stringify(tr?.item?.department_id));
  const trDup = await api("POST", `/api/assets/${asset.id}/transfer`, { ...ctx, body: { department_id: dept.id } });
  check("điều chuyển cùng bộ phận bị chặn", trDup.status === 422);

  // Đánh giá lại tăng +3tr → cost 15tr, GL Nợ 211/Có 412.
  const rv1 = dataOf(await api("POST", `/api/assets/${asset.id}/revalue`, { ...ctx, body: { new_cost: 15000000, revaluation_account_id: acc412.id, posting_date: "2026-03-01", note: "Tăng giá" } }));
  check("đánh giá lại tăng: delta +3tr, cost 15tr", rv1?.delta === 3000000 && rv1?.item?.cost === 15000000, JSON.stringify(rv1?.delta));
  check("đánh giá lại tăng sinh voucher", !!rv1?.voucher?.id);

  // Đánh giá lại giảm −1tr → cost 14tr, revalued_amount = 2tr.
  const rv2 = dataOf(await api("POST", `/api/assets/${asset.id}/revalue`, { ...ctx, body: { new_cost: 14000000, revaluation_account_id: acc412.id, posting_date: "2026-04-01" } }));
  check("đánh giá lại giảm: cost 14tr", rv2?.item?.cost === 14000000);
  check("revalued_amount lũy kế = +2tr", Number(rv2?.item?.revalued_amount) === 2000000, `${rv2?.item?.revalued_amount}`);

  // Đánh giá lại không đổi → chặn.
  const rvSame = await api("POST", `/api/assets/${asset.id}/revalue`, { ...ctx, body: { new_cost: 14000000, revaluation_account_id: acc412.id, posting_date: "2026-04-02" } });
  check("đánh giá lại bằng giá cũ bị chặn", rvSame.status === 422);

  // Kiểm kê.
  const st = await api("POST", `/api/assets/${asset.id}/stocktake`, { ...ctx, body: { event_date: "2026-05-01", found: true, note: "Còn nguyên" } });
  check("kiểm kê OK", st.status === 200);

  // Lịch sử sự kiện: transfer + 2 revalue + stocktake = 4.
  const detail = dataOf(await api("GET", `/api/assets/${asset.id}`, ctx));
  const events = detail?.events ?? [];
  check("lịch sử có 4 sự kiện", events.length === 4, `got ${events.length}`);
  check("có sự kiện transfer + revalue + stocktake", ["transfer", "revalue", "stocktake"].every((t) => events.some((e) => e.event_type === t)));

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
