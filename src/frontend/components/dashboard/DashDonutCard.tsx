import type { DonutGeom } from "./geometry";

/* DashDonutCard — donut SVG thuần (doanh thu/chi phí theo khoản mục), port 1:1 từ DashDonutCard.vue. */
export function DashDonutCard({ dn, asOf }: { dn: DonutGeom; asOf: string }) {
  return (
    <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "15px 18px", boxShadow: "var(--tk-shadow)" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <span style={{ fontSize: "13.5px", fontWeight: 600 }}>{dn.title}</span>
        <span style={{ fontSize: 11, color: "var(--tk-faint)" }}>Số liệu tính đến {asOf} ↻</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 20, marginTop: 10 }}>
        <svg viewBox="0 0 132 132" width="128" height="128" style={{ flex: "none" }}>
          <circle cx={66} cy={66} r={52} fill="none" stroke="var(--tk-surface2)" strokeWidth={17} />
          {dn.segs.map((sg, i) => (
            <circle key={i} cx={66} cy={66} r={52} fill="none" stroke={sg.cl} strokeWidth={17} strokeDasharray={sg.da} strokeDashoffset={sg.off} transform="rotate(-90 66 66)">
              <title>{sg.tip}</title>
            </circle>
          ))}
          <text x={66} y={62} textAnchor="middle" fontSize={17} fontWeight={600} fill="var(--tk-text)">{dn.center}</text>
          <text x={66} y={78} textAnchor="middle" fontSize={10} fill="var(--tk-faint)">{dn.sub}</text>
        </svg>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          {dn.segs.map((sg, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, flex: "none", background: sg.cl }} />
              <span style={{ color: "var(--tk-muted)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sg.label}</span>
              <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{sg.val}</span>
              <span style={{ color: "var(--tk-faint)", fontVariantNumeric: "tabular-nums", width: 32, textAlign: "right" }}>{sg.pctTxt}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
