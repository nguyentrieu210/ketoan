/** SMOKE Khối 3 — Tài khoản: nature + đa ngôn ngữ + 11 cờ theo dõi + diễn giải (create + update). */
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

  const code = "SMK-TK-" + Date.now().toString().slice(-5);
  const created = dataOf(await api("POST", "/api/accounts", { ...ctx, body: {
    account_code: code, account_number: code, account_name: "TK smoke chi tiết", root_type: "Asset", account_type: "asset", is_group: false,
    nature: "dual", description: "Diễn giải smoke", is_foreign_currency: 1,
    english_name: "Smoke account", chinese_name: "测试", korean_name: "테스트",
    track_party: 1, track_cost_center: 1, track_project: 1,
  } }));
  const id = created?.item?.id;
  check("tạo TK có chi tiết", !!id, JSON.stringify(created?.item)?.slice(0, 200)); if (!id) return finish();
  check("nature=dual (Lưỡng tính)", created.item.nature === "dual");
  check("hạch toán ngoại tệ = 1", Number(created.item.is_foreign_currency) === 1);
  check("tên đa ngôn ngữ lưu đúng", created.item.english_name === "Smoke account" && created.item.chinese_name === "测试" && created.item.korean_name === "테스트");
  check("cờ theo dõi lưu đúng (party/cost_center/project=1, khác=0)", Number(created.item.track_party) === 1 && Number(created.item.track_cost_center) === 1 && Number(created.item.track_project) === 1 && Number(created.item.track_dept) === 0);
  check("diễn giải lưu đúng", created.item.description === "Diễn giải smoke");

  // PUT: đổi nature sang credit + bật track_dept + tắt track_party.
  await api("PUT", `/api/accounts/${id}`, { ...ctx, body: { nature: "credit", track_dept: 1, track_party: 0, description: "Sửa diễn giải" } });
  const after = dataOf(await api("GET", `/api/accounts/${id}`, ctx))?.item;
  check("PUT đổi nature=credit + track_dept=1 + track_party=0", after?.nature === "credit" && Number(after?.track_dept) === 1 && Number(after?.track_party) === 0);
  check("PUT giữ nguyên cờ chưa đụng (track_cost_center=1)", Number(after?.track_cost_center) === 1);
  check("PUT đổi diễn giải", after?.description === "Sửa diễn giải");

  // list trả nature + english_name.
  const listItem = (dataOf(await api("GET", `/api/accounts?q=${code}`, ctx))?.items ?? []).find((x) => x.id === id);
  check("list trả nature + english_name", listItem?.nature === "credit" && listItem?.english_name === "Smoke account");
  finish();
}
function finish() { console.log(out.join("\n")); console.log(`\n  ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
