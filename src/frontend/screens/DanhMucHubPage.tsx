import type { CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueries } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";

/* ============================================================================
 * Danh mục (hub) — port 1:1 từ vn_accounting masters/MasterHub.vue (design Toka,
 * inline-style + --tk-*, base 13.5px). Grid thẻ nhóm theo chủ đề + bảng quy tắc
 * đánh số chứng từ. Wiring REST KeToan:
 *   GET /accounts (đếm), GET /parties?party_type=… (đếm), GET /sequences (quy tắc số).
 * Các danh mục chưa có endpoint KeToan → count "—", bấm báo "đang phát triển".
 * ========================================================================== */

type SeqItem = { voucher_type: string; label: string; prefix: string; next_no: number; format: string; preview: string };

// Nhóm hub 1:1 theo cây Danh mục MISA (masterConfig.HUB_GROUPS).
const HUB_GROUPS: Array<{ name: string; items: string[] }> = [
  { name: "Đối tượng", items: ["Khách hàng", "Nhà cung cấp", "Nhân viên", "Nhóm khách hàng", "Nhóm nhà cung cấp"] },
  { name: "Vật tư, hàng hóa", items: ["Hàng hóa, dịch vụ", "Nhóm vật tư hàng hóa", "Kho", "Đơn vị tính"] },
  { name: "Tài khoản", items: ["Hệ thống tài khoản", "Tài khoản ngầm định", "Tài khoản kết chuyển"] },
  { name: "Chi phí", items: ["Khoản mục chi phí", "Đối tượng tập hợp chi phí", "Công trình, dự án", "Loại công trình"] },
  { name: "Ngân hàng", items: ["Ngân hàng", "Tài khoản ngân hàng"] },
  { name: "Cơ cấu tổ chức", items: ["Phòng ban"] },
  { name: "Tài sản", items: ["Loại tài sản cố định", "Loại công cụ dụng cụ"] },
  { name: "Tiền lương", items: ["Ký hiệu chấm công"] },
  { name: "Khác", items: ["Điều khoản thanh toán", "Loại tiền", "Mã thống kê", "Mục thu / chi", "Hợp đồng"] },
];

// Danh mục có màn hình thật trong KeToan (điều hướng + đếm thật). Đủ 24/24.
const ROUTED: Record<string, string> = {
  "Hệ thống tài khoản": "/danh-muc/tai-khoan",
  "Tài khoản ngầm định": "/danh-muc/tai-khoan-ngam-dinh",
  "Tài khoản kết chuyển": "/danh-muc/tai-khoan-ket-chuyen",
  "Ký hiệu chấm công": "/danh-muc/ky-hieu-cham-cong",
  "Khách hàng": "/danh-muc/doi-tuong?type=customer",
  "Nhà cung cấp": "/danh-muc/doi-tuong?type=supplier",
  "Nhân viên": "/danh-muc/doi-tuong?type=employee",
  "Nhóm khách hàng": "/danh-muc/nhom-khach-hang",
  "Nhóm nhà cung cấp": "/danh-muc/nhom-nha-cung-cap",
  "Hàng hóa, dịch vụ": "/kho",
  "Nhóm vật tư hàng hóa": "/danh-muc/nhom-vat-tu",
  "Kho": "/danh-muc/kho",
  "Đối tượng tập hợp chi phí": "/danh-muc/doi-tuong-chi-phi",
  "Công trình, dự án": "/danh-muc/cong-trinh",
  "Loại công trình": "/danh-muc/loai-cong-trinh",
  "Ngân hàng": "/danh-muc/ngan-hang",
  "Phòng ban": "/danh-muc/phong-ban",
  "Loại tài sản cố định": "/danh-muc/loai-tai-san-co-dinh",
  "Loại công cụ dụng cụ": "/danh-muc/loai-cong-cu-dung-cu",
  "Điều khoản thanh toán": "/danh-muc/dieu-khoan-thanh-toan",
  "Mã thống kê": "/danh-muc/ma-thong-ke",
  "Mục thu / chi": "/danh-muc/muc-thu-chi",
  "Hợp đồng": "/danh-muc/hop-dong",
  "Đơn vị tính": "/danh-muc/don-vi-tinh",
  "Khoản mục chi phí": "/danh-muc/khoan-muc-chi-phi",
  "Tài khoản ngân hàng": "/danh-muc/tai-khoan-ngan-hang",
  "Loại tiền": "/danh-muc/loai-tien",
};

// Nguồn đếm số bản ghi cho từng danh mục (endpoint + tham số lọc). count = total ?? items.length.
const COUNT_SOURCES: Record<string, { path: string; params?: Record<string, unknown> }> = {
  "Hệ thống tài khoản": { path: "/accounts" },
  "Khách hàng": { path: "/parties", params: { party_type: "customer" } },
  "Nhà cung cấp": { path: "/parties", params: { party_type: "supplier" } },
  "Nhân viên": { path: "/parties", params: { party_type: "employee" } },
  "Nhóm khách hàng": { path: "/party-groups", params: { group_type: "customer" } },
  "Nhóm nhà cung cấp": { path: "/party-groups", params: { group_type: "supplier" } },
  "Hàng hóa, dịch vụ": { path: "/inventory/items" },
  "Nhóm vật tư hàng hóa": { path: "/item-groups" },
  "Kho": { path: "/warehouses" },
  "Đơn vị tính": { path: "/units" },
  "Tài khoản ngầm định": { path: "/default-accounts" },
  "Tài khoản kết chuyển": { path: "/transfer-rules" },
  "Khoản mục chi phí": { path: "/expense-items" },
  "Đối tượng tập hợp chi phí": { path: "/cost-centers" },
  "Công trình, dự án": { path: "/projects" },
  "Loại công trình": { path: "/project-types" },
  "Ngân hàng": { path: "/banks" },
  "Tài khoản ngân hàng": { path: "/bank-accounts" },
  "Phòng ban": { path: "/departments" },
  "Loại tài sản cố định": { path: "/asset-categories", params: { category_type: "fixed_asset" } },
  "Loại công cụ dụng cụ": { path: "/asset-categories", params: { category_type: "tool" } },
  "Ký hiệu chấm công": { path: "/timesheet-symbols" },
  "Điều khoản thanh toán": { path: "/payment-terms" },
  "Loại tiền": { path: "/currencies" },
  "Mã thống kê": { path: "/statistics-codes" },
  "Mục thu / chi": { path: "/cashflow-categories" },
  "Hợp đồng": { path: "/contracts" },
};

const TOTAL_ITEMS = HUB_GROUPS.reduce((a, g) => a + g.items.length, 0);

export default function DanhMucHubPage() {
  const nav = useNavigate();
  const currentId = useCompanyStore((s) => s.currentId);

  const seqQuery = useQuery({
    queryKey: ["sequences", currentId],
    enabled: !!currentId,
    staleTime: 60_000,
    queryFn: () => api.get<{ items: SeqItem[] }>("/sequences"),
  });

  // Đếm số bản ghi từng danh mục — data-driven (mỗi mục 1 endpoint), chạy song song.
  const sourceEntries = Object.entries(COUNT_SOURCES);
  const countQueries = useQueries({
    queries: sourceEntries.map(([name, src]) => ({
      queryKey: ["danhmuc-count", name, currentId],
      enabled: !!currentId,
      staleTime: 60_000,
      retry: false,
      queryFn: () => api.get<{ total?: number; items?: unknown[] }>(src.path, { limit: 500, ...(src.params ?? {}) }),
    })),
  });
  const countByName = new Map(sourceEntries.map(([name], i) => [name, countQueries[i]]));

  function countOf(name: string): string {
    const q = countByName.get(name);
    if (!q) return "—";
    if (q.isLoading) return "…";
    const d = q.data;
    if (!d) return "—";
    const n = d.total ?? (Array.isArray(d.items) ? d.items.length : 0);
    return n.toLocaleString("vi-VN");
  }

  function openItem(name: string) {
    const to = ROUTED[name];
    if (to) nav(to);
    else toast.info(`Danh mục "${name}" đang được phát triển.`);
  }

  const th: CSSProperties = { background: "var(--tk-surface2)", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
  const seqRows = seqQuery.data?.items ?? [];
  const seqState: "loading" | "error" | "empty" | "data" = seqQuery.isLoading ? "loading" : seqQuery.isError ? "error" : seqRows.length === 0 ? "empty" : "data";

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto", padding: "20px 24px 40px", fontSize: "13.5px", color: "var(--tk-text)" }}>
        {/* Tiêu đề */}
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16 }}>
          <div style={{ flex: 1 }}>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-.02em" }}>Danh mục</h1>
            <div style={{ fontSize: "12.5px", color: "var(--tk-faint)", marginTop: 2 }}>{TOTAL_ITEMS} danh mục nhóm theo chủ đề — mỗi danh mục là danh sách + form side-panel</div>
          </div>
        </div>

        {/* Grid thẻ nhóm */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 14 }} className="tk-hub-grid">
          {HUB_GROUPS.map((g) => (
            <div key={g.name} style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: "14px 15px", boxShadow: "var(--tk-shadow)" }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "var(--tk-faint)", textTransform: "uppercase", letterSpacing: ".06em", marginBottom: 8 }}>{g.name}</div>
              {g.items.map((name) => {
                const routed = !!ROUTED[name];
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => openItem(name)}
                    className="tk-hv2"
                    style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", padding: "7px 8px", border: "none", borderRadius: 7, background: "transparent", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}
                  >
                    <span style={{ flex: 1, fontSize: "12.5px", color: routed ? "var(--tk-text)" : "var(--tk-muted)", fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
                    {!routed && <span style={{ fontSize: 10, fontWeight: 600, color: "var(--tk-faint)", border: "1px solid var(--tk-border)", borderRadius: 5, padding: "1px 5px", flex: "none" }}>đang xây</span>}
                    <span style={{ fontSize: "11.5px", color: "var(--tk-faint)", fontVariantNumeric: "tabular-nums" }}>{countOf(name)}</span>
                    <svg viewBox="0 0 20 20" width={12} height={12} style={{ color: "var(--tk-faint)", flex: "none" }} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M8 6l4 4-4 4" /></svg>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Quy tắc đánh số chứng từ */}
        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "13px 16px", borderBottom: "1px solid var(--tk-border)", flexWrap: "wrap" }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Quy tắc đánh số chứng từ — quản lý tập trung</span>
            <span style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>Số cấp tự động khi ghi sổ, reset theo năm · chỉ xem</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: "12.5px" }}>
              <thead><tr>
                <th style={{ ...th, padding: "6px 16px" }}>Loại chứng từ</th>
                <th style={{ ...th, padding: "6px 12px" }}>Tiền tố</th>
                <th style={{ ...th, padding: "6px 12px", textAlign: "right" }}>Số tiếp theo</th>
                <th style={{ ...th, padding: "6px 12px" }}>Định dạng</th>
                <th style={{ ...th, padding: "6px 16px" }}>Xem trước</th>
              </tr></thead>
              <tbody>
                {seqState === "loading" && Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i}>
                    {Array.from({ length: 5 }).map((__, ci) => (
                      <td key={ci} style={{ padding: ci === 0 || ci === 4 ? "10px 16px" : "10px 12px", borderBottom: "1px solid var(--tk-border)" }}><div className="tk-skel" style={{ height: 10, borderRadius: 5, width: ci === 0 ? "65%" : "40%" }} /></td>
                    ))}
                  </tr>
                ))}
                {seqState === "error" && (
                  <tr><td colSpan={5} style={{ padding: "28px 16px", textAlign: "center" }}>
                    <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--tk-danger)", marginBottom: 4 }}>Không tải được quy tắc đánh số</div>
                    <button onClick={() => void seqQuery.refetch()} style={{ height: 28, padding: "0 12px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Thử lại</button>
                  </td></tr>
                )}
                {seqState === "empty" && (
                  <tr><td colSpan={5} style={{ padding: "28px 16px", textAlign: "center" }}>
                    <div style={{ fontSize: "12.5px", fontWeight: 600, marginBottom: 4 }}>Chưa có quy tắc đánh số</div>
                    <div style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>Số chứng từ sẽ được cấp tự động khi ghi sổ.</div>
                  </td></tr>
                )}
                {seqState === "data" && seqRows.map((r) => (
                  <tr key={r.voucher_type} className="tk-hv2">
                    <td style={{ padding: "8px 16px", borderBottom: "1px solid var(--tk-border)", fontWeight: 500 }}>{r.label} <span style={{ color: "var(--tk-faint)" }}>({r.voucher_type})</span></td>
                    <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontVariantNumeric: "tabular-nums", fontWeight: 600, color: "var(--tk-primary)" }}>{r.prefix}</td>
                    <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", fontVariantNumeric: "tabular-nums", textAlign: "right" }}>{r.next_no}</td>
                    <td style={{ padding: "8px 12px", borderBottom: "1px solid var(--tk-border)", color: "var(--tk-faint)", fontFamily: "ui-monospace, monospace", fontSize: 11 }}>{r.format}</td>
                    <td style={{ padding: "8px 16px", borderBottom: "1px solid var(--tk-border)" }}><span style={{ fontSize: 11, fontWeight: 600, color: "var(--tk-muted)", background: "var(--tk-surface2)", border: "1px solid var(--tk-border)", borderRadius: 5, padding: "2px 8px", fontVariantNumeric: "tabular-nums" }}>{r.preview}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 12 }}>
          Đủ 24 danh mục — mỗi danh mục là danh sách + form thêm/sửa. Số lượng chỉ hiển thị cho các danh mục đã tích hợp đếm thật.
        </p>
      </div>
    </div>
  );
}
