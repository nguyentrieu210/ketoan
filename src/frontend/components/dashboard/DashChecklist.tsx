import { useState } from "react";
import type { ChecklistResp } from "./shared";

/* DashChecklist — checklist thiết lập ban đầu nổi góc phải-dưới, port 1:1 từ DashChecklist.vue.
   Nhận ChecklistResp KeToan ({items:[{key,label,done}], done, total}); ẩn vĩnh viễn qua localStorage. */
const HIDE_KEY = "kt_checklist_hidden";

export function DashChecklist({ data }: { data: ChecklistResp | null | undefined }) {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState<boolean>(() => {
    try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; }
  });

  if (hidden || !data) return null;
  const done = data.done ?? 0;
  const total = data.total ?? 0;
  const pct = total ? Math.round((done / total) * 100) : 0;

  function hide() {
    setHidden(true);
    setOpen(false);
    try { localStorage.setItem(HIDE_KEY, "1"); } catch { /* ignore */ }
  }

  return (
    <div className="tk-noprint" style={{ position: "fixed", right: 22, bottom: 22, zIndex: 40 }}>
      {open ? (
        <div style={{ width: 290, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 12, boxShadow: "var(--tk-shadow-lg)", padding: "14px 15px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Thiết lập ban đầu · {done}/{total}</span>
            <button type="button" className="tk-cl-toggle" onClick={() => setOpen(false)}>▾</button>
          </div>
          <div style={{ height: 4, background: "var(--tk-surface2)", borderRadius: 99, margin: "9px 0 11px", overflow: "hidden" }}>
            <div style={{ width: pct + "%", height: "100%", background: "var(--tk-success)", borderRadius: 99 }} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {data.items.map((c) => (
              <div key={c.key} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: "12.5px" }}>
                <span style={{ width: 16, height: 16, borderRadius: 99, flex: "none", display: "grid", placeItems: "center", fontSize: 9, fontWeight: 700, background: c.done ? "var(--tk-success)" : "transparent", color: "#fff", border: "1px solid " + (c.done ? "var(--tk-success)" : "var(--tk-border2)") }}>{c.done ? "✓" : ""}</span>
                <span style={{ color: c.done ? "var(--tk-faint)" : "var(--tk-text)", textDecoration: c.done ? "line-through" : "none" }}>{c.label}</span>
              </div>
            ))}
          </div>
          <button type="button" className="tk-cl-hide" onClick={hide}>Đóng và không hiện lại</button>
        </div>
      ) : (
        <button type="button" className="tk-cl-pill" onClick={() => setOpen(true)}>
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="var(--tk-success)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M10 17.5a7.5 7.5 0 110-15M14 5l-4.5 7L7 9.5" /></svg>
          <span>Thiết lập ban đầu · {done}/{total}</span>
        </button>
      )}
    </div>
  );
}
