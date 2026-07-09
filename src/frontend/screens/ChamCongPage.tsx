import { useMemo, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Chấm công (doc 49 §8) — lưới nhân viên × ngày, mỗi ô là ký hiệu chấm công.
 * Tổng công/nhân viên = Σ pay_rate(ký hiệu)/100%. Lưu batch qua PUT /timesheets.
 * ========================================================================== */

type Symbol = { id: string; code: string; name: string | null; pay_rate: number | null };
type SheetRow = { employee_id: string; employee_code: string; employee_name: string; days: string[]; work_days: number };

const daysInMonth = (y: number, m: number) => new Date(y, m, 0).getDate();

export default function ChamCongPage() {
  const currentId = useCompanyStore((s) => s.currentId);
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [grid, setGrid] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const nDays = daysInMonth(year, month);

  const symbolsQuery = useQuery({
    queryKey: ["timesheet-symbols", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Symbol[] }>("/timesheet-symbols", { status: "active", limit: 200 }),
  });
  const symbols = symbolsQuery.data?.items ?? [];
  const rateMap = useMemo(() => new Map(symbols.map((s) => [s.code, s.pay_rate ?? 0])), [symbols]);

  const sheetQuery = useQuery({
    queryKey: ["timesheets", currentId, year, month], enabled: !!currentId,
    queryFn: () => api.get<{ items: SheetRow[] }>("/timesheets", { year, month }),
  });
  const rows = sheetQuery.data?.items ?? [];

  // Nạp lưới khi đổi kỳ / tải dữ liệu.
  useEffect(() => {
    const g: Record<string, string[]> = {};
    for (const r of rows) {
      const arr = Array.from({ length: nDays }, (_, i) => r.days[i] ?? "");
      g[r.employee_id] = arr;
    }
    setGrid(g);
  }, [sheetQuery.data, nDays]);

  const workOf = (arr: string[]) => Math.round(arr.reduce((a, c) => a + (c ? (rateMap.get(c) ?? 0) / 10000 : 0), 0) * 100) / 100;
  const setCell = (emp: string, day: number, val: string) => setGrid((g) => {
    const arr = (g[emp] ?? Array.from({ length: nDays }, () => "")).slice();
    arr[day] = val;
    return { ...g, [emp]: arr };
  });
  const fillRow = (emp: string, val: string) => setGrid((g) => ({ ...g, [emp]: Array.from({ length: nDays }, () => val) }));

  async function save() {
    setBusy(true);
    try {
      const payloadRows = rows.map((r) => ({ employee_id: r.employee_id, days: grid[r.employee_id] ?? [] }));
      await api.put("/timesheets", { year, month, rows: payloadRows });
      toast.success("Đã lưu bảng chấm công.");
      void sheetQuery.refetch();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không lưu được chấm công.")); } finally { setBusy(false); }
  }

  const totalWork = rows.reduce((a, r) => a + workOf(grid[r.employee_id] ?? []), 0);
  const cellSel: React.CSSProperties = { width: 34, height: 26, border: "1px solid transparent", borderRadius: 4, padding: "0 1px", fontSize: "11px", fontFamily: "inherit", background: "transparent", color: "var(--tk-text)", outline: "none", textAlign: "center", cursor: "pointer" };

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Chấm công</h2>
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))} style={sel}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>Tháng {i + 1}</option>)}</select>
          <input value={year} onChange={(e) => setYear(Number(e.target.value) || year)} style={{ ...sel, width: 90, textAlign: "center" }} />
          <div style={{ flex: 1 }} />
          {symbols.length === 0 && <button onClick={() => void api.post("/timesheet-symbols/seed-defaults", {}).then(() => symbolsQuery.refetch())} style={btn("var(--tk-surface)", "var(--tk-text)")}>Nạp ký hiệu mặc định</button>}
          <button disabled={busy || rows.length === 0} onClick={() => void save()} style={btn("var(--tk-primary)", "#fff")}>Lưu chấm công</button>
        </div>

        {symbols.length > 0 && (
          <div style={{ marginTop: 10, fontSize: "11.5px", color: "var(--tk-muted)", display: "flex", flexWrap: "wrap", gap: 10 }}>
            {symbols.map((s) => <span key={s.id}><b style={{ color: "var(--tk-primary)" }}>{s.code}</b> = {s.name} ({((s.pay_rate ?? 0) / 100).toFixed(0)}%)</span>)}
          </div>
        )}

        <div style={{ marginTop: 14, border: "1px solid var(--tk-border)", borderRadius: 10, overflow: "auto", background: "var(--tk-surface)" }}>
          <table style={{ borderCollapse: "separate", borderSpacing: 0, fontSize: "12px" }}>
            <thead>
              <tr>
                <th style={{ ...hCell, position: "sticky", left: 0, zIndex: 2, minWidth: 180, textAlign: "left" }}>Nhân viên</th>
                {Array.from({ length: nDays }, (_, i) => <th key={i} style={{ ...hCell, minWidth: 34 }}>{i + 1}</th>)}
                <th style={{ ...hCell, minWidth: 60 }}>Tổng công</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={nDays + 2} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Chưa có nhân viên. Thêm nhân viên ở Danh mục → Nhân viên.</td></tr>}
              {rows.map((r) => {
                const arr = grid[r.employee_id] ?? Array.from({ length: nDays }, () => "");
                return (
                  <tr key={r.employee_id}>
                    <td style={{ padding: "4px 10px", borderBottom: "1px solid var(--tk-border)", position: "sticky", left: 0, background: "var(--tk-surface)", zIndex: 1, whiteSpace: "nowrap" }}>
                      <div style={{ fontWeight: 500 }}>{r.employee_name}</div>
                      <div style={{ fontSize: "10.5px", color: "var(--tk-faint)" }}>{r.employee_code} · <button onClick={() => fillRow(r.employee_id, "+")} style={{ border: "none", background: "transparent", color: "var(--tk-primary)", cursor: "pointer", fontSize: "10.5px", padding: 0 }}>đủ công</button> · <button onClick={() => fillRow(r.employee_id, "")} style={{ border: "none", background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: "10.5px", padding: 0 }}>xóa</button></div>
                    </td>
                    {Array.from({ length: nDays }, (_, d) => (
                      <td key={d} style={{ borderBottom: "1px solid var(--tk-border)", borderLeft: "1px solid var(--tk-border-soft, var(--tk-border))", textAlign: "center" }}>
                        <select value={arr[d] ?? ""} onChange={(e) => setCell(r.employee_id, d, e.target.value)} style={{ ...cellSel, color: arr[d] ? "var(--tk-text)" : "var(--tk-faint)" }}>
                          <option value=""></option>
                          {symbols.map((s) => <option key={s.id} value={s.code}>{s.code}</option>)}
                        </select>
                      </td>
                    ))}
                    <td style={{ padding: "4px 10px", borderBottom: "1px solid var(--tk-border)", textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums", color: "var(--tk-primary)" }}>{workOf(arr)}</td>
                  </tr>
                );
              })}
            </tbody>
            {rows.length > 0 && (
              <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                <td style={{ padding: "6px 10px", fontWeight: 700, position: "sticky", left: 0, background: "var(--tk-surface2)" }}>Tổng công tháng</td>
                <td colSpan={nDays} />
                <td style={{ padding: "6px 10px", textAlign: "right", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{Math.round(totalWork * 100) / 100}</td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <div style={{ marginTop: 8, fontSize: "11px", color: "var(--tk-faint)" }}>Tổng công dùng để tính lương theo thời gian. Ký hiệu quản lý ở Danh mục → Ký hiệu chấm công.</div>
      </div>
    </div>
  );
}

const sel: React.CSSProperties = { height: 34, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
const hCell: React.CSSProperties = { padding: "7px 4px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: "center", fontSize: "10.5px", fontWeight: 600, color: "var(--tk-muted)", position: "sticky", top: 0, zIndex: 1 };
function btn(bg: string, cl: string): React.CSSProperties {
  return { height: 32, padding: "0 14px", border: bg === "var(--tk-surface)" ? "1px solid var(--tk-border)" : "none", borderRadius: 7, background: bg, color: cl, fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" };
}
