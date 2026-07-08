/* ============================================================================
 * BankTable — bảng chứng từ tiền gửi (TK 112).
 * Port 1:1 từ vn_accounting/frontend/src/pages/bank/BankTable.vue (design MISA §15).
 * Dữ liệu THẬT suy từ REST KeToan /gl (phát sinh chạm TK 112). 3 state trung thực:
 * loading / error (thử lại) / empty (CTA lập UNC). Cột: Số CT · Ngày · TK · Đối tượng
 * · Diễn giải · Thu (Nợ 112) · Chi (Có 112) · Trạng thái.
 * ========================================================================== */

export type BankTableRow = {
  id: string;
  /** voucher_id để mở chi tiết chứng từ (khác id GL entry dùng làm React key). */
  voucherId: string;
  so: string;
  ngay: string;
  tk: string;
  dt: string;
  dg: string;
  thu: string;
  chi: string;
  st: string;
  stCl: string;
  stBg: string;
  locked: boolean;
};

const HEAD_TH: React.CSSProperties = {
  position: "sticky",
  top: 0,
  zIndex: 3,
  background: "var(--tk-surface2)",
  borderBottom: "1px solid var(--tk-border)",
  fontSize: "11.5px",
  fontWeight: 600,
  color: "var(--tk-muted)",
};

export function BankTable({
  rows,
  loading = false,
  error = "",
  count = 0,
  totThu = "0",
  totChi = "0",
  onRowClick,
  onRetry,
  onAdd,
}: {
  rows: BankTableRow[];
  loading?: boolean;
  error?: string;
  count?: number;
  totThu?: string;
  totChi?: string;
  onRowClick: (r: BankTableRow) => void;
  onRetry: () => void;
  onAdd: () => void;
}) {
  return (
    <div style={{ marginTop: 12, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
      <div style={{ overflow: "auto", maxHeight: "calc(100vh - 396px)", minHeight: 280 }}>
        <table style={{ width: "100%", minWidth: 1050, borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
          <thead>
            <tr>
              <th style={{ ...HEAD_TH, padding: "7px 14px", textAlign: "left" }}>Số chứng từ</th>
              <th style={{ ...HEAD_TH, padding: "7px 12px", textAlign: "left" }}>Ngày HT</th>
              <th style={{ ...HEAD_TH, padding: "7px 12px", textAlign: "left" }}>TK ngân hàng</th>
              <th style={{ ...HEAD_TH, padding: "7px 12px", textAlign: "left" }}>Đối tượng</th>
              <th style={{ ...HEAD_TH, padding: "7px 12px", textAlign: "left" }}>Diễn giải</th>
              <th style={{ ...HEAD_TH, padding: "7px 12px", textAlign: "right" }}>Thu</th>
              <th style={{ ...HEAD_TH, padding: "7px 12px", textAlign: "right" }}>Chi</th>
              <th style={{ ...HEAD_TH, padding: "7px 14px", textAlign: "left" }}>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} style={{ padding: "18px 14px", color: "var(--tk-faint)", fontSize: "12.5px" }}>
                  <span className="bk-spin" style={{ display: "inline-block", width: 12, height: 12, border: "2px solid var(--tk-border2)", borderTopColor: "var(--tk-primary)", borderRadius: 99, verticalAlign: -2, marginRight: 7 }} />
                  Đang tải dữ liệu…
                </td>
              </tr>
            ) : error ? (
              <tr>
                <td colSpan={8} style={{ padding: "24px 14px", textAlign: "center" }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "var(--tk-danger)" }}>Không tải được chứng từ tiền gửi</div>
                  <div style={{ fontSize: "11.5px", color: "var(--tk-muted)", marginTop: 3 }}>{error}</div>
                  <button type="button" className="tk-retry" style={{ marginTop: 9 }} onClick={onRetry}>Thử lại</button>
                </td>
              </tr>
            ) : !rows.length ? (
              <tr>
                <td colSpan={8} style={{ padding: "26px 14px", textAlign: "center" }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "var(--tk-text)" }}>Chưa có chứng từ tiền gửi</div>
                  <div style={{ fontSize: "11.5px", color: "var(--tk-muted)", marginTop: 3 }}>Lập Báo có / UNC đầu tiên để bắt đầu theo dõi tiền gửi ngân hàng</div>
                  <button type="button" className="tk-cta" style={{ marginTop: 9 }} onClick={onAdd}>Chi tiền gửi (UNC)</button>
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="bk-row" style={{ cursor: "pointer" }} onClick={() => onRowClick(r)}>
                  <td style={{ padding: "8px 14px", borderBottom: "1px solid var(--tk-border)" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      {r.locked && (
                        <svg viewBox="0 0 20 20" width="12" height="12" style={{ flex: "none", color: "var(--tk-locked)" }} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 9V6.5a3.5 3.5 0 017 0V9M5 9h10v7.5H5z" /></svg>
                      )}
                      <span style={{ fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>{r.so}</span>
                    </span>
                  </td>
                  <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>{r.ngay}</td>
                  <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", color: "var(--tk-muted)", fontSize: "12.5px", whiteSpace: "nowrap" }}>{r.tk}</td>
                  <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", maxWidth: 210, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 500 }}>{r.dt}</td>
                  <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", maxWidth: 270, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--tk-muted)" }}>{r.dg}</td>
                  <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 500, color: "var(--tk-success)" }}>{r.thu}</td>
                  <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{r.chi}</td>
                  <td style={{ padding: "8px 14px", borderBottom: "1px solid var(--tk-border)" }}>
                    <span style={{ background: r.stBg, color: r.stCl, display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, fontSize: "11.5px", fontWeight: 600, whiteSpace: "nowrap" }}>
                      <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />
                      {r.st}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "9px 16px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "12.5px" }}>
        <span style={{ color: "var(--tk-muted)" }}>{count} chứng từ gần nhất</span>
        <span style={{ display: "flex", gap: 18, fontVariantNumeric: "tabular-nums" }}>
          <span style={{ color: "var(--tk-muted)" }}>Tổng thu: <b style={{ fontWeight: 600, color: "var(--tk-success)" }}>{totThu}</b></span>
          <span style={{ color: "var(--tk-muted)" }}>Tổng chi: <b style={{ fontWeight: 600, color: "var(--tk-text)" }}>{totChi}</b></span>
        </span>
      </div>
    </div>
  );
}
