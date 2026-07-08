import { useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore, currentCompany } from "@/stores/company";
import { formatDateVN } from "@/shared/format";
import { DashKpiCard, type KpiCard } from "@/components/dashboard/DashKpiCard";
import { DashChart } from "@/components/dashboard/DashChart";
import { DashAgingCard, type AgingView } from "@/components/dashboard/DashAgingCard";
import { DashDonutCard } from "@/components/dashboard/DashDonutCard";
import { DashChecklist } from "@/components/dashboard/DashChecklist";
import { DashAiPanel, type AiItem } from "@/components/dashboard/DashAiPanel";
import {
  buildChart,
  buildDonut,
  spark,
  fmt,
  viShort,
  deltaTxt,
  AGING_COLORS,
  COST_COLOR,
} from "@/components/dashboard/geometry";
import {
  PERIOD_TABS,
  defaultPeriod,
  periodKey,
  rangeForKind,
  type AgingResp,
  type BreakdownResp,
  type ChecklistResp,
  type KpisResp,
  type PeriodKind,
  type PeriodState,
  type SeriesPoint,
  type SeriesResp,
} from "@/components/dashboard/shared";

/* ============================================================================
 * Dashboard "Tổng quan" — port PIXEL-FAITHFUL từ DashboardPage.vue (Toka).
 * 4 KPI (spark + delta) · chart 12 tháng · 2 aging · 2 donut · panel AI · checklist.
 * Số liệu THẬT qua REST KeToan (X-Company-Id tự gắn ở apiClient). Mỗi khối tự quản
 * 3 state: loading (skeleton shimmer) / error (thử lại) / empty (CTA).
 * ========================================================================== */

const KPI_DEFS = [
  { key: "cash", label: "Tổng tiền (mặt + gửi)", sCl: "var(--tk-primary)", invert: false },
  { key: "receivable", label: "Phải thu khách hàng", sCl: "var(--tk-warning)", invert: false },
  { key: "payable", label: "Phải trả nhà cung cấp", sCl: "var(--tk-muted)", invert: true },
  { key: "inventory", label: "Giá trị tồn kho", sCl: "var(--tk-success)", invert: false },
] as const;

function buildKpis(d: KpisResp): KpiCard[] {
  const meta = d.meta;
  const notes: Record<(typeof KPI_DEFS)[number]["key"], string> = {
    cash: meta.cash_note,
    receivable: `${meta.customers_owing} khách hàng còn nợ`,
    payable: `${meta.suppliers_owing} nhà cung cấp`,
    inventory: meta.inventory_note,
  };
  return KPI_DEFS.map((def) => {
    const b = d[def.key];
    const sp = spark(b.spark ?? [], 88, 30);
    const dp = b.delta_pct;
    const neutral = dp === null || dp === undefined || dp === 0;
    const good = def.invert ? (dp ?? 0) < 0 : (dp ?? 0) > 0;
    return {
      label: def.label,
      value: fmt(b.value ?? 0),
      note: notes[def.key],
      sCl: def.sCl,
      pts: sp.pts,
      dx: sp.dx,
      dy: sp.dy,
      dTxt: deltaTxt(dp),
      dCl: neutral ? "var(--tk-muted)" : good ? "var(--tk-success)" : "var(--tk-danger)",
      dBg: neutral ? "var(--tk-gray-soft)" : good ? "var(--tk-success-soft)" : "var(--tk-danger-soft)",
    };
  });
}

function mapAging(title: string, data: AgingResp): AgingView {
  const total = data.buckets.reduce((s, b) => s + b.amount, 0);
  return {
    title,
    total: fmt(total),
    isEmpty: !(total > 0),
    segs: data.buckets.map((b, i) => ({
      label: b.label,
      val: viShort(b.amount),
      pct: (total > 0 ? Math.round((b.amount / total) * 100) : 0) + "%",
      w: total > 0 ? Math.max(0, (b.amount / total) * 100) : 0,
      cl: AGING_COLORS[i % AGING_COLORS.length],
    })),
  };
}

/** Nhận định rule-based suy TỪ SỐ THẬT (không bịa) — 3 cột panel AI. */
function buildAi(d: KpisResp, series: SeriesPoint[]): AiItem[] {
  const cash = d.cash.value;
  const ar = d.receivable.value;
  const ap = d.payable.value;
  const working = cash + ar - ap;
  const last = series.length ? series[series.length - 1] : null;
  const prof = last?.profit ?? 0;
  return [
    {
      t: "Thanh khoản",
      cl: "var(--tk-primary)",
      br: "1px solid var(--tk-border)",
      txt: `Số dư tiền hiện có ${viShort(cash)}. ${cash >= ap ? "Đủ trang trải công nợ phải trả hiện thời." : "Thấp hơn công nợ phải trả — cần cân đối dòng tiền."}`,
    },
    {
      t: "Công nợ",
      cl: "var(--tk-warning)",
      br: "1px solid var(--tk-border)",
      txt: `Phải thu ${viShort(ar)} từ ${d.meta.customers_owing} khách; phải trả ${viShort(ap)} cho ${d.meta.suppliers_owing} nhà cung cấp. Vốn lưu động ròng ${viShort(working)}.`,
    },
    {
      t: "Kết quả",
      cl: "var(--tk-success)",
      br: "none",
      txt: last
        ? `Lợi nhuận tháng gần nhất ${viShort(prof)}. ${prof >= 0 ? "Đang có lãi." : "Đang lỗ — rà soát chi phí."}`
        : "Chưa đủ dữ liệu 12 tháng để nhận định kết quả kinh doanh.",
    },
  ];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/* ---- Khối lỗi / rỗng dùng lại (phong cách Toka) --------------------------- */
function DashErr({ msg, onRetry, style }: { msg: string; onRetry: () => void; style?: CSSProperties }) {
  return (
    <div className="tk-err" style={style}>
      <span style={{ fontSize: "12.5px", color: "var(--tk-muted)" }}>{msg}</span>
      <button type="button" className="tk-retry" onClick={onRetry}>Thử lại</button>
    </div>
  );
}

/* ========================================================================== */
export default function DashboardPage() {
  const navigate = useNavigate();
  const company = useCompanyStore(currentCompany);
  const currentId = useCompanyStore((s) => s.currentId);

  const [period, setPeriod] = useState<PeriodState>(() => defaultPeriod());
  const [draftFrom, setDraftFrom] = useState(period.from);
  const [draftTo, setDraftTo] = useState(period.to);

  function onTab(kind: PeriodKind) {
    if (kind === "custom") {
      setPeriod((p) => ({ kind: "custom", from: draftFrom || p.from, to: draftTo || p.to }));
      return;
    }
    const r = rangeForKind(kind);
    setPeriod({ kind, ...r });
    setDraftFrom(r.from);
    setDraftTo(r.to);
  }

  function applyCustom() {
    if (draftFrom && draftTo && draftFrom <= draftTo) {
      setPeriod({ kind: "custom", from: draftFrom, to: draftTo });
    } else {
      toast.warning("Từ ngày phải nhỏ hơn hoặc bằng Đến ngày.");
    }
  }

  const pk = periodKey(period);
  const range = { from: period.from, to: period.to };

  const kpisQ = useQuery({
    queryKey: ["dashboard", "kpis", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<KpisResp>("/dashboard/kpis", range),
  });
  const seriesQ = useQuery({
    queryKey: ["dashboard", "series", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<SeriesResp>("/dashboard/revenue-expense-series", { months: 12 }),
  });
  const breakdownQ = useQuery({
    queryKey: ["dashboard", "breakdown", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<BreakdownResp>("/dashboard/breakdown", range),
  });
  const arQ = useQuery({
    queryKey: ["dashboard", "aging", "customer", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<AgingResp>("/dashboard/aging", { party_type: "customer" }),
  });
  const apQ = useQuery({
    queryKey: ["dashboard", "aging", "supplier", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<AgingResp>("/dashboard/aging", { party_type: "supplier" }),
  });
  const checklistQ = useQuery({
    queryKey: ["dashboard", "checklist", currentId, pk],
    enabled: !!currentId,
    queryFn: () => api.get<ChecklistResp>("/dashboard/setup-checklist"),
  });

  const allQueries = [kpisQ, seriesQ, breakdownQ, arQ, apQ, checklistQ];
  function refetchAll() {
    Promise.all(allQueries.map((q) => q.refetch())).then((results) => {
      if (!results.some((r) => r.isError)) toast.success("Đã làm mới số liệu.");
    });
  }

  const updated = kpisQ.dataUpdatedAt ? new Date(kpisQ.dataUpdatedAt) : null;
  const asOf = updated ? `${pad2(updated.getHours())}:${pad2(updated.getMinutes())}` : "—";

  const year = new Date(period.to || period.from).getFullYear();
  const periodSub =
    period.kind === "custom"
      ? `${formatDateVN(period.from)} – ${formatDateVN(period.to)}`
      : (PERIOD_TABS.find((p) => p.value === period.kind)?.label ?? "").toLowerCase();

  const series = seriesQ.data?.items ?? [];
  const chart = seriesQ.data ? buildChart(series) : null;
  const chartSub = chart
    ? `12 tháng gần nhất · đơn vị: ${chart.unitLabel === "tỷ" ? "tỷ đồng" : chart.unitLabel === "tr" ? "triệu đồng" : "nghìn đồng"}`
    : "";

  const donuts = breakdownQ.data
    ? [
        { title: "Doanh thu theo khoản mục", geom: buildDonut("Doanh thu theo khoản mục", periodSub, breakdownQ.data.revenue) },
        { title: "Chi phí theo khoản mục", geom: buildDonut("Chi phí theo khoản mục", periodSub, breakdownQ.data.expense) },
      ]
    : [];

  return (
    <div style={{ maxWidth: 1440, margin: "0 auto" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 18, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-.02em" }}>Tổng quan</h1>
          <div style={{ fontSize: "12.5px", color: "var(--tk-faint)", marginTop: 2 }}>
            {company ? `${company.name} · Dữ liệu năm ${year}` : "Chọn công ty để bắt đầu"}
          </div>
        </div>

        <div style={{ display: "flex", background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 8, padding: 3, gap: 2 }}>
          {PERIOD_TABS.map((p) => (
            <button key={p.value} type="button" className={"tk-seg-btn" + (period.kind === p.value ? " active" : "")} onClick={() => onTab(p.value)}>
              {p.label}
            </button>
          ))}
        </div>

        {period.kind === "custom" && (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input type="date" className="tk-date" value={draftFrom} max={draftTo || undefined} onChange={(e) => setDraftFrom(e.target.value)} aria-label="Từ ngày" />
            <span style={{ fontSize: 12, color: "var(--tk-faint)" }}>→</span>
            <input type="date" className="tk-date" value={draftTo} min={draftFrom || undefined} onChange={(e) => setDraftTo(e.target.value)} aria-label="Đến ngày" />
            <button type="button" className="tk-apply" onClick={applyCustom}>Áp dụng</button>
          </div>
        )}

        <button type="button" className="tk-refresh" title="Làm mới số liệu" onClick={refetchAll}>
          <span>Số liệu tính đến <b style={{ fontWeight: 600, color: "var(--tk-text)" }}>{asOf}</b></span>
          <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M16 10a6 6 0 11-1.8-4.3M16 2.5V6h-3.5" /></svg>
        </button>
      </div>

      {!currentId ? (
        <div className="tk-err" style={{ padding: "40px 20px" }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>Chưa chọn công ty làm việc</div>
          <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 6 }}>Chọn công ty ở thanh trên để xem số liệu tổng quan.</div>
        </div>
      ) : (
        <>
          {/* 4 KPI */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(225px,1fr))", gap: 14 }}>
            {kpisQ.isPending ? (
              Array.from({ length: 4 }).map((_, i) => <div key={i} className="tk-skel" style={{ height: 108, borderRadius: 10 }} />)
            ) : kpisQ.isError || !kpisQ.data ? (
              <DashErr msg="Không tải được số liệu KPI." onRetry={() => void kpisQ.refetch()} style={{ gridColumn: "1/-1" }} />
            ) : (
              buildKpis(kpisQ.data).map((k) => <DashKpiCard key={k.label} k={k} />)
            )}
          </div>

          {/* Chart + aging */}
          <div className="grid gap-[14px] mt-[14px] lg:[grid-template-columns:minmax(0,2fr)_minmax(290px,1fr)]">
            {seriesQ.isPending ? (
              <div className="tk-skel" style={{ minHeight: 290, borderRadius: 10 }} />
            ) : seriesQ.isError ? (
              <DashErr msg="Không tải được biểu đồ doanh thu — chi phí." onRetry={() => void seriesQ.refetch()} style={{ minHeight: 290 }} />
            ) : chart ? (
              <DashChart chart={chart} sub={chartSub} costColor={COST_COLOR} asOf={asOf} />
            ) : (
              <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "16px 18px", boxShadow: "var(--tk-shadow)", display: "flex", flexDirection: "column" }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>Doanh thu — Chi phí — Lợi nhuận</div>
                <div style={{ flex: 1, display: "grid", placeItems: "center", padding: "28px 0" }}>
                  <div style={{ textAlign: "center", maxWidth: 340 }}>
                    <div style={{ width: 44, height: 44, borderRadius: 12, background: "var(--tk-surface2)", display: "grid", placeItems: "center", margin: "0 auto 12px", color: "var(--tk-faint)" }}>
                      <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round"><path d="M4.5 16.5v-6M9.5 16.5v-12M14.5 16.5v-8.5M2.5 18.2h15" /></svg>
                    </div>
                    <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Chưa có phát sinh doanh thu, chi phí</div>
                    <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", lineHeight: 1.6, marginTop: 5 }}>Biểu đồ 12 tháng sẽ hiển thị ngay khi có chứng từ được ghi sổ.</div>
                    <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 14 }}>
                      <button type="button" className="tk-cta" onClick={() => navigate("/chung-tu/moi")}>Nhập chứng từ</button>
                      <button type="button" className="tk-ghost" onClick={() => navigate("/so-du-ban-dau")}>Số dư đầu kỳ</button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {[
                { q: arQ, title: "Nợ phải thu theo tuổi nợ" },
                { q: apQ, title: "Nợ phải trả theo tuổi nợ" },
              ].map(({ q, title }) =>
                q.isPending || !q.data ? (
                  q.isError ? (
                    <DashErr key={title} msg={`Không tải được ${title.toLowerCase()}.`} onRetry={() => void q.refetch()} style={{ flex: 1 }} />
                  ) : (
                    <div key={title} className="tk-skel" style={{ flex: 1, minHeight: 130, borderRadius: 10 }} />
                  )
                ) : (
                  <DashAgingCard key={title} ag={mapAging(title, q.data)} asOf={asOf} />
                ),
              )}
            </div>
          </div>

          {/* 2 donut */}
          <div className="grid gap-[14px] mt-[14px] sm:grid-cols-2">
            {breakdownQ.isPending ? (
              Array.from({ length: 2 }).map((_, i) => <div key={i} className="tk-skel" style={{ minHeight: 170, borderRadius: 10 }} />)
            ) : breakdownQ.isError ? (
              <DashErr msg="Không tải được cơ cấu doanh thu / chi phí theo khoản mục." onRetry={() => void breakdownQ.refetch()} style={{ gridColumn: "1/-1" }} />
            ) : (
              donuts.map((dn) =>
                dn.geom ? (
                  <DashDonutCard key={dn.title} dn={dn.geom} asOf={asOf} />
                ) : (
                  <div key={dn.title} style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "15px 18px", boxShadow: "var(--tk-shadow)" }}>
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
                      <span style={{ fontSize: "13.5px", fontWeight: 600 }}>{dn.title}</span>
                      <span style={{ fontSize: 11, color: "var(--tk-faint)" }}>Số liệu tính đến {asOf} ↻</span>
                    </div>
                    <div style={{ display: "grid", placeItems: "center", minHeight: 128 }}>
                      <div style={{ textAlign: "center" }}>
                        <div style={{ fontSize: "12.5px", color: "var(--tk-muted)" }}>Chưa có phát sinh trong kỳ ({periodSub})</div>
                        <button type="button" className="tk-ghost" style={{ marginTop: 10 }} onClick={() => navigate("/chung-tu/moi")}>Nhập chứng từ</button>
                      </div>
                    </div>
                  </div>
                ),
              )
            )}
          </div>

          {/* Panel Trợ lý AI (nhận định rule-based từ số thật) */}
          {kpisQ.data && (
            <DashAiPanel items={buildAi(kpisQ.data, series)} asOf={asOf} onDeep={() => navigate("/bao-cao")} />
          )}
        </>
      )}

      {/* Checklist thiết lập (nổi góc phải-dưới) */}
      {currentId && <DashChecklist data={checklistQ.data} />}
    </div>
  );
}
