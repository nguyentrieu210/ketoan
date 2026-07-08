/* ============================================================================
 * geometry.ts — port PIXEL-FAITHFUL của dashGeometry.js + lib/format.js (bản Toka).
 * Dựng hình học SVG (chart cột+đường, donut, sparkline) + format số VN từ SỐ THẬT.
 * KHÔNG chứa số liệu mẫu — chỉ logic vẽ + bảng màu.
 * ========================================================================== */
import type { SeriesPoint, BreakdownItem } from "./shared";

/* Màu cột chi phí (xám) — như bản Toka. */
export const COST_COLOR = "#94A3B8";
/* Bảng màu segment donut — đúng thứ tự Toka (dùng raw var --tk-* để đặt trực tiếp vào SVG). */
export const DONUT_PALETTE = ["var(--tk-primary)", "#5C80FF", "var(--tk-locked)", "var(--tk-warning)", "var(--tk-faint)"];
/* Màu 4 bucket tuổi nợ — mới → xanh, càng cũ càng nóng. */
export const AGING_COLORS = ["var(--tk-success)", "var(--tk-warning)", "#F97066", "var(--tk-danger)"];

/* ---- format số VN --------------------------------------------------------- */

/** 2845600000 → "2.845.600.000", âm → "(…)". */
export function fmt(n: number): string {
  const neg = n < 0;
  const s = Math.round(Math.abs(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return neg ? `(${s})` : s;
}

/** Rút gọn kiểu VN: 320,5tr · 2,52 tỷ. */
export function viShort(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(2).replace(".", ",")} tỷ`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1).replace(".", ",")}tr`;
  return fmt(n);
}

/** delta_pct → "+12,3%" / "−4,0%" / "—". */
export function deltaTxt(d: number | null | undefined): string {
  if (d === null || d === undefined) return "—";
  const sign = d > 0 ? "+" : d < 0 ? "−" : "";
  return `${sign}${Math.abs(d).toFixed(1).replace(".", ",")}%`;
}

/** Sinh polyline sparkline (port nguyên logic Toka). */
export function spark(arr: number[], w: number, h: number): { pts: string; dx: string; dy: string } {
  if (!Array.isArray(arr) || arr.length < 2) return { pts: "", dx: "0", dy: "0" };
  const mx = Math.max(...arr);
  const mn = Math.min(...arr);
  const pts = arr.map((v, i) => {
    const x = 2 + i * ((w - 6) / (arr.length - 1));
    const y = 3 + (1 - (v - mn) / (mx - mn || 1)) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const last = pts[pts.length - 1].split(",");
  return { pts: pts.join(" "), dx: last[0], dy: last[1] };
}

/* ---- chart cột + đường ---------------------------------------------------- */

/** Làm tròn LÊN về mốc "đẹp" (1/1.5/2/2.5/3/4/5/6/8 ×10^k) cho trục Y. */
export function niceCeil(x: number): number {
  if (!(x > 0)) return 0;
  const e = Math.pow(10, Math.floor(Math.log10(x)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    if (m * e >= x - 1e-9) return m * e;
  }
  return 10 * e;
}

function tickLabel(v: number, unitLabel: string): string {
  if (Math.abs(v) < 1e-9) return "0";
  const s = (Math.round(v * 100) / 100).toString().replace(".", ",");
  return `${s} ${unitLabel}`;
}

/** 'YYYY-MM' → 'T{m}' (nhãn trục X). */
function monthShort(m: string): string {
  const mm = String(m).split("-")[1] ?? m;
  const n = parseInt(mm, 10);
  return Number.isFinite(n) ? `T${n}` : String(m);
}
/** 'YYYY-MM' → 'T{m}/{yyyy}' (tooltip). */
function monthTip(m: string): string {
  const [y, mm] = String(m).split("-");
  const n = parseInt(mm, 10);
  return Number.isFinite(n) ? `T${n}/${y}` : String(m);
}

export type ChartBar = {
  xr: string; yr: string; hr: string; tipR: string;
  xc: string; yc: string; hc: string; tipC: string;
  lx: string; label: string;
};
export type ChartDot = { x: string; y: string; tip: string };
export type ChartTick = { y: string; ty: string; label: string; dash: string };
export type ChartGeom = {
  chartBars: ChartBar[];
  chartDots: ChartDot[];
  chartLine: string;
  chartTicks: ChartTick[];
  unitLabel: string;
};

/**
 * Nhận series THẬT [{month:'YYYY-MM', revenue, expense, profit}] (đơn vị VND)
 * → geometry cột/đường (viewBox 760×232). null nếu cả kỳ không có phát sinh.
 */
export function buildChart(series: SeriesPoint[]): ChartGeom | null {
  if (!Array.isArray(series) || !series.length) return null;
  const vals = series.flatMap((p) => [p.revenue || 0, p.expense || 0, p.profit || 0]);
  const maxV = Math.max(...vals);
  const minV = Math.min(...vals);
  if (Math.abs(maxV) < 0.005 && Math.abs(minV) < 0.005) return null;

  const scaleAbs = Math.max(Math.abs(maxV), Math.abs(minV));
  const unit =
    scaleAbs >= 1e9 ? { div: 1e9, label: "tỷ" } : scaleAbs >= 1e6 ? { div: 1e6, label: "tr" } : { div: 1e3, label: "k" };

  const L = 44;
  const T = 8;
  const W = 756;
  const H = 232;
  const B = 24;
  const yMax = niceCeil(maxV / unit.div) || 1;
  const yMin = minV < 0 ? -niceCeil(-minV / unit.div) : 0;
  const py = (v: number) => T + (1 - (v - yMin) / (yMax - yMin || 1)) * (H - T - B);
  const step = (W - L) / series.length;
  const y0 = py(0);

  const chartBars: ChartBar[] = series.map((p, i) => {
    const cx = L + i * step + step / 2;
    const r = (p.revenue || 0) / unit.div;
    const cc = (p.expense || 0) / unit.div;
    return {
      xr: (cx - 14).toFixed(1),
      yr: Math.min(y0, py(r)).toFixed(1),
      hr: Math.abs(y0 - py(r)).toFixed(1),
      tipR: `${monthTip(p.month)} · Doanh thu ${viShort(p.revenue || 0)}`,
      xc: (cx + 1).toFixed(1),
      yc: Math.min(y0, py(cc)).toFixed(1),
      hc: Math.abs(y0 - py(cc)).toFixed(1),
      tipC: `${monthTip(p.month)} · Chi phí ${viShort(p.expense || 0)}`,
      lx: cx.toFixed(1),
      label: monthShort(p.month),
    };
  });
  const chartDots: ChartDot[] = series.map((p, i) => {
    const cx = L + i * step + step / 2;
    return {
      x: cx.toFixed(1),
      y: py((p.profit || 0) / unit.div).toFixed(1),
      tip: `${monthTip(p.month)} · Lợi nhuận ${viShort(p.profit || 0)}`,
    };
  });
  const chartLine = chartDots.map((d) => `${d.x},${d.y}`).join(" ");
  const chartTicks: ChartTick[] = [];
  for (let i = 0; i <= 4; i++) {
    const v = yMin + ((yMax - yMin) * i) / 4;
    chartTicks.push({
      y: py(v).toFixed(1),
      ty: (py(v) + 3).toFixed(1),
      label: tickLabel(v, unit.label),
      dash: Math.abs(v) < 1e-9 ? "0" : "3 4",
    });
  }
  return { chartBars, chartDots, chartLine, chartTicks, unitLabel: unit.label };
}

/* ---- donut ---------------------------------------------------------------- */

export type DonutSeg = { cl: string; label: string; val: string; pctTxt: string; da: string; off: string; tip: string };
export type DonutGeom = { title: string; center: string; sub: string; segs: DonutSeg[] };

type DonutItem = { label: string; val: string; pct: number; cl: string };

/** Vòng donut (r=52, viewBox 132×132) từ items đã có pct. */
export function donutGeometry(title: string, center: string, sub: string, items: DonutItem[]): DonutGeom {
  const C = 2 * Math.PI * 52;
  let cum = 0;
  const segs: DonutSeg[] = items.map((it) => {
    const seg: DonutSeg = {
      cl: it.cl,
      label: it.label,
      val: it.val,
      pctTxt: `${it.pct}%`,
      da: `${Math.max((it.pct * C) / 100 - 2, 0.1).toFixed(1)} ${C.toFixed(1)}`,
      off: (-((cum * C) / 100)).toFixed(1),
      tip: `${it.label} · ${it.pct}%`,
    };
    cum += it.pct;
    return seg;
  });
  return { title, center, sub, segs };
}

/**
 * Nhóm dữ liệu THẬT [{account_name, amount}] thành donut: top 4 + gộp "Khác",
 * chỉ nhận giá trị dương; null nếu không có phát sinh (caller hiển thị empty-state).
 */
export function buildDonut(title: string, sub: string, rows: BreakdownItem[]): DonutGeom | null {
  const positive = (rows || []).filter((r) => (r.amount || 0) > 0);
  const total = positive.reduce((a, r) => a + r.amount, 0);
  if (!(total > 0)) return null;
  const sorted = [...positive].sort((a, b) => b.amount - a.amount);
  let items = sorted;
  if (sorted.length > 5) {
    const top = sorted.slice(0, 4);
    const other = sorted.slice(4).reduce((a, r) => a + r.amount, 0);
    items = [...top, { account_number: null, account_name: "Khác", amount: other }];
  }
  const withPct: DonutItem[] = items.map((r, i) => ({
    label: r.account_name,
    val: viShort(r.amount),
    pct: Math.max(1, Math.round((r.amount / total) * 100)),
    cl: DONUT_PALETTE[i % DONUT_PALETTE.length],
  }));
  return donutGeometry(title, viShort(total), sub, withPct);
}
