import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Bảng lương (Payroll). Design Toka (inline --tk-*).
 *   GET/POST /payroll · GET /payroll/:id · PUT /payroll/:id/lines · POST /:id/post
 * ========================================================================== */

type Period = { id: string; code: string; month: number; year: number; posting_date: string; status: string; total_gross: number; total_net: number };
type Line = { id: string; employee_id: string; employee_name: string | null; base_salary: number; allowance: number; gross: number; ins_emp: number; ins_er: number; pit: number; net: number };
type Party = { id: string; name: string };

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const toInt = (s: string) => Math.round(Number(String(s).replace(/[^\d]/g, "")) || 0);
const ST: Record<string, { l: string; cl: string; bg: string }> = {
  draft: { l: "Nháp", cl: "var(--tk-muted)", bg: "var(--tk-gray-soft)" },
  posted: { l: "Đã ghi sổ", cl: "var(--tk-success)", bg: "var(--tk-success-soft)" },
  cancelled: { l: "Đã hủy", cl: "var(--tk-danger)", bg: "var(--tk-danger-soft)" },
};

export default function PayrollPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [showCreate, setShowCreate] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const listQuery = useQuery({ queryKey: ["payroll", currentId], enabled: !!currentId, queryFn: () => api.get<{ items: Period[] }>("/payroll") });
  const items = listQuery.data?.items ?? [];

  const th: React.CSSProperties = { position: "sticky", top: 0, padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1180, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Tiền lương</h2>
          <div style={{ flex: 1 }} />
          <button onClick={() => setShowCreate(true)} style={{ height: 32, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Tạo kỳ lương</button>
        </div>

        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 260px)" }}>
            <table style={{ width: "100%", minWidth: 760, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={th}>Kỳ lương</th><th style={th}>Ngày ghi sổ</th>
                <th style={{ ...th, textAlign: "right" }}>Tổng thu nhập</th><th style={{ ...th, textAlign: "right" }}>Thực nhận</th><th style={th}>Trạng thái</th>
              </tr></thead>
              <tbody>
                {listQuery.isLoading && <tr><td colSpan={5} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {items.length === 0 && !listQuery.isLoading && <tr><td colSpan={5} style={{ padding: 30, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Chưa có kỳ lương</div><button onClick={() => setShowCreate(true)} style={{ marginTop: 10, height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>+ Tạo kỳ lương</button></td></tr>}
                {items.map((r) => {
                  const st = ST[r.status] ?? ST.draft;
                  return (
                    <tr key={r.id} className="tk-row" style={{ cursor: "pointer" }} onClick={() => setOpenId(r.id)}>
                      <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)" }}>{r.code}</td>
                      <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(r.posting_date)}</td>
                      <td style={tdNum}>{fmt(r.total_gross)}</td>
                      <td style={{ ...tdNum, fontWeight: 600, color: "var(--tk-primary)" }}>{fmt(r.total_net)}</td>
                      <td style={td}><span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, background: st.bg, color: st.cl, fontSize: "11.5px", fontWeight: 600 }}><span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{st.l}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showCreate && <CreateForm onClose={() => setShowCreate(false)} onDone={(id) => { setShowCreate(false); void qc.invalidateQueries({ queryKey: ["payroll", currentId] }); setOpenId(id); }} />}
      {openId && <PeriodDetail periodId={openId} onClose={() => setOpenId(null)} onChange={() => void qc.invalidateQueries({ queryKey: ["payroll", currentId] })} />}
    </div>
  );
}

const labelS: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
const inputS: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

function CreateForm({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [busy, setBusy] = useState(false);
  async function submit() {
    const m = toInt(month), y = toInt(year);
    if (m < 1 || m > 12) return toast.error("Tháng không hợp lệ.");
    const pad = (n: number) => String(n).padStart(2, "0");
    const posting_date = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
    setBusy(true);
    try { const r = await api.post<{ item: { id: string } }>("/payroll", { month: m, year: y, posting_date }); toast.success("Đã tạo kỳ lương."); onDone(r.item.id); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không tạo được.")); } finally { setBusy(false); }
  }
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 210 }} onClick={onClose}>
      <div style={{ width: "min(420px, 94vw)", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 14 }}>Tạo kỳ lương</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div><label style={labelS}>Tháng *</label><input value={month} onChange={(e) => setMonth(e.target.value)} style={inputS} /></div>
          <div><label style={labelS}>Năm *</label><input value={year} onChange={(e) => setYear(e.target.value)} style={inputS} /></div>
        </div>
        <div style={{ marginTop: 8, fontSize: "11px", color: "var(--tk-faint)" }}>Tự tạo TK 3383/3384/3385/3335 nếu COA chưa có.</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} style={{ height: 36, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
          <button disabled={busy} onClick={() => void submit()} style={{ height: 36, padding: "0 18px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Tạo</button>
        </div>
      </div>
    </div>
  );
}

function PeriodDetail({ periodId, onClose, onChange }: { periodId: string; onClose: () => void; onChange: () => void }) {
  const currentId = useCompanyStore((s) => s.currentId);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [emp, setEmp] = useState(""); const [base, setBase] = useState(""); const [allow, setAllow] = useState(""); const [pit, setPit] = useState("");

  const q = useQuery({ queryKey: ["payroll-detail", periodId, currentId], enabled: !!currentId, queryFn: () => api.get<{ item: Period; lines: Line[] }>(`/payroll/${periodId}`) });
  const empQuery = useQuery({ queryKey: ["parties", "employee", currentId], enabled: !!currentId, retry: false, queryFn: () => api.get<{ items: Party[] }>("/parties", { party_type: "employee", status: "active", limit: 500 }) });
  const period = q.data?.item;
  const lines = q.data?.lines ?? [];
  const isDraft = period?.status === "draft";
  const refresh = () => void qc.invalidateQueries({ queryKey: ["payroll-detail", periodId] });

  const tot = lines.reduce((a, l) => ({ gross: a.gross + l.gross, insEmp: a.insEmp + l.ins_emp, insEr: a.insEr + l.ins_er, pit: a.pit + l.pit, net: a.net + l.net }), { gross: 0, insEmp: 0, insEr: 0, pit: 0, net: 0 });

  async function addLine() {
    if (!emp) return toast.error("Chưa chọn nhân viên.");
    if (toInt(base) <= 0) return toast.error("Lương đóng BH > 0.");
    setBusy(true);
    try { await api.put(`/payroll/${periodId}/lines`, { employee_id: emp, base_salary: toInt(base), allowance: toInt(allow), pit: toInt(pit) }); setEmp(""); setBase(""); setAllow(""); setPit(""); refresh(); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không thêm được.")); } finally { setBusy(false); }
  }
  async function delLine(id: string) { try { await api.del(`/payroll/${periodId}/lines/${id}`); refresh(); } catch (e) { toast.error(voucherErrorMessage(e, "Không xóa được.")); } }
  async function post() {
    setBusy(true);
    try { await api.post(`/payroll/${periodId}/post`, {}); toast.success("Đã ghi sổ bảng lương."); refresh(); onChange(); }
    catch (e) { toast.error(voucherErrorMessage(e, "Không ghi sổ được.")); } finally { setBusy(false); }
  }

  const th: React.CSSProperties = { padding: "7px 10px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap", position: "sticky", top: 0 };
  const td: React.CSSProperties = { padding: "7px 10px", borderBottom: "1px solid var(--tk-border)", fontSize: "12px" };
  const tdN: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const inS: React.CSSProperties = { height: 30, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 6, padding: "0 8px", fontSize: "12px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={onClose}>
      <div style={{ width: "min(1000px, 96vw)", maxHeight: "90vh", display: "flex", flexDirection: "column", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--tk-border)", display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{period?.code ?? "Bảng lương"}</div>
          <span style={{ height: 22, display: "inline-flex", alignItems: "center", padding: "0 9px", borderRadius: 99, background: (ST[period?.status ?? "draft"] ?? ST.draft).bg, color: (ST[period?.status ?? "draft"] ?? ST.draft).cl, fontSize: "11.5px", fontWeight: 600 }}>{(ST[period?.status ?? "draft"] ?? ST.draft).l}</span>
          <div style={{ flex: 1 }} />
          {isDraft && <button disabled={busy || lines.length === 0} onClick={() => void post()} style={{ height: 32, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy || lines.length === 0 ? 0.6 : 1 }}>Ghi sổ bảng lương</button>}
          <button onClick={onClose} style={{ width: 32, height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer", fontSize: 16 }}>×</button>
        </div>

        <div style={{ overflow: "auto" }}>
          <table style={{ width: "100%", minWidth: 860, borderCollapse: "separate", borderSpacing: 0 }}>
            <thead><tr>
              <th style={th}>Nhân viên</th><th style={{ ...th, textAlign: "right" }}>Lương đóng BH</th><th style={{ ...th, textAlign: "right" }}>Phụ cấp</th>
              <th style={{ ...th, textAlign: "right" }}>Tổng TN</th><th style={{ ...th, textAlign: "right" }}>BH trừ (10.5%)</th><th style={{ ...th, textAlign: "right" }}>TNCN</th>
              <th style={{ ...th, textAlign: "right" }}>Thực nhận</th>{isDraft && <th style={{ ...th, width: 34 }} />}
            </tr></thead>
            <tbody>
              {lines.length === 0 && <tr><td colSpan={isDraft ? 8 : 7} style={{ padding: 18, textAlign: "center", color: "var(--tk-faint)" }}>Chưa có dòng lương.</td></tr>}
              {lines.map((l) => (
                <tr key={l.id} className="tk-row">
                  <td style={{ ...td, fontWeight: 500 }}>{l.employee_name}</td>
                  <td style={tdN}>{fmt(l.base_salary)}</td>
                  <td style={tdN}>{fmt(l.allowance)}</td>
                  <td style={tdN}>{fmt(l.gross)}</td>
                  <td style={{ ...tdN, color: "var(--tk-warning)" }}>{fmt(l.ins_emp)}</td>
                  <td style={tdN}>{fmt(l.pit)}</td>
                  <td style={{ ...tdN, fontWeight: 600, color: "var(--tk-primary)" }}>{fmt(l.net)}</td>
                  {isDraft && <td style={{ ...td, textAlign: "center" }}><button onClick={() => void delLine(l.id)} style={{ width: 22, height: 22, border: "none", borderRadius: 5, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button></td>}
                </tr>
              ))}
            </tbody>
            {lines.length > 0 && (
              <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                <td style={{ ...td, fontWeight: 700 }}>Tổng cộng</td>
                <td style={tdN} /><td style={tdN} />
                <td style={{ ...tdN, fontWeight: 700 }}>{fmt(tot.gross)}</td>
                <td style={{ ...tdN, fontWeight: 700, color: "var(--tk-warning)" }}>{fmt(tot.insEmp)}</td>
                <td style={{ ...tdN, fontWeight: 700 }}>{fmt(tot.pit)}</td>
                <td style={{ ...tdN, fontWeight: 700, color: "var(--tk-primary)" }}>{fmt(tot.net)}</td>
                {isDraft && <td />}
              </tr></tfoot>
            )}
          </table>
        </div>

        {isDraft && (
          <div style={{ padding: "12px 16px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: "2 1 180px" }}><label style={labelS}>Nhân viên</label><select value={emp} onChange={(e) => setEmp(e.target.value)} style={inS}><option value="">— Chọn —</option>{(empQuery.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div style={{ flex: "1 1 110px" }}><label style={labelS}>Lương đóng BH</label><input value={base} onChange={(e) => setBase(e.target.value)} style={{ ...inS, textAlign: "right" }} /></div>
            <div style={{ flex: "1 1 90px" }}><label style={labelS}>Phụ cấp</label><input value={allow} onChange={(e) => setAllow(e.target.value)} style={{ ...inS, textAlign: "right" }} /></div>
            <div style={{ flex: "1 1 80px" }}><label style={labelS}>TNCN</label><input value={pit} onChange={(e) => setPit(e.target.value)} style={{ ...inS, textAlign: "right" }} /></div>
            <button disabled={busy} onClick={() => void addLine()} style={{ height: 30, padding: "0 14px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}>+ Thêm</button>
          </div>
        )}
      </div>
    </div>
  );
}
