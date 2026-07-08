/* ============================================================================
 * BankAccountCards — thẻ số dư tài khoản ngân hàng (TK 112).
 * Port 1:1 từ vn_accounting/frontend/src/pages/bank/BankAccountCards.vue
 * (design MISA §15 Tiền gửi). Số dư THẬT lấy từ REST KeToan /trial-balance
 * (closing_debit của các TK 112*). 4 state trung thực: loading / error / empty / data.
 * ========================================================================== */

export type BankAcct = { key: string; bank: string; num: string; val: string };

export function BankAccountCards({
  accts,
  asOf,
  loading = false,
  error = "",
  onRefresh,
  onSetup,
}: {
  accts: BankAcct[];
  asOf?: string;
  loading?: boolean;
  error?: string;
  onRefresh: () => void;
  onSetup: () => void;
}) {
  // loading: skeleton 3 thẻ đúng khung design
  if (loading) {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 14 }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "13px 16px", boxShadow: "var(--tk-shadow)" }}>
            <div className="tk-skel" style={{ height: 12, width: "60%", borderRadius: 5 }} />
            <div className="tk-skel" style={{ height: 22, width: "45%", borderRadius: 5, marginTop: 10 }} />
            <div className="tk-skel" style={{ height: 10, width: "70%", borderRadius: 5, marginTop: 8 }} />
          </div>
        ))}
      </div>
    );
  }

  // error: thông báo + thử lại
  if (error) {
    return (
      <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "18px 20px", boxShadow: "var(--tk-shadow)", display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ width: 34, height: 34, borderRadius: 9, background: "var(--tk-danger-soft)", color: "var(--tk-danger)", display: "grid", placeItems: "center", flex: "none" }}>
          <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M10 7v4M10 13.8v.1M2.5 16.5L10 3l7.5 13.5z" /></svg>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>Không tải được số dư ngân hàng</div>
          <div style={{ fontSize: "11.5px", color: "var(--tk-muted)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{error}</div>
        </div>
        <button type="button" className="tk-retry" style={{ marginTop: 0 }} onClick={onRefresh}>Thử lại</button>
      </div>
    );
  }

  // empty: chưa khai báo tài khoản ngân hàng
  if (!accts.length) {
    return (
      <div style={{ background: "var(--tk-surface)", border: "1px dashed var(--tk-border2)", borderRadius: 10, padding: "22px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
        <div style={{ width: 38, height: 38, borderRadius: 10, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", display: "grid", placeItems: "center" }}>
          <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 8L10 3l7.5 5v1.5h-15zM4 10.5v5M8 10.5v5M12 10.5v5M16 10.5v5M2.5 17h15" /></svg>
        </div>
        <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Chưa có tài khoản ngân hàng</div>
        <div style={{ fontSize: 12, color: "var(--tk-muted)" }}>Khai báo tài khoản chi tiết TK 112 để theo dõi số dư từng ngân hàng</div>
        <button type="button" className="tk-cta" style={{ marginTop: 2 }} onClick={onSetup}>Mở danh mục tài khoản</button>
      </div>
    );
  }

  // data: thẻ số dư thật
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 14 }} className="bk-cards">
      {accts.map((a) => (
        <div key={a.key} style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "13px 16px", boxShadow: "var(--tk-shadow)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: "12.5px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.bank}</span>
            <span style={{ fontSize: 11, color: "var(--tk-faint)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{a.num}</span>
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 6 }}>
            <span style={{ fontSize: 20, fontWeight: 600, fontVariantNumeric: "tabular-nums", letterSpacing: "-.01em", color: "var(--tk-primary)" }}>{a.val}</span>
          </div>
          <div style={{ fontSize: 11, color: "var(--tk-faint)", marginTop: 3 }}>
            Số dư đến {asOf || "—"}{" "}
            <button type="button" className="bk-reflink" title="Làm mới số dư" style={{ border: "none", background: "transparent", color: "var(--tk-primary)", cursor: "pointer", padding: 0, fontSize: 11 }} onClick={onRefresh}>↻</button>{" "}
            · sổ kế toán TK 112
          </div>
        </div>
      ))}
    </div>
  );
}
