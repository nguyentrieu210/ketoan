/* ===========================================================================
 * Tab "Người dùng & vai trò" — KeToan CHƯA có UI quản lý user/role riêng.
 * Giữ khung "đang xây" trung thực (port bố cục UserRoleTab.vue của Toka nhưng
 * KHÔNG bịa dữ liệu / hành động). Khi triển khai sẽ nối REST /companies/:id/users.
 * ========================================================================= */

export function UserRolesTab() {
  return (
    <div>
      {/* Toolbar (vô hiệu hóa — chưa có backend UI) */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220, fontSize: "12.5px", color: "var(--tk-faint)" }}>
          Gán vai trò nghiệp vụ (Kế toán viên · Kế toán trưởng · Quản trị) cho từng tài khoản trong công ty hiện hành (GET /companies/:id/users)
        </div>
        <button
          type="button"
          className="tk-ghost"
          disabled
          style={{ opacity: 0.5, cursor: "default" }}
          title="Phân hệ đang được phát triển"
        >
          + Thêm người dùng
        </button>
      </div>

      {/* Card khung "đang xây" */}
      <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
        <div style={{ padding: "44px 20px", textAlign: "center" }}>
          <div style={{ width: 46, height: 46, borderRadius: 12, background: "var(--tk-surface2)", display: "grid", placeItems: "center", margin: "0 auto 12px", color: "var(--tk-faint)" }}>
            <svg viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 9.2a2.6 2.6 0 100-5.2 2.6 2.6 0 000 5.2zM2.6 16.2c0-2.4 2-4 4.4-4s4.4 1.6 4.4 4M13.4 8.6a2.2 2.2 0 100-4.4M14 12.4c2 .2 3.4 1.7 3.4 3.8" />
            </svg>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 7, justifyContent: "center" }}>
            <span style={{ fontSize: "13.5px", fontWeight: 600 }}>Quản lý người dùng &amp; vai trò</span>
            <span style={{ fontSize: 10, fontWeight: 600, color: "var(--tk-faint)", border: "1px solid var(--tk-border)", borderRadius: 5, padding: "1px 6px" }}>đang xây</span>
          </div>
          <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 6, maxWidth: 480, marginInline: "auto", lineHeight: 1.65 }}>
            Màn này sẽ cho phép gán vai trò cho từng tài khoản đăng nhập trong công ty hiện hành. Hiện tại vai trò được cấp ở tầng hệ thống — chưa có giao diện chỉnh trong ứng dụng.
          </div>
        </div>
      </div>
    </div>
  );
}
