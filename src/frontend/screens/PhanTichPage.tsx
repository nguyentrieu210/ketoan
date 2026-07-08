import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";

/* ============================================================================
 * Phân tích tài chính — tỷ số thanh toán / cơ cấu vốn / sinh lời. GET /analysis.
 * ========================================================================== */

type Ratio = { name: string; value: number | null; unit: string; note: string };
type Resp = {
  as_of: string | null; from: string | null; to: string | null;
  figures: { current_assets: number; inventory: number; cash: number; short_term_liab: number; total_liab: number; equity: number; total_assets: number; revenue: number; expense: number; profit: number };
  groups: Array<{ group: string; ratios: Ratio[] }>;
};

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const fmtVal = (v: number | null, unit: string): string => (v === null ? "—" : `${v.toLocaleString("vi-VN", { maximumFractionDigits: 3 })}${unit === "%" ? "%" : " " + unit}`);
function yearRange(): { from: string; to: string } {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const pad = (n: number) => String(n).padStart(2, "0");
  const end = new Date(y, m + 1, 0);
  return { from: `${y}-01-01`, to: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}` };
}

export default function PhanTichPage() {
  const currentId = useCompanyStore((s) => s.currentId);
  const init = yearRange();
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const q = useQuery({ queryKey: ["analysis", currentId, from, to], enabled: !!currentId, queryFn: () => api.get<Resp>("/analysis", { from, to, as_of: to }) });
  const data = q.data;

  const input: React.CSSProperties = { height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  const kpi = (label: string, value: number, cl: string) => (
    <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "11px 14px", boxShadow: "var(--tk-shadow)" }}>
      <span style={{ fontSize: "11.5px", fontWeight: 500, color: "var(--tk-muted)" }}>{label}</span>
      <div style={{ fontSize: 17, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: cl, marginTop: 3 }}>{fmt(value)}</div>
    </div>
  );

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1120, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Phân tích tài chính</h2>
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>Từ</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={input} />
            <span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>đến</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={input} />
          </div>
        </div>

        {/* Số liệu gốc */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px,1fr))", gap: 12, marginTop: 14 }}>
          {kpi("Tài sản ngắn hạn", data?.figures.current_assets ?? 0, "var(--tk-text)")}
          {kpi("Nợ ngắn hạn", data?.figures.short_term_liab ?? 0, "var(--tk-warning)")}
          {kpi("Vốn chủ sở hữu", data?.figures.equity ?? 0, "var(--tk-primary)")}
          {kpi("Doanh thu (kỳ)", data?.figures.revenue ?? 0, "var(--tk-text)")}
          {kpi("Lợi nhuận (kỳ)", data?.figures.profit ?? 0, (data?.figures.profit ?? 0) >= 0 ? "var(--tk-success)" : "var(--tk-danger)")}
        </div>

        {/* Nhóm tỷ số */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px,1fr))", gap: 14, marginTop: 14 }}>
          {(data?.groups ?? []).map((g) => (
            <div key={g.group} style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
              <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--tk-border)", fontWeight: 600, fontSize: "13px" }}>{g.group}</div>
              <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                <tbody>
                  {g.ratios.map((r) => (
                    <tr key={r.name}>
                      <td style={{ padding: "9px 14px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" }}>
                        <div style={{ fontWeight: 500 }}>{r.name}</div>
                        <div style={{ fontSize: "10.5px", color: "var(--tk-faint)" }}>{r.note}</div>
                      </td>
                      <td style={{ padding: "9px 14px", borderBottom: "1px solid var(--tk-border)", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700, fontSize: 15, color: "var(--tk-primary)", whiteSpace: "nowrap" }}>{fmtVal(r.value, r.unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
        {q.isLoading && <div style={{ marginTop: 20, textAlign: "center", color: "var(--tk-faint)" }}>Đang tính…</div>}
        <div style={{ marginTop: 12, fontSize: "11px", color: "var(--tk-faint)" }}>Tỷ số suy từ số dư/phát sinh sổ cái; lợi nhuận kỳ = doanh thu − chi phí (loại trừ chứng từ kết chuyển 911).</div>
      </div>
    </div>
  );
}
