import { useState, type CSSProperties } from "react";

/* ============================================================================
 * BankReconcile — Đối chiếu ngân hàng offline (mẫu I–VI).
 * Port khung design từ vn_accounting/frontend/src/pages/bank/BankReconcile.vue.
 *
 * TRUNG THỰC: bản Vue gọi api/misc.get_bank_reconciliation_data (Frappe) để lấy
 * số dư sổ + chứng từ trong kỳ. KeToan CHƯA có endpoint đối chiếu tương ứng, nên
 * đây là DESIGN-REF: bộ lọc hiển thị đủ (chọn TK + kỳ) nhưng nút "Đối chiếu" bị
 * KHOÁ, kèm thông báo trung thực rằng phân hệ cần dữ liệu sao kê / endpoint ở
 * phase sau. KHÔNG bịa số liệu.
 * ========================================================================== */

export type ReconAcct = { account_id: string; account_number: string | null; account_name: string };

const INP: CSSProperties = {
  height: 32,
  border: "1px solid var(--tk-border)",
  borderRadius: 7,
  padding: "0 9px",
  fontSize: 13,
  fontFamily: "inherit",
  background: "var(--tk-surface)",
  color: "var(--tk-text)",
  outline: "none",
};

function monthStartISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}
function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function BankReconcile({ accts }: { accts: ReconAcct[] }) {
  const [bankAccount, setBankAccount] = useState<string>(accts[0]?.account_id ?? "");
  const [fromDate, setFromDate] = useState<string>(monthStartISO());
  const [toDate, setToDate] = useState<string>(todayISO());

  return (
    <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 14 }}>
      {/* thanh lọc: chọn TK + kỳ + (nút đối chiếu khoá) */}
      <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 12, padding: "14px 16px", boxShadow: "var(--tk-shadow)", display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 220, flex: 1 }}>
          <label style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)" }}>Tài khoản ngân hàng</label>
          <select value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} style={INP}>
            {!accts.length && <option value="">Chưa có tài khoản ngân hàng</option>}
            {accts.map((a) => (
              <option key={a.account_id} value={a.account_id}>
                {(a.account_name || a.account_id) + (a.account_number ? ` · ${a.account_number}` : "")}
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          <label style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)" }}>Từ ngày</label>
          <input type="date" className="tk-date" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} style={{ height: 32 }} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          <label style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)" }}>Đến ngày</label>
          <input type="date" className="tk-date" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} style={{ height: 32 }} />
        </div>
        <button
          type="button"
          disabled
          title="Đối chiếu ngân hàng offline — cần dữ liệu sao kê (phase sau)"
          style={{ height: 32, padding: "0 15px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, whiteSpace: "nowrap", opacity: 0.5, cursor: "not-allowed" }}
        >
          Đối chiếu
        </button>
      </div>

      {/* intro trung thực — phân hệ đối chiếu là design-ref, chưa có dữ liệu sao kê */}
      <div style={{ background: "var(--tk-surface)", border: "1px dashed var(--tk-border2)", borderRadius: 12, padding: "34px 20px", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
        <div style={{ width: 40, height: 40, borderRadius: 11, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", display: "grid", placeItems: "center" }}>
          <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h14M3 10h14M3 14h9M15.5 13l1.5 1.5-1.5 1.5" /></svg>
        </div>
        <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Đối chiếu ngân hàng offline (mẫu I–VI)</div>
        <div style={{ fontSize: 12, color: "var(--tk-muted)", maxWidth: 540, lineHeight: 1.6 }}>
          Bảng đối chiếu số dư ngân hàng (I. Số dư theo sổ TK 112 → VI. Chênh lệch) so khớp
          sổ kế toán với sao kê ngân hàng. Phân hệ đang được xây dựng — cần dữ liệu sao kê và
          endpoint đối chiếu ở phase sau; hiện chưa khả dụng, không giả lập số liệu.
        </div>
        <span style={{ marginTop: 4, display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 10px", borderRadius: 99, background: "var(--tk-warning-soft)", color: "var(--tk-warning)", fontSize: "11.5px", fontWeight: 600 }}>
          <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />
          Đang xây dựng
        </span>
      </div>

      {/* ghi chú: đối chiếu ONLINE (Open Banking) — external thật, chưa kết nối */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", border: "1px solid var(--tk-border)", borderRadius: 10, background: "var(--tk-surface)" }}>
        <div style={{ width: 30, height: 30, borderRadius: 8, background: "var(--tk-gray-soft)", color: "var(--tk-muted)", display: "grid", placeItems: "center", flex: "none" }}>
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 8L10 3l7.5 5v1.5h-15zM4 10.5v5M8 10.5v5M12 10.5v5M16 10.5v5M2.5 17h15" /></svg>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: "12.5px", fontWeight: 500 }}>Đối chiếu ngân hàng online (Open Banking)</div>
          <div style={{ fontSize: 11, color: "var(--tk-faint)", marginTop: 1 }}>Tự động đồng bộ sao kê cần kết nối API ngân hàng — thuộc giai đoạn sau</div>
        </div>
        <button type="button" disabled title="Chưa kết nối ngân hàng online — giai đoạn sau" style={{ height: 30, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: 12, fontWeight: 600, opacity: 0.5, cursor: "not-allowed", whiteSpace: "nowrap" }}>
          Kết nối ngân hàng online
        </button>
      </div>
    </div>
  );
}
