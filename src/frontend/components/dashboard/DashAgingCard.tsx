/* DashAgingCard — aging nợ (phải thu / phải trả) thanh phân đoạn, port 1:1 từ DashAgingCard.vue. */
export type AgingSeg = { label: string; val: string; pct: string; w: number; cl: string };
export type AgingView = { title: string; total: string; isEmpty: boolean; segs: AgingSeg[] };

export function DashAgingCard({ ag, asOf }: { ag: AgingView; asOf: string }) {
  return (
    <div style={{ flex: 1, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "15px 16px", boxShadow: "var(--tk-shadow)" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <span style={{ fontSize: "13.5px", fontWeight: 600 }}>{ag.title}</span>
        <span style={{ fontSize: 11, color: "var(--tk-faint)" }}>{asOf} ↻</span>
      </div>
      <div style={{ fontSize: 19, fontWeight: 600, fontVariantNumeric: "tabular-nums", letterSpacing: "-.01em", marginTop: 6 }}>{ag.total}</div>
      {ag.isEmpty ? (
        <div style={{ display: "grid", placeItems: "center", padding: "18px 0 10px" }}>
          <span style={{ fontSize: 12, color: "var(--tk-muted)" }}>Không có công nợ tồn đọng — toàn bộ hóa đơn đã tất toán.</span>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", height: 8, borderRadius: 99, overflow: "hidden", marginTop: 9, gap: 2 }}>
            {ag.segs.map((sg, i) => (
              <div key={i} style={{ width: sg.w + "%", background: sg.cl }} title={sg.label} />
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 10 }}>
            {ag.segs.map((sg, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12 }}>
                <span style={{ width: 7, height: 7, borderRadius: 2, flex: "none", background: sg.cl }} />
                <span style={{ color: "var(--tk-muted)", flex: 1 }}>{sg.label}</span>
                <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{sg.val}</span>
                <span style={{ color: "var(--tk-faint)", fontVariantNumeric: "tabular-nums", width: 34, textAlign: "right" }}>{sg.pct}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
