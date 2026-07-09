/* ============================================================================
 * nav.ts — 19 mục điều hướng port 1:1 từ vn_accounting/frontend/src/nav.js
 * (giữ NGUYÊN label + icon SVG path `d` + nhóm `mt`). `to` map sang route KeToan;
 * các phân hệ NGOÀI Core (Mua hàng, Bán hàng, Kho…) gắn cờ soon=true để sidebar
 * trông đủ 1:1 (badge "đang xây", click no-op). Icon vẽ trực tiếp <path d> qua NavIcon.
 * ========================================================================== */
export type NavItem = {
  key: string;
  /** Route KeToan (soon → route "ảo", sidebar chặn no-op). */
  to: string;
  label: string;
  /** Toka SVG path (viewBox 0 0 20 20, stroke). */
  d: string;
  /** Khoảng cách nhóm phía trên (px) — giữ nguyên nhóm mt của Toka. */
  mt?: number;
  /** Role được thấy mục này. Rỗng = mọi role. */
  roles?: string[];
  /** Gom vào sheet "Danh sách" trên mobile (mặc định có, trừ Tổng quan). */
  inList?: boolean;
  /** Phân hệ ngoài Core → badge "đang xây", chưa có màn thật. */
  soon?: boolean;
};

/** 19 mục đúng thứ tự Toka. Core KeToan: real route; ngoài Core: soon. */
export const NAV_ITEMS: NavItem[] = [
  { key: "dashboard", label: "Tổng quan", to: "/tong-quan", inList: false, d: "M3 3.5h5.5V9H3zM11.5 3.5H17v3.8h-5.5zM11.5 10.2H17v6.3h-5.5zM3 12h5.5v4.5H3z" },
  { key: "cash", label: "Tiền mặt", to: "/chung-tu", mt: 8, d: "M2 5.5h16v9.5H2zM10 8.2a2.1 2.1 0 100 4.2 2.1 2.1 0 000-4.2zM4.8 8v.1M15.2 12.5v.1" },
  { key: "bank", label: "Tiền gửi", to: "/ngan-hang", d: "M3 7.5l7-4 7 4M4.5 7.5v6.5M8.2 7.5v6.5M11.8 7.5v6.5M15.5 7.5v6.5M3 14h14M2 16.5h16" },
  { key: "purchase", label: "Mua hàng", to: "/mua-hang", d: "M2.5 3.5h2l2 9.5h8l2-6.5H6M8.5 16a1 1 0 100 2 1 1 0 000-2zM13.5 16a1 1 0 100 2 1 1 0 000-2z" },
  { key: "sales", label: "Bán hàng", to: "/ban-hang", d: "M3 3h6.5L17 10.5 10.5 17 3 9.5zM6.8 6.8h.1" },
  { key: "invoices", label: "Quản lý hóa đơn", to: "/hoa-don", d: "M5 2.5h10V17l-2.5-1.4L10 17l-2.5-1.4L5 17zM8 6.8h4.5M8 10h4.5" },
  { key: "inventory", label: "Kho", to: "/kho", d: "M3 6.2L10 2.8l7 3.4v7.6l-7 3.4-7-3.4zM3 6.2l7 3.3 7-3.3M10 9.5v7.7" },
  { key: "tools", label: "Công cụ dụng cụ", to: "/cong-cu-dung-cu", d: "M13.5 3a3.8 3.8 0 00-3.6 5L3.4 14.5 5.5 16.6l6.5-6.5a3.8 3.8 0 005-3.6L14.6 8.9 11.1 5.4z" },
  { key: "assets", label: "Tài sản cố định", to: "/tai-san-co-dinh", d: "M4 17V3.5h8V17M7.3 6.5h.1M7.3 9.5h.1M12 17V9.5h4V17M2.5 17h15" },
  { key: "payroll", label: "Tiền lương", to: "/tien-luong", d: "M7.5 8.8a2.6 2.6 0 100-5.2 2.6 2.6 0 000 5.2zM2.5 16.5a5 5 0 0110 0M12.8 4a2.6 2.6 0 010 4.5M14.3 11.7a5 5 0 013.2 4.8" },
  { key: "timesheet", label: "Chấm công", to: "/cham-cong", d: "M5 2.5h10V17H5zM8 6h5M8 9h5M8 12h3M6.5 2.5v2M13.5 2.5v2" },
  { key: "tax", label: "Thuế", to: "/thue", d: "M4.5 15.5l11-11M6.8 8.2a1.6 1.6 0 100-3.2 1.6 1.6 0 000 3.2zM13.2 15a1.6 1.6 0 100-3.2 1.6 1.6 0 000 3.2z" },
  { key: "costing", label: "Giá thành", to: "/gia-thanh", d: "M10 2.5L17.5 6 10 9.5 2.5 6zM2.5 10L10 13.5 17.5 10M2.5 14L10 17.5 17.5 14" },
  { key: "general", label: "Tổng hợp", to: "/so-cai", d: "M10 4.8C8.6 3.6 6.4 3.3 4 3.3v12.4c2.4 0 4.6.3 6 1.5 1.4-1.2 3.6-1.5 6-1.5V3.3c-2.4 0-4.6.3-6 1.5zM10 4.8v12.4" },
  { key: "debt", label: "Công nợ", to: "/cong-no", d: "M12.5 15.5a3.5 3.5 0 10-7 0M9 8.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM15 14.6a3 3 0 00-2.4-3M13.4 8a2.2 2.2 0 000-4.3" },
  { key: "books", label: "Sổ sách", to: "/so-sach", d: "M4 4.5A1.5 1.5 0 015.5 3H16v12.5H5.5A1.5 1.5 0 004 17zM4 4.5V17M8 6.5h5M8 9.5h5" },
  { key: "advance", label: "Tạm ứng", to: "/tam-ung", d: "M3 6.5A1.5 1.5 0 014.5 5H15v10H4.5A1.5 1.5 0 013 13.5zM3 6.5v7M12.5 9.3h3v1.9h-3a.95.95 0 010-1.9z" },
  { key: "budget", label: "Ngân sách", to: "/ngan-sach", d: "M10 2.5a7.5 7.5 0 107.5 7.5H10zM12.5 2.9A7.5 7.5 0 0117.1 7.5H12.5z" },
  { key: "reports", label: "Báo cáo", to: "/bao-cao", mt: 8, d: "M4.5 16.5v-6M9.5 16.5v-12M14.5 16.5v-8.5M2.5 18.2h15" },
  { key: "analysis", label: "Phân tích tài chính", to: "/phan-tich-tai-chinh", d: "M3 15l4.5-4.5 3 3L17 7M13.2 7H17v3.8" },
  { key: "cost-report", label: "Chi phí theo khoản mục", to: "/chi-phi-theo-khoan-muc", d: "M4 4.5A1.5 1.5 0 015.5 3H16v12.5H5.5A1.5 1.5 0 004 17zM4 4.5V17M8 7h5M8 10h3" },
  { key: "categories", label: "Danh mục", to: "/danh-muc", mt: 8, d: "M2.5 5.2a1.5 1.5 0 011.5-1.5h4L10 6h6a1.5 1.5 0 011.5 1.5v7.3a1.5 1.5 0 01-1.5 1.5H4a1.5 1.5 0 01-1.5-1.5z" },
  { key: "opening", label: "Số dư ban đầu", to: "/so-du-ban-dau", d: "M10 3v14M5 5.5L2.4 10.7a2.9 2.9 0 005.2 0L5 5.5zM15 5.5l-2.6 5.2a2.9 2.9 0 005.2 0L15 5.5zM4 5.5h12M7 17h6" },
  { key: "admin", label: "Quản trị hệ thống", to: "/quan-tri", mt: 8, roles: ["tenant_admin", "chief_accountant"], d: "M10 2.5l6.5 2.2v4.6c0 4-2.8 6.9-6.5 8.2-3.7-1.3-6.5-4.2-6.5-8.2V4.7zM7.5 10l1.8 1.8 3.4-3.6" },
];

export function canSee(item: NavItem, roles: string[]): boolean {
  if (!item.roles || item.roles.length === 0) return true;
  return item.roles.some((r) => roles.includes(r));
}

/** Chỉ các màn CÓ THẬT (loại soon) — dùng cho Command palette / BottomNav / routing. */
export function visibleNav(roles: string[]): NavItem[] {
  return NAV_ITEMS.filter((i) => canSee(i, roles) && !i.soon);
}

/** Toàn bộ mục (kể cả soon) theo role — dùng cho SIDEBAR để trông đủ 1:1. */
export function sidebarNav(roles: string[]): NavItem[] {
  return NAV_ITEMS.filter((i) => canSee(i, roles));
}
