import type { ChartGeom } from "./geometry";

/* DashChart — chart cột (doanh thu/chi phí) + đường (lợi nhuận) 12 tháng, SVG thuần.
   Port 1:1 từ DashChart.vue (viewBox 760×232). */
export function DashChart({
  chart,
  sub,
  costColor,
  asOf,
}: {
  chart: ChartGeom;
  sub: string;
  costColor: string;
  asOf: string;
}) {
  return (
    <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "16px 18px", boxShadow: "var(--tk-shadow)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Doanh thu — Chi phí — Lợi nhuận</div>
          <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 1 }}>{sub}</div>
        </div>
        <div style={{ display: "flex", gap: 12, fontSize: "11.5px", color: "var(--tk-muted)" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: "var(--tk-primary)" }} />Doanh thu</span>
          <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: costColor }} />Chi phí</span>
          <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 10, height: 2, borderRadius: 2, background: "var(--tk-success)" }} />Lợi nhuận</span>
        </div>
        <span style={{ fontSize: 11, color: "var(--tk-faint)" }}>Số liệu tính đến {asOf} ↻</span>
      </div>
      <svg viewBox="0 0 760 232" width="100%" style={{ display: "block" }}>
        {chart.chartTicks.map((t, i) => (
          <g key={`tick-${i}`}>
            <line x1={40} x2={756} y1={t.y} y2={t.y} stroke="var(--tk-border)" strokeWidth={1} strokeDasharray={t.dash} />
            <text x={34} y={t.ty} textAnchor="end" fontSize={10} fill="var(--tk-faint)">{t.label}</text>
          </g>
        ))}
        {chart.chartBars.map((b, i) => (
          <g key={`bar-${i}`}>
            <rect x={b.xr} y={b.yr} width={13} height={b.hr} rx={2.5} fill="var(--tk-primary)" opacity={0.92}><title>{b.tipR}</title></rect>
            <rect x={b.xc} y={b.yc} width={13} height={b.hc} rx={2.5} fill={costColor} opacity={0.55}><title>{b.tipC}</title></rect>
            <text x={b.lx} y={226} textAnchor="middle" fontSize={10} fill="var(--tk-faint)">{b.label}</text>
          </g>
        ))}
        <polyline points={chart.chartLine} fill="none" stroke="var(--tk-success)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        {chart.chartDots.map((d, i) => (
          <circle key={`dot-${i}`} cx={d.x} cy={d.y} r={2.6} fill="var(--tk-surface)" stroke="var(--tk-success)" strokeWidth={1.8}><title>{d.tip}</title></circle>
        ))}
      </svg>
    </div>
  );
}
