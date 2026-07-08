import { useState } from "react";
import { ApprovalRulesTab } from "@/components/admin/ApprovalRulesTab";
import { UserRolesTab } from "@/components/admin/UserRolesTab";

/* ===========================================================================
 * Quản trị hệ thống — workspace nhiều tab, restyle theo phong cách bản Vue
 * (AdminPage.vue: h1 + subtitle + thanh tab gạch chân + biến --tk-*).
 * Tab "Hạn mức duyệt" giữ nguyên nghiệp vụ CRUD approval_rules (doc 45 §7A.5);
 * tab "Người dùng & vai trò" để khung "đang xây" trung thực (KeToan chưa có UI).
 * Route /quan-tri.
 * ========================================================================= */

const TABS = [
  { key: "rules", label: "Hạn mức duyệt" },
  { key: "users", label: "Người dùng & vai trò" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function AdminApprovalRulesPage() {
  const [tab, setTab] = useState<TabKey>("rules");

  return (
    <div style={{ maxWidth: 1080, margin: "0 auto" }}>
      <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-.02em" }}>Quản trị hệ thống</h1>
      <div style={{ fontSize: "12.5px", color: "var(--tk-faint)", marginTop: 2 }}>
        Hạn mức duyệt chứng từ · Người dùng &amp; vai trò
      </div>

      {/* Thanh tab (gạch chân — AdminPage.vue) */}
      <div style={{ display: "flex", gap: 4, marginTop: 16, borderBottom: "1px solid var(--tk-border)" }}>
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            style={{
              height: 36, padding: "0 13px", border: "none", background: "transparent",
              fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", marginBottom: -1,
              color: tab === t.key ? "var(--tk-primary)" : "var(--tk-muted)",
              borderBottom: tab === t.key ? "2px solid var(--tk-primary)" : "2px solid transparent",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div style={{ marginTop: 16 }}>
        {tab === "rules" ? <ApprovalRulesTab /> : <UserRolesTab />}
      </div>
    </div>
  );
}
