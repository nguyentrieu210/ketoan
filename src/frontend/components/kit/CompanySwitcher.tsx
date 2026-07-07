import { useQueryClient } from "@tanstack/react-query";
import { Building2, Check, ChevronsUpDown } from "lucide-react";
import { useCompanyStore, currentCompany } from "@/stores/company";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Company switcher (doc 44 §A.3): đổi công ty → lưu store → gắn X-Company-Id mọi request
 * → invalidate mọi query để reload theo công ty mới.
 */
export function CompanySwitcher() {
  const qc = useQueryClient();
  const companies = useCompanyStore((s) => s.companies);
  const currentId = useCompanyStore((s) => s.currentId);
  const setCurrent = useCompanyStore((s) => s.setCurrent);
  const current = useCompanyStore(currentCompany);

  function choose(id: string) {
    if (id === currentId) return;
    setCurrent(id);
    void qc.invalidateQueries(); // dữ liệu company-scoped nạp lại
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-2 sm:px-3" aria-label="Chọn công ty">
          <span className="grid size-6 place-items-center rounded-md bg-primary/12 text-primary">
            <Building2 className="size-4" />
          </span>
          <span className="hidden max-w-40 truncate text-sm font-medium sm:inline">
            {current ? current.name : "Chọn công ty"}
          </span>
          <ChevronsUpDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Công ty làm việc</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {companies.length === 0 && (
          <div className="px-2 py-3 text-center text-sm text-muted-foreground">Chưa được gán công ty nào.</div>
        )}
        {companies.map((c) => (
          <DropdownMenuItem key={c.id} onClick={() => choose(c.id)} className="gap-2">
            <Check className={cn("size-4", c.id === currentId ? "opacity-100 text-primary" : "opacity-0")} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{c.name}</div>
              <div className="truncate text-xs text-muted-foreground">
                {c.code} · {c.accounting_regime} · {c.base_currency}
              </div>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
