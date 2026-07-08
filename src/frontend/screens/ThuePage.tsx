import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Thuế GTGT — Tờ khai 01/GTGT + bảng kê bán ra/mua vào + kết chuyển thuế.
 *   GET  /tax/gtgt/declaration|sales-list|purchase-list?from&to
 *   POST /tax/gtgt/settle {to}
 * ========================================================================== */

type RateRow = { rate: number | null; net: number; vat: number };
type Decl = {
  from: string; to: string;
  output: { net: number; vat: number; by_rate: RateRow[] };
  input: { net: number; vat: number; by_rate: RateRow[] };
  vat_payable: number; vat_carry_forward: number; note?: string;
};
type ListItem = {
  id: string; invoice_no: string | null; posting_date: string; invoice_symbol: string | null; invoice_number: string | null;
  party_name: string | null; party_tax_code: string | null; net_amount: number; tax_amount: number; total_amount: number;
};
type ListResp = { items: ListItem[]; summary: { net: number; tax: number; total: number }; count: number };

const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const rateLabel = (r: number | null): string => (r === null ? "KCT" : `${r}%`);
function monthRange(): { from: string; to: string } {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const pad = (n: number) => String(n).padStart(2, "0");
  const f = (x: Date) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  return { from: f(new Date(y, m, 1)), to: f(new Date(y, m + 1, 0)) };
}

export default function ThuePage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const init = monthRange();
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [tab, setTab] = useState<"declaration" | "sales" | "purchase">("declaration");
  const [busy, setBusy] = useState(false);

  const declQuery = useQuery({
    queryKey: ["gtgt-decl", currentId, from, to], enabled: !!currentId,
    queryFn: () => api.get<Decl>("/tax/gtgt/declaration", { from, to }),
  });
  const salesQuery = useQuery({
    queryKey: ["gtgt-sales", currentId, from, to], enabled: !!currentId && tab === "sales",
    queryFn: () => api.get<ListResp>("/tax/gtgt/sales-list", { from, to }),
  });
  const purchaseQuery = useQuery({
    queryKey: ["gtgt-purchase", currentId, from, to], enabled: !!currentId && tab === "purchase",
    queryFn: () => api.get<ListResp>("/tax/gtgt/purchase-list", { from, to }),
  });

  async function settle() {
    setBusy(true);
    try {
      const res = await api.post<{ settled_amount: number; voucher: { voucher_no: string } }>("/tax/gtgt/settle", { to });
      toast.success(`Đã kết chuyển ${fmt(res.settled_amount)} đ (chứng từ ${res.voucher.voucher_no}).`);
      void qc.invalidateQueries({ queryKey: ["gtgt-decl", currentId] });
    } catch (e) { toast.error(voucherErrorMessage(e, "Không kết chuyển được.")); } finally { setBusy(false); }
  }

  const decl = declQuery.data;
  const input: React.CSSProperties = { height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  const th: React.CSSProperties = { padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap", position: "sticky", top: 0 };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };

  const kpi = (label: string, value: number, cl: string, sub?: string) => (
    <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "13px 16px", boxShadow: "var(--tk-shadow)" }}>
      <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--tk-muted)" }}>{label}</span>
      <div style={{ fontSize: 22, fontWeight: 600, fontVariantNumeric: "tabular-nums", letterSpacing: "-.01em", color: cl, marginTop: 5 }}>{fmt(value)}</div>
      {sub && <span style={{ fontSize: "11px", color: "var(--tk-faint)" }}>{sub}</span>}
    </div>
  );

  function listView(query: typeof salesQuery, title: string) {
    const data = query.data;
    return (
      <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
        <div style={{ overflow: "auto", maxHeight: "calc(100vh - 320px)" }}>
          <table style={{ width: "100%", minWidth: 900, borderCollapse: "separate", borderSpacing: 0 }}>
            <thead><tr>
              <th style={th}>Số HĐ</th><th style={th}>Ngày</th><th style={th}>Ký hiệu · Số HĐ</th><th style={th}>{title}</th><th style={th}>MST</th>
              <th style={{ ...th, textAlign: "right" }}>Tiền hàng</th><th style={{ ...th, textAlign: "right" }}>Thuế GTGT</th><th style={{ ...th, textAlign: "right" }}>Tổng</th>
            </tr></thead>
            <tbody>
              {query.isLoading && <tr><td colSpan={8} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
              {data && data.items.length === 0 && <tr><td colSpan={8} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Không có hóa đơn trong kỳ.</td></tr>}
              {data?.items.map((r) => (
                <tr key={r.id} className="tk-row">
                  <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums" }}>{r.invoice_no}</td>
                  <td style={{ ...td, color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{formatDateVN(r.posting_date)}</td>
                  <td style={{ ...td, color: "var(--tk-muted)" }}>{[r.invoice_symbol, r.invoice_number].filter(Boolean).join(" · ") || "—"}</td>
                  <td style={{ ...td, fontWeight: 500 }}>{r.party_name ?? "—"}</td>
                  <td style={{ ...td, color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums" }}>{r.party_tax_code ?? "—"}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmt(r.net_amount)}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", color: "var(--tk-warning)" }}>{fmt(r.tax_amount)}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{fmt(r.total_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 22, padding: "9px 16px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>
            <span style={{ color: "var(--tk-muted)" }}>{data.count} hóa đơn</span>
            <span style={{ color: "var(--tk-muted)" }}>Tiền hàng: <b>{fmt(data.summary.net)}</b></span>
            <span style={{ color: "var(--tk-muted)" }}>Thuế: <b style={{ color: "var(--tk-warning)" }}>{fmt(data.summary.tax)}</b></span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 90px", maxWidth: 1200, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>Thuế GTGT</h2>
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>Từ</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={input} />
            <span style={{ fontSize: "12px", color: "var(--tk-faint)" }}>đến</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={input} />
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", gap: 4, marginTop: 16, borderBottom: "1px solid var(--tk-border)" }}>
          {[{ k: "declaration", l: "Tờ khai 01/GTGT" }, { k: "sales", l: "Bảng kê bán ra" }, { k: "purchase", l: "Bảng kê mua vào" }].map((t) => (
            <button key={t.k} onClick={() => setTab(t.k as typeof tab)} style={{ height: 36, padding: "0 14px", border: "none", borderBottom: `2px solid ${tab === t.k ? "var(--tk-primary)" : "transparent"}`, background: "transparent", color: tab === t.k ? "var(--tk-primary)" : "var(--tk-muted)", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t.l}</button>
          ))}
        </div>

        {tab === "declaration" && (
          <div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 14, marginTop: 16 }}>
              {kpi("Thuế GTGT đầu ra", decl?.output.vat ?? 0, "var(--tk-text)", `DT ${fmt(decl?.output.net ?? 0)}`)}
              {kpi("Thuế GTGT đầu vào", decl?.input.vat ?? 0, "var(--tk-text)", "được khấu trừ")}
              {kpi("Thuế phải nộp [40]", decl?.vat_payable ?? 0, "var(--tk-danger)", "đầu ra − đầu vào")}
              {kpi("Còn khấu trừ [43]", decl?.vat_carry_forward ?? 0, "var(--tk-success)", "chuyển kỳ sau")}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 14 }}>
              {[{ t: "Hàng hóa, dịch vụ bán ra (đầu ra)", d: decl?.output }, { t: "Hàng hóa, dịch vụ mua vào (đầu vào)", d: decl?.input }].map((sec) => (
                <div key={sec.t} style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
                  <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--tk-border)", fontWeight: 600, fontSize: "13px" }}>{sec.t}</div>
                  <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                    <thead><tr><th style={th}>Thuế suất</th><th style={{ ...th, textAlign: "right" }}>Giá trị chưa thuế</th><th style={{ ...th, textAlign: "right" }}>Thuế GTGT</th></tr></thead>
                    <tbody>
                      {(sec.d?.by_rate ?? []).length === 0 && <tr><td colSpan={3} style={{ ...td, textAlign: "center", color: "var(--tk-faint)" }}>Không có dữ liệu</td></tr>}
                      {(sec.d?.by_rate ?? []).map((r, i) => (
                        <tr key={i}>
                          <td style={td}>{rateLabel(r.rate)}</td>
                          <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmt(r.net)}</td>
                          <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", color: "var(--tk-warning)" }}>{fmt(r.vat)}</td>
                        </tr>
                      ))}
                      <tr>
                        <td style={{ ...td, fontWeight: 600 }}>Cộng</td>
                        <td style={{ ...td, textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmt(sec.d?.net ?? 0)}</td>
                        <td style={{ ...td, textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "var(--tk-warning)" }}>{fmt(sec.d?.vat ?? 0)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 16 }}>
              <button disabled={busy || !decl} onClick={() => void settle()} style={{ height: 38, padding: "0 18px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", opacity: busy || !decl ? 0.6 : 1 }}>Kết chuyển thuế GTGT (Nợ 3331 / Có 133)</button>
              <span style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>Sinh chứng từ kết chuyển đến ngày {formatDateVN(to)} = min(đầu ra, đầu vào).</span>
            </div>
            <div style={{ marginTop: 10, fontSize: "11px", color: "var(--tk-faint)" }}>{decl?.note ?? ""}</div>
          </div>
        )}

        {tab === "sales" && listView(salesQuery, "Khách hàng")}
        {tab === "purchase" && listView(purchaseQuery, "Nhà cung cấp")}
      </div>
    </div>
  );
}
