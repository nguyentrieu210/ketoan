/* DashKpiCard — 1 KPI card + sparkline + delta badge, port 1:1 từ DashKpiCard.vue. */
export type KpiCard = {
  label: string;
  value: string;
  note: string;
  sCl: string;
  pts: string;
  dx: string;
  dy: string;
  dTxt: string;
  dCl: string;
  dBg: string;
};

export function DashKpiCard({ k }: { k: KpiCard }) {
  return (
    <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "14px 16px 12px", boxShadow: "var(--tk-shadow)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--tk-muted)" }}>{k.label}</span>
        <span style={{ fontSize: 11, fontWeight: 600, padding: "2px 7px", borderRadius: 99, color: k.dCl, background: k.dBg }}>{k.dTxt}</span>
      </div>
      <div style={{ fontSize: 23, fontWeight: 600, letterSpacing: "-.02em", marginTop: 7, fontVariantNumeric: "tabular-nums" }}>{k.value}</div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 10, marginTop: 6 }}>
        <span style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>{k.note}</span>
        <svg viewBox="0 0 88 30" width="88" height="30" style={{ flex: "none" }}>
          {k.pts && <polyline points={k.pts} fill="none" stroke={k.sCl} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />}
          {k.pts && <circle cx={k.dx} cy={k.dy} r={2.4} fill={k.sCl} />}
        </svg>
      </div>
    </div>
  );
}
