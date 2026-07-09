/**
 * SMOKE — VTHH §4D (doc 48, migration 0028): ĐVT chuyển đổi có Phép tính nhân/chia
 * + 5 trường mở rộng item. setup→login→tạo item goods với 2 dòng uom (multiply+divide)
 * + ext_* → đọc lại /inventory/items/:id đối chiếu.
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

  const body = {
    name: "Bia lon 330ml", code: "VTX" + Date.now().toString().slice(-6), unit: "lon", item_type: "goods",
    uom_conversions: [
      { unit: "thùng", ratio: 24, operation: "multiply" },
      { unit: "chai", ratio: 2, operation: "divide" },
    ],
    ext_label_1: "Xuất xứ NCC", ext_value_1: "Sabeco",
    ext_label_5: "Mã vạch", ext_value_5: "8935001800011",
  };
  const created = dataOf(await api("POST", "/api/inventory/items", { ...ctx, body }));
  const id = created?.item?.id ?? created?.id;
  check("tạo item + uom + ext", !!id, JSON.stringify(created)?.slice(0, 120));
  if (!id) return finish();

  const got = dataOf(await api("GET", `/api/inventory/items/${id}`, ctx));
  const convs = got?.uom_conversions ?? [];
  check("đọc lại 2 dòng ĐVT chuyển đổi", convs.length === 2, `got ${convs.length}`);
  const mul = convs.find((u) => u.unit === "thùng"); const div = convs.find((u) => u.unit === "chai");
  check("dòng 'thùng' operation=multiply, ratio=24", mul?.operation === "multiply" && Number(mul?.ratio) === 24, JSON.stringify(mul));
  check("dòng 'chai' operation=divide, ratio=2", div?.operation === "divide" && Number(div?.ratio) === 2, JSON.stringify(div));
  check("ext_1 = Sabeco", got?.item?.ext_value_1 === "Sabeco", got?.item?.ext_value_1);
  check("ext_5 = mã vạch", got?.item?.ext_value_5 === "8935001800011");

  // Update: đổi operation dòng thùng sang divide, giữ ext.
  await api("PUT", `/api/inventory/items/${id}`, { ...ctx, body: { uom_conversions: [{ unit: "thùng", ratio: 24, operation: "divide" }] } });
  const got2 = dataOf(await api("GET", `/api/inventory/items/${id}`, ctx));
  check("update uom giữ operation=divide", (got2?.uom_conversions ?? [])[0]?.operation === "divide");
  check("update uom không mất ext_5", got2?.item?.ext_value_5 === "8935001800011");

  finish();
}
function finish() { console.log("\n" + results.join("\n") + `\n\n  ${pass} pass, ${fail} fail\n`); process.exit(fail ? 1 : 0); }
main().catch((e) => { console.error(e); process.exit(1); });
