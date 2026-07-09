import { useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";

/* ============================================================================
 * Báo cáo chi phí theo Khoản mục / Đối tượng tập hợp CP (Phase 4 dimension).
 * GET /cost-report?from&to&by — Σ(Nợ−Có) dòng chứng từ posted có gắn dimension.
 * ========================================================================== */

type Item = { dim_id: string; code: string; name: string; amount: number; count: number };
type Resp = { by: string; from: string | null; to: string | null; items: Item[]; total: number };

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
function yearRange(): { from: string; to: string } {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const pad = (n: number) => String(n).padStart(2, "0");
  const end = new Date(y, m + 1, 0);
  return { from: `${y}-01-01`, to: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}` };
}

export default function ChiPhiTheoKhoanMucPage() {
  const currentId = useCompanyStore((s) => s.currentId);
  const init = yearRange();
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [by, setBy] = useState<"expense_item" | "cost_center">("expense_item");

  const q = useQuery({
    queryKey: ["cost-report", currentId, from, to, by], enabled: !!currentId,
    queryFn: () => api.get<Resp>("/cost-report", { from, to, by }),
  });
  const items = q.data?.items ?? [];
  const total = q.data?.total ?? 0;

  const input: CSSProperties = { height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  const th: CSSProperties = { position: "sticky", top: 0, padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const td: CSSProperties = { padding: "9px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const tdNum: CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const seg = (active: boolean): CSSProperties => ({ height: 32, padding: "0 14px", border: "1px solid var(--tk-border)", background: active ? "var(--tk-primary)" : "var(--tk-surface)", color: active ? "#fff" : "var(--tk-text)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" });

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 980, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Chi phí theo khoản mục</h2>
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex" }}>
            <button onClick={() => setBy("expense_item")} style={{ ...seg(by === "expense_item"), borderRadius: "7px 0 0 7px" }}>Khoản mục CP</button>
            <button onClick={() => setBy("cost_center")} style={{ ...seg(by === "cost_center"), borderRadius: "0 7px 7px 0", borderLeft: "none" }}>Đối tượng CP</button>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>Từ</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={input} />
            <span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>đến</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={input} />
          </div>
        </div>

        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
            <thead><tr>
              <th style={th}>Mã</th><th style={th}>{by === "cost_center" ? "Đối tượng tập hợp chi phí" : "Khoản mục chi phí"}</th>
              <th style={{ ...th, textAlign: "right", width: 90 }}>Số CT</th><th style={{ ...th, textAlign: "right", width: 180 }}>Số tiền</th>
            </tr></thead>
            <tbody>
              {q.isLoading && <tr><td colSpan={4} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
              {!q.isLoading && items.length === 0 && <tr><td colSpan={4} style={{ padding: 34, textAlign: "center" }}><div style={{ fontSize: "12.5px", fontWeight: 600 }}>Chưa có dữ liệu</div><div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 4 }}>Gắn Khoản mục / Đối tượng CP trên dòng chứng từ chi phí (TK 6xx/8xx) rồi ghi sổ.</div></td></tr>}
              {items.map((r) => (
                <tr key={r.dim_id} className="tk-row">
                  <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)" }}>{r.code}</td>
                  <td style={{ ...td, fontWeight: 500 }}>{r.name}</td>
                  <td style={tdNum}>{r.count}</td>
                  <td style={{ ...tdNum, fontWeight: 600 }}>{fmt(r.amount)}</td>
                </tr>
              ))}
            </tbody>
            {items.length > 0 && (
              <tfoot><tr style={{ background: "var(--tk-surface2)" }}>
                <td style={{ ...td, fontWeight: 700 }} colSpan={3}>Tổng cộng</td>
                <td style={{ ...tdNum, fontWeight: 700, color: "var(--tk-primary)" }}>{fmt(total)}</td>
              </tr></tfoot>
            )}
          </table>
        </div>
        <div style={{ marginTop: 12, fontSize: "11px", color: "var(--tk-faint)" }}>Chi phí = Σ(Nợ − Có) trên dòng chứng từ đã ghi sổ có gắn dimension. Chỉ tính TK chi phí (6xx/8xx).</div>
      </div>
    </div>
  );
}
