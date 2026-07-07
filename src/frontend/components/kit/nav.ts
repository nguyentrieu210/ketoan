import { LayoutDashboard, ListTree, ReceiptText, BookOpen, BarChart3, type LucideIcon } from "lucide-react";

export type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Role được thấy mục này. Rỗng = mọi role. */
  roles?: string[];
  /** Gom vào sheet "Danh sách" trên mobile (mặc định có, trừ Tổng quan). */
  inList?: boolean;
  /** Màn placeholder "đang xây" (badge trong palette / sidebar). */
  soon?: boolean;
};

/**
 * Menu CORE kế toán (doc 44 §A.2, rút gọn cho slice).
 * COA là màn thật; Chứng từ / Sổ cái / Báo cáo để placeholder.
 */
export const NAV_ITEMS: NavItem[] = [
  { to: "/tong-quan", label: "Tổng quan", icon: LayoutDashboard, inList: false },
  { to: "/danh-muc/tai-khoan", label: "Danh mục", icon: ListTree },
  { to: "/chung-tu", label: "Chứng từ", icon: ReceiptText, soon: true },
  { to: "/so-cai", label: "Sổ cái", icon: BookOpen, soon: true },
  { to: "/bao-cao", label: "Báo cáo", icon: BarChart3, soon: true },
];

export function canSee(item: NavItem, roles: string[]): boolean {
  if (!item.roles || item.roles.length === 0) return true;
  return item.roles.some((r) => roles.includes(r));
}

export function visibleNav(roles: string[]): NavItem[] {
  return NAV_ITEMS.filter((i) => canSee(i, roles));
}
