import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type PageHeaderProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Nút hành động bên phải (Thêm mới, Xuất Excel…). */
  actions?: ReactNode;
  /** Breadcrumb hoặc back button đặt trên title. */
  above?: ReactNode;
  icon?: ReactNode;
  className?: string;
};

export function PageHeader({ title, subtitle, actions, above, icon, className }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-col gap-3 pb-4 sm:flex-row sm:items-start sm:justify-between", className)}>
      <div className="min-w-0">
        {above && <div className="mb-1">{above}</div>}
        <div className="flex items-center gap-2.5">
          {icon && <span className="text-primary [&_svg]:size-6" aria-hidden>{icon}</span>}
          <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        </div>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
