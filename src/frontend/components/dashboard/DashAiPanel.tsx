/* DashAiPanel — panel "Trợ lý AI" 3 cột, port 1:1 từ DashAiPanel.vue.
   KeToan CHƯA có backend AI: nội dung là nhận định RULE-BASED suy từ SỐ THẬT (KPI/series)
   — trung thực, không bịa (nhãn "Nhận định tự động từ số liệu"). */
export type AiItem = { t: string; cl: string; br: string; txt: string };

export function DashAiPanel({ items, asOf, onDeep }: { items: AiItem[]; asOf: string; onDeep: () => void }) {
  return (
    <div style={{ marginTop: 14, borderRadius: 11, padding: 1, background: "var(--tk-ai-grad)" }}>
      <div style={{ background: "var(--tk-surface)", borderRadius: 10, padding: "15px 18px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="url(#tkAiGrad)" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
            <defs>
              <linearGradient id="tkAiGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#7A5AF8" />
                <stop offset="1" stopColor="#1B4DFF" />
              </linearGradient>
            </defs>
            <path d="M10 2.5l1.8 5.7 5.7 1.8-5.7 1.8L10 17.5l-1.8-5.7-5.7-1.8 5.7-1.8zM16.5 2v3M18 3.5h-3" />
          </svg>
          <span style={{ fontSize: "13.5px", fontWeight: 600, background: "var(--tk-ai-grad)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>Trợ lý AI</span>
          <span style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>Nhận định tự động từ số liệu đến {asOf}</span>
          <div style={{ flex: 1 }} />
          <button type="button" className="tk-ai-deep" onClick={onDeep}>Phân tích chuyên sâu →</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 0, marginTop: 12 }}>
          {items.map((a, i) => (
            <div key={i} style={{ padding: "2px 18px 2px 0", marginRight: 18, borderRight: a.br }}>
              <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".06em", color: a.cl }}>{a.t}</div>
              <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", lineHeight: 1.6, marginTop: 6 }}>{a.txt}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
