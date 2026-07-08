import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatDateVN, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Kỳ kế toán + Khóa sổ — port 1:1 từ vn_accounting gl/ClosingTab.vue (design Toka,
 * inline-style + --tk-*, base 13.5px). Wiring REST KeToan:
 *   GET  /books-closing → {closed_until_date, auto_close_enabled, auto_close_offset_days, log[]}
 *   POST /books-closing/close {closed_until_date} · /open {reason} · PATCH /auto
 *   GET  /periods · POST /periods/:id/close · /open {reason}
 * ========================================================================== */

type ClosingLog = { id: string; action: string; closing_date: string; period_id: string | null; reason: string | null; executed_by: string; executed_at: string };
type ClosingResp = { company_id: string; closed_until_date: string | null; auto_close_enabled: boolean; auto_close_offset_days: number; updated_at: string | null; log: ClosingLog[] };
type Period = { id: string; period_type: string; period_no: number; start_date: string; end_date: string; status: string };

const ACTION_LABEL: Record<string, { l: string; locked: boolean }> = {
  close: { l: "Khóa sổ", locked: true },
  unlock: { l: "Bỏ khóa sổ", locked: false },
  auto_close: { l: "Khóa sổ tự động", locked: true },
  close_period: { l: "Đóng kỳ", locked: true },
  open_period: { l: "Mở kỳ", locked: false },
};
function endOfPrevQuarter(): string {
  const d = new Date();
  const q = Math.floor(d.getMonth() / 3);
  const y = q === 0 ? d.getFullYear() - 1 : d.getFullYear();
  const endMonth = q === 0 ? 12 : q * 3;
  const last = new Date(y, endMonth, 0).getDate();
  return `${y}-${String(endMonth).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
}

export default function PeriodsPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);

  const [lockNew, setLockNew] = useState<string>(endOfPrevQuarter());
  const [lockStep, setLockStep] = useState(false);
  const [unlockStep, setUnlockStep] = useState(false);
  const [unlockReason, setUnlockReason] = useState("");
  const [busy, setBusy] = useState(false);

  const closingQuery = useQuery({
    queryKey: ["books-closing", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<ClosingResp>("/books-closing"),
  });
  const closing = closingQuery.data;
  const lockCur = closing?.closed_until_date ?? null;

  const periodsQuery = useQuery({
    queryKey: ["periods", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<{ items: Period[] }>("/periods"),
  });
  const periods = periodsQuery.data?.items ?? [];

  // Đếm chứng từ sẽ bị khóa (posting_date ≤ lockNew, sau ngày khóa hiện hành) theo loại.
  const countQuery = useQuery({
    queryKey: ["lock-count", currentId, lockNew, lockCur],
    enabled: !!currentId && !!lockNew,
    queryFn: async () => {
      const types = [
        { key: "RV", label: "Phiếu thu" }, { key: "PV", label: "Phiếu chi" },
        { key: "JV", label: "NVK" }, { key: "SI", label: "Bán hàng" }, { key: "PI", label: "Mua hàng" },
      ];
      return Promise.all(types.map(async (t) => {
        const q: Record<string, unknown> = { voucher_type: t.key, to: lockNew, limit: 1 };
        if (lockCur) q.from = lockCur;
        const r = await api.get<{ total: number }>("/vouchers", q);
        return { label: t.label, n: r.total ?? 0 };
      }));
    },
  });
  const breakdown = countQuery.data ?? [];
  const lockCount = breakdown.reduce((a, b) => a + b.n, 0);
  const maxN = Math.max(1, ...breakdown.map((b) => b.n));

  async function doLock() {
    if (!lockNew) return;
    setBusy(true);
    try {
      await api.post("/books-closing/close", { closed_until_date: lockNew });
      toast.success(`Đã khóa sổ đến ${formatDateVN(lockNew)}.`);
      setLockStep(false);
      void qc.invalidateQueries({ queryKey: ["books-closing", currentId] });
      void qc.invalidateQueries({ queryKey: ["lock-count", currentId] });
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không khóa sổ được."));
    } finally { setBusy(false); }
  }
  async function doUnlock() {
    if (!unlockReason.trim()) { toast.warning("Vui lòng nhập lý do bỏ khóa sổ (bắt buộc)."); return; }
    setBusy(true);
    try {
      await api.post("/books-closing/open", { reason: unlockReason.trim(), closed_until_date: null });
      toast.success("Đã bỏ khóa sổ.");
      setUnlockStep(false); setUnlockReason("");
      void qc.invalidateQueries({ queryKey: ["books-closing", currentId] });
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không bỏ khóa sổ được."));
    } finally { setBusy(false); }
  }
  async function toggleAuto() {
    setBusy(true);
    try {
      await api.patch("/books-closing/auto", { auto_close_enabled: !closing?.auto_close_enabled });
      void qc.invalidateQueries({ queryKey: ["books-closing", currentId] });
    } catch (e) { toast.error(voucherErrorMessage(e, "Không đổi được khóa tự động.")); }
    finally { setBusy(false); }
  }
  async function saveOffset(n: number) {
    try {
      await api.patch("/books-closing/auto", { auto_close_offset_days: Math.max(0, n) });
      void qc.invalidateQueries({ queryKey: ["books-closing", currentId] });
      toast.success(`Đã lưu: trễ ${Math.max(0, n)} ngày.`);
    } catch (e) { toast.error(voucherErrorMessage(e, "Không lưu được.")); }
  }
  async function togglePeriod(p: Period) {
    setBusy(true);
    try {
      if (p.status === "open") {
        await api.post(`/periods/${p.id}/close`, {});
        toast.success(`Đã đóng kỳ ${p.period_no}.`);
      } else {
        const reason = window.prompt("Lý do mở lại kỳ (bắt buộc):");
        if (!reason || !reason.trim()) { setBusy(false); return; }
        await api.post(`/periods/${p.id}/open`, { reason: reason.trim() });
        toast.success(`Đã mở kỳ ${p.period_no}.`);
      }
      void qc.invalidateQueries({ queryKey: ["periods", currentId] });
    } catch (e) { toast.error(voucherErrorMessage(e, "Không đổi được trạng thái kỳ.")); }
    finally { setBusy(false); }
  }

  const card: React.CSSProperties = { background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)" };
  const th: React.CSSProperties = { padding: "6px 12px", background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)" };
  const btnGhost: React.CSSProperties = { height: 36, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: 13, cursor: "pointer", fontFamily: "inherit" };

  const logRows = useMemo(() => closing?.log ?? [], [closing]);

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto", padding: "20px 24px 40px", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 320px", gap: 14, alignItems: "start" }} className="tk-periods-grid">
          {/* Cột trái */}
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Card khóa sổ */}
            <div style={{ ...card, padding: 20 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>Khóa sổ kỳ kế toán</div>
              <div style={{ fontSize: 12, color: "var(--tk-muted)", marginTop: 3 }}>Chứng từ có ngày hạch toán ≤ ngày khóa sẽ không thể thêm, sửa, xóa.</div>
              {/* Timeline */}
              <div style={{ display: "flex", alignItems: "center", gap: 0, marginTop: 26, padding: "0 8px" }}>
                <div style={{ textAlign: "center", flex: "none" }}>
                  <div style={{ width: 14, height: 14, borderRadius: 99, background: "var(--tk-locked)", margin: "0 auto", boxShadow: "0 0 0 4px var(--tk-locked-soft)" }} />
                  <div style={{ fontSize: 11, color: "var(--tk-muted)", marginTop: 9 }}>Đang khóa đến</div>
                  <div style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{lockCur ? formatDateVN(lockCur) : "Chưa khóa"}</div>
                </div>
                <div style={{ flex: 1, position: "relative", height: 14, margin: "0 6px 38px" }}>
                  <div style={{ position: "absolute", top: 6, left: 0, right: 0, height: 3, borderRadius: 99, background: "var(--tk-locked-soft)" }} />
                  <div style={{ position: "absolute", top: -13, left: "50%", transform: "translateX(-50%)", fontSize: 11, fontWeight: 600, color: "var(--tk-locked)", background: "var(--tk-locked-soft)", borderRadius: 99, padding: "2px 9px", whiteSpace: "nowrap" }}>{lockCount} chứng từ sẽ bị khóa</div>
                </div>
                <div style={{ textAlign: "center", flex: "none" }}>
                  <div style={{ width: 14, height: 14, borderRadius: 99, background: "var(--tk-surface)", border: "2.5px solid var(--tk-locked)", margin: "0 auto" }} />
                  <div style={{ fontSize: 11, color: "var(--tk-muted)", marginTop: 8 }}>Ngày khóa mới</div>
                  <input type="date" value={lockNew} onChange={(e) => { setLockNew(e.target.value); setLockStep(false); }}
                    style={{ width: 130, height: 28, border: "1px solid var(--tk-locked)", borderRadius: 7, padding: "0 8px", fontSize: 13, fontWeight: 600, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", textAlign: "center", marginTop: 3 }} />
                </div>
              </div>
              {/* Warning */}
              <div style={{ display: "flex", alignItems: "flex-start", gap: 9, marginTop: 20, padding: "10px 13px", background: "var(--tk-warning-soft)", borderRadius: 9 }}>
                <svg viewBox="0 0 20 20" width={14} height={14} style={{ flex: "none", marginTop: 1 }} fill="none" stroke="var(--tk-warning)" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M10 7v4M10 13.8v.1M2.5 16.5L10 3l7.5 13.5z" /></svg>
                <span style={{ fontSize: 12, color: "var(--tk-muted)", lineHeight: 1.55 }}>Người có quyền "Bỏ khóa sổ" (Kế toán trưởng) mới mở lại được kỳ đã khóa. Mọi lần khóa / bỏ khóa đều ghi vào lịch sử bên dưới.</span>
              </div>
              {/* Actions */}
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
                {!lockStep && !unlockStep && (
                  <>
                    <button disabled={busy} onClick={() => setLockStep(true)}
                      style={{ display: "flex", alignItems: "center", gap: 8, height: 36, padding: "0 16px", border: "none", borderRadius: 8, background: "var(--tk-locked)", color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1, fontFamily: "inherit" }}>
                      <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 9V6.5a3.5 3.5 0 017 0V9M5 9h10v7.5H5z" /></svg>
                      Khóa sổ đến {formatDateVN(lockNew)}
                    </button>
                    {lockCur && <button disabled={busy} onClick={() => setUnlockStep(true)} style={btnGhost}>Bỏ khóa sổ…</button>}
                  </>
                )}
                {lockStep && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", border: "1.5px solid var(--tk-locked)", borderRadius: 10, background: "var(--tk-locked-soft)", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--tk-locked)" }}>Xác nhận khóa {lockCount} chứng từ đến {formatDateVN(lockNew)}? Bước 2/2</span>
                    <button disabled={busy} onClick={() => void doLock()} style={{ height: 30, padding: "0 13px", border: "none", borderRadius: 7, background: "var(--tk-locked)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer" }}>{busy ? "Đang khóa…" : "Xác nhận khóa"}</button>
                    <button onClick={() => setLockStep(false)} style={{ height: 30, padding: "0 11px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", cursor: "pointer" }}>Hủy</button>
                  </div>
                )}
                {unlockStep && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", border: "1.5px solid var(--tk-border2)", borderRadius: 10, background: "var(--tk-gray-soft)", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--tk-muted)" }}>Bỏ khóa sổ (đang khóa đến {lockCur ? formatDateVN(lockCur) : "—"})? Bước 2/2</span>
                    <input value={unlockReason} onChange={(e) => setUnlockReason(e.target.value)} placeholder="Lý do bỏ khóa (bắt buộc)"
                      style={{ width: 240, height: 30, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 8px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" }} />
                    <button disabled={busy} onClick={() => void doUnlock()} style={{ height: 30, padding: "0 13px", border: "none", borderRadius: 7, background: "var(--tk-locked)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer" }}>{busy ? "Đang bỏ khóa…" : "Xác nhận bỏ khóa"}</button>
                    <button onClick={() => { setUnlockStep(false); setUnlockReason(""); }} style={{ height: 30, padding: "0 11px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", cursor: "pointer" }}>Hủy</button>
                  </div>
                )}
              </div>
            </div>

            {/* Lịch sử */}
            <div style={{ ...card, overflow: "hidden" }}>
              <div style={{ padding: "13px 16px", borderBottom: "1px solid var(--tk-border)", fontSize: 13, fontWeight: 600 }}>Lịch sử khóa / bỏ khóa sổ</div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: "12.5px" }}>
                  <thead><tr><th style={th}>Thời điểm</th><th style={th}>Người</th><th style={th}>Hành động</th><th style={th}>Khóa đến</th><th style={th}>Lý do</th></tr></thead>
                  <tbody>
                    {logRows.map((h) => {
                      const a = ACTION_LABEL[h.action] ?? { l: h.action, locked: true };
                      return (
                        <tr key={h.id}>
                          <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontVariantNumeric: "tabular-nums", color: "var(--tk-muted)", whiteSpace: "nowrap" }}>{new Date(h.executed_at).toLocaleString("vi-VN")}</td>
                          <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontWeight: 500 }}>{h.executed_by === "system" ? "Hệ thống (tự động)" : h.executed_by}</td>
                          <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)" }}>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 21, padding: "0 9px", borderRadius: 99, fontSize: 11, fontWeight: 600, background: a.locked ? "var(--tk-locked-soft)" : "var(--tk-gray-soft)", color: a.locked ? "var(--tk-locked)" : "var(--tk-muted)" }}>
                              <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{a.l}
                            </span>
                          </td>
                          <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{h.closing_date ? formatDateVN(h.closing_date) : "—"}</td>
                          <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", color: "var(--tk-muted)" }}>{h.reason ?? "—"}</td>
                        </tr>
                      );
                    })}
                    {logRows.length === 0 && <tr><td colSpan={5} style={{ padding: 16, borderBottom: "1px solid var(--tk-border)", color: "var(--tk-faint)", textAlign: "center" }}>{closingQuery.isLoading ? "Đang tải…" : "Chưa có lần khóa / bỏ khóa sổ nào"}</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Bảng kỳ đóng/mở (KeToan) */}
            <div style={{ ...card, overflow: "hidden" }}>
              <div style={{ padding: "13px 16px", borderBottom: "1px solid var(--tk-border)", fontSize: 13, fontWeight: 600 }}>Kỳ kế toán (đóng / mở)</div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: "12.5px" }}>
                  <thead><tr><th style={th}>Kỳ</th><th style={th}>Từ</th><th style={th}>Đến</th><th style={th}>Trạng thái</th><th style={{ ...th, textAlign: "right" }}>Thao tác</th></tr></thead>
                  <tbody>
                    {periods.filter((p) => p.period_type === "month").map((p) => (
                      <tr key={p.id}>
                        <td style={{ padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", fontWeight: 500 }}>Tháng {p.period_no}</td>
                        <td style={{ padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", fontVariantNumeric: "tabular-nums" }}>{formatDateVN(p.start_date)}</td>
                        <td style={{ padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", fontVariantNumeric: "tabular-nums" }}>{formatDateVN(p.end_date)}</td>
                        <td style={{ padding: "7px 12px", borderBottom: "1px solid var(--tk-border)" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 20, padding: "0 8px", borderRadius: 99, fontSize: 11, fontWeight: 600, background: p.status === "closed" ? "var(--tk-locked-soft)" : "var(--tk-success-soft)", color: p.status === "closed" ? "var(--tk-locked)" : "var(--tk-success)" }}>
                            <span style={{ width: 5, height: 5, borderRadius: 99, background: "currentColor" }} />{p.status === "closed" ? "Đã đóng" : "Đang mở"}
                          </span>
                        </td>
                        <td style={{ padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "right" }}>
                          <button disabled={busy} onClick={() => void togglePeriod(p)} style={{ height: 26, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "11.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{p.status === "closed" ? "Mở kỳ" : "Đóng kỳ"}</button>
                        </td>
                      </tr>
                    ))}
                    {periods.length === 0 && <tr><td colSpan={5} style={{ padding: 16, borderBottom: "1px solid var(--tk-border)", color: "var(--tk-faint)", textAlign: "center" }}>Chưa có kỳ kế toán.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Cột phải */}
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Khóa tự động */}
            <div style={{ ...card, padding: 16 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Khóa sổ tự động</span>
                <button onClick={() => void toggleAuto()} disabled={busy} style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0 }}>
                  <span style={{ display: "block", width: 34, height: 19, borderRadius: 99, position: "relative", transition: "background .15s", background: closing?.auto_close_enabled ? "var(--tk-locked)" : "var(--tk-border2)" }}>
                    <span style={{ position: "absolute", top: 2, width: 15, height: 15, borderRadius: 99, background: "#fff", boxShadow: "0 1px 2px rgba(0,0,0,.25)", transition: "left .15s", left: closing?.auto_close_enabled ? 17 : 2 }} />
                  </span>
                </button>
              </div>
              <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 4, lineHeight: 1.5 }}>Tự động khóa chứng từ đến hết ngày hôm trước theo lịch (chạy hàng ngày).</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 12, opacity: closing?.auto_close_enabled ? 1 : 0.45 }}>
                <div>
                  <label style={{ display: "block", fontSize: 11, fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4 }}>Chu kỳ</label>
                  <input value="Hàng ngày" disabled style={{ width: "100%", height: 30, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 8px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "not-allowed" }} />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 11, fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4 }}>Trễ (ngày)</label>
                  <input type="number" min={0} defaultValue={closing?.auto_close_offset_days ?? 0} disabled={!closing?.auto_close_enabled} key={closing?.auto_close_offset_days ?? 0}
                    onBlur={(e) => void saveOffset(parseInt(e.target.value, 10) || 0)}
                    style={{ width: "100%", height: 30, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 8px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", fontVariantNumeric: "tabular-nums" }} />
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 12, fontSize: "11.5px", color: closing?.auto_close_enabled ? "var(--tk-success)" : "var(--tk-faint)" }}>
                <span style={{ width: 7, height: 7, borderRadius: 99, background: "currentColor" }} />
                {closing?.auto_close_enabled ? `Đang bật — mỗi ngày tự khóa đến hết ${closing.auto_close_offset_days || 0} ngày trước` : "Đang tắt — khóa thủ công khi cần"}
              </div>
            </div>
            {/* Breakdown */}
            <div style={{ ...card, padding: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 9 }}>{lockCount} chứng từ trong kỳ sẽ khóa</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {breakdown.map((b) => (
                  <div key={b.label} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 12 }}>
                    <span style={{ color: "var(--tk-muted)", width: 88, flex: "none" }}>{b.label}</span>
                    <span style={{ flex: 1, height: 6, borderRadius: 99, background: "var(--tk-surface2)", overflow: "hidden" }}>
                      <span style={{ display: "block", height: "100%", borderRadius: 99, background: "var(--tk-locked)", opacity: 0.7, width: `${Math.round((b.n / maxN) * 100)}%` }} />
                    </span>
                    <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600, width: 26, textAlign: "right" }}>{b.n}</span>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 11, color: "var(--tk-faint)", marginTop: 11 }}>Kỳ khóa: {lockCur ? formatDateVN(lockCur) : "đầu kỳ"} — {formatDateVN(lockNew)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
