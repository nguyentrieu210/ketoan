import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

/* ============================================================================
 * Tài khoản ngân hàng — bespoke (2 dropdown FK động: Ngân hàng /banks + TK 112x
 * /accounts — SimpleLookupPage chỉ có select tĩnh). GET/POST/PUT/DELETE
 * /bank-accounts (factory lib/simpleLookup.ts). Catalog độc lập, KHÔNG đổi cách
 * BankPage tính số dư (BankPage vẫn suy từ GL 112).
 * ========================================================================== */

type Bank = { id: string; code: string; name: string };
type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };
type Currency = { id: string; code: string; name: string };
type BankAccount = { id: string; code: string; name: string; bank_id: string | null; branch: string | null; account_holder: string | null; currency: string; gl_account_id: string | null; is_default: number; province: string | null; status: string; note: string | null };

const th: CSSProperties = { position: "sticky", top: 0, background: "var(--tk-surface2)", padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
const td: CSSProperties = { padding: "9px 12px", borderBottom: "1px solid var(--tk-border)" };

export default function BankAccountsPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);
  const canCreate = can(perms, "Voucher", "create");
  const canUpdate = can(perms, "Voucher", "update");
  const canDelete = can(perms, "Voucher", "delete");

  const [form, setForm] = useState<{ mode: "create" | "edit"; row: BankAccount | null } | null>(null);

  const listQuery = useQuery({
    queryKey: ["bank-accounts", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: BankAccount[] }>("/bank-accounts", { limit: 500 }),
  });
  const banksQuery = useQuery({
    queryKey: ["banks", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: Bank[] }>("/banks", { limit: 500 }),
  });
  const items = listQuery.data?.items ?? [];
  const bankMap = new Map((banksQuery.data?.items ?? []).map((b) => [b.id, b]));

  async function del(row: BankAccount) {
    if (!confirm(`Xóa tài khoản ngân hàng "${row.code}"?`)) return;
    try { await api.del(`/bank-accounts/${row.id}`); toast.success("Đã xóa."); void qc.invalidateQueries({ queryKey: ["bank-accounts"] }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Không xóa được."); }
  }

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", padding: "18px 24px 40px", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button onClick={() => nav("/danh-muc")} style={{ display: "grid", placeItems: "center", width: 28, height: 28, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer" }}>
            <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 4l-6 6 6 6" /></svg>
          </button>
          <nav style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "12.5px", color: "var(--tk-faint)" }}>
            <span onClick={() => nav("/danh-muc")} style={{ color: "var(--tk-muted)", cursor: "pointer" }}>Danh mục</span><span>/</span>
            <span style={{ color: "var(--tk-text)", fontWeight: 600 }}>Tài khoản ngân hàng</span>
          </nav>
          <div style={{ flex: 1 }} />
          {canCreate && (
            <button onClick={() => setForm({ mode: "create", row: null })} style={{ height: 32, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Thêm tài khoản</button>
          )}
        </div>

        <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", minWidth: 860, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={{ ...th, width: 150 }}>Số tài khoản</th><th style={th}>Tên gợi nhớ</th><th style={th}>Ngân hàng</th>
                <th style={th}>Chi nhánh</th><th style={{ ...th, width: 70 }}>Tiền</th><th style={{ ...th, width: 110 }}>Trạng thái</th><th style={{ ...th, width: 70 }} />
              </tr></thead>
              <tbody>
                {listQuery.isLoading && <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {items.length === 0 && !listQuery.isLoading && <tr><td colSpan={7} style={{ padding: 30, textAlign: "center", color: "var(--tk-faint)" }}>Chưa có tài khoản ngân hàng.</td></tr>}
                {items.map((r) => (
                  <tr key={r.id} className="tk-hv2" style={{ cursor: canUpdate ? "pointer" : "default" }} onClick={() => canUpdate && setForm({ mode: "edit", row: r })}>
                    <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums" }}>{r.code}</td>
                    <td style={{ ...td, fontWeight: 500 }}>{r.name}{Number(r.is_default) === 1 && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 600, color: "var(--tk-primary)", background: "var(--tk-primary-soft, rgba(59,130,246,.12))", borderRadius: 4, padding: "1px 5px" }}>mặc định</span>}</td>
                    <td style={{ ...td, color: "var(--tk-muted)" }}>{r.bank_id ? (bankMap.get(r.bank_id)?.name ?? "—") : "—"}</td>
                    <td style={{ ...td, color: "var(--tk-muted)" }}>{r.branch || "—"}</td>
                    <td style={{ ...td, color: "var(--tk-muted)" }}>{r.currency}</td>
                    <td style={td}>
                      <span style={{ display: "inline-flex", alignItems: "center", height: 21, padding: "0 9px", borderRadius: 99, background: r.status === "active" ? "var(--tk-success-soft)" : "var(--tk-gray-soft)", color: r.status === "active" ? "var(--tk-success)" : "var(--tk-muted)", fontSize: 11, fontWeight: 600 }}>{r.status === "active" ? "Đang dùng" : "Ngừng dùng"}</span>
                    </td>
                    <td style={{ ...td, textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                      {canDelete && <button onClick={() => void del(r)} style={{ width: 26, height: 26, border: "none", borderRadius: 6, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Sheet open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        {form && (
          <BankAccountForm
            row={form.row} mode={form.mode} banks={banksQuery.data?.items ?? []}
            onSaved={() => { setForm(null); void qc.invalidateQueries({ queryKey: ["bank-accounts"] }); }}
          />
        )}
      </Sheet>
    </div>
  );
}

function BankAccountForm({ row, mode, banks, onSaved }: { row: BankAccount | null; mode: "create" | "edit"; banks: Bank[]; onSaved: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [code, setCode] = useState(row?.code ?? "");
  const [name, setName] = useState(row?.name ?? "");
  const [bankId, setBankId] = useState(row?.bank_id ?? "");
  const [branch, setBranch] = useState(row?.branch ?? "");
  const [holder, setHolder] = useState(row?.account_holder ?? "");
  const [currency, setCurrency] = useState(row?.currency ?? "VND");
  const [glId, setGlId] = useState(row?.gl_account_id ?? "");
  const [province, setProvince] = useState(row?.province ?? "");
  const [isDefault, setIsDefault] = useState(Number(row?.is_default) === 1);
  const [status, setStatus] = useState(row?.status ?? "active");
  const [busy, setBusy] = useState(false);

  // TK 112x chi tiết (không phải TK tổng hợp) để map metadata sang số dư GL.
  const acctQuery = useQuery({
    queryKey: ["accounts-112", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: Account[] }>("/accounts", { q: "112", limit: 500 }),
  });
  const bankAccounts = (acctQuery.data?.items ?? []).filter(
    (a) => a.is_group === 0 && !a.deleted_at && (a.account_number ?? "").startsWith("112"),
  );
  // Loại tiền từ danh mục currencies (đợt 2) — nếu rỗng vẫn cho gõ/mặc định VND.
  const curQuery = useQuery({
    queryKey: ["currencies", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: Currency[] }>("/currencies", { limit: 500 }),
  });
  const currencies = curQuery.data?.items ?? [];

  const label: CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
  const input: CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

  async function submit() {
    if (!code.trim()) return toast.error("Chưa nhập số tài khoản.");
    if (!name.trim()) return toast.error("Chưa nhập tên gợi nhớ.");
    setBusy(true);
    const payload = {
      code: code.trim(), name: name.trim(), bank_id: bankId || null, branch: branch.trim() || null,
      account_holder: holder.trim() || null, currency: currency.trim() || "VND", gl_account_id: glId || null,
      province: province.trim() || null, is_default: isDefault ? 1 : 0, status,
    };
    try {
      if (mode === "create") await api.post("/bank-accounts", payload); else await api.put(`/bank-accounts/${row!.id}`, payload);
      toast.success(mode === "create" ? "Đã thêm." : "Đã lưu.");
      onSaved();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Không lưu được."); } finally { setBusy(false); }
  }

  return (
    <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-md">
      <div style={{ padding: "18px 20px", borderBottom: "1px solid var(--tk-border)" }}>
        <SheetTitle style={{ fontSize: 16 }}>{mode === "create" ? "Thêm tài khoản ngân hàng" : "Sửa tài khoản ngân hàng"}</SheetTitle>
      </div>
      <div style={{ padding: 20, display: "grid", gap: 12, flex: 1 }}>
        <div><label style={label}>Số tài khoản *</label><input value={code} onChange={(e) => setCode(e.target.value)} style={{ ...input, fontVariantNumeric: "tabular-nums" }} /></div>
        <div><label style={label}>Tên gợi nhớ *</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: VCB - Kinh doanh" style={input} /></div>
        <div><label style={label}>Ngân hàng</label>
          <select value={bankId} onChange={(e) => setBankId(e.target.value)} style={input}>
            <option value="">— Chọn —</option>
            {banks.map((b) => <option key={b.id} value={b.id}>{b.code} - {b.name}</option>)}
          </select>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 100px", gap: 10 }}>
          <div><label style={label}>Chi nhánh</label><input value={branch ?? ""} onChange={(e) => setBranch(e.target.value)} style={input} /></div>
          <div><label style={label}>Loại tiền</label>
            <input list="ba-currencies" value={currency} onChange={(e) => setCurrency(e.target.value)} style={input} />
            <datalist id="ba-currencies">
              {currencies.map((c) => <option key={c.id} value={c.code}>{c.name}</option>)}
            </datalist>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div><label style={label}>Chủ tài khoản</label><input value={holder ?? ""} onChange={(e) => setHolder(e.target.value)} style={input} /></div>
          <div><label style={label}>Tỉnh / TP</label><input value={province ?? ""} onChange={(e) => setProvince(e.target.value)} style={input} /></div>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: "12.5px" }}>
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} style={{ width: 16, height: 16, accentColor: "var(--tk-primary)" }} />
          Tài khoản mặc định (tự lấy lên chứng từ thu/chi tiền gửi)
        </label>
        <div><label style={label}>Tài khoản kế toán (112x)</label>
          <select value={glId} onChange={(e) => setGlId(e.target.value)} style={input}>
            <option value="">— Không gắn —</option>
            {bankAccounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}
          </select>
        </div>
        <div><label style={label}>Trạng thái</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} style={input}>
            <option value="active">Đang dùng</option><option value="inactive">Ngừng dùng</option>
          </select>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "14px 20px", borderTop: "1px solid var(--tk-border)" }}>
        <button disabled={busy} onClick={() => void submit()} style={{ height: 36, padding: "0 20px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Lưu</button>
      </div>
    </SheetContent>
  );
}
