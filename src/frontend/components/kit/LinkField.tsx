import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Loader2, Plus } from "lucide-react";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from "@/components/ui/command";
import { Dialog } from "@/components/ui/dialog";

/** Bản ghi tối thiểu cho LinkField (mọi resource đều có id chuỗi). */
export type LinkRecord = { id: string } & Record<string, unknown>;

type ListResponse<T> = { items: T[] };
type ItemResponse<T> = { item: T };

export type LinkFieldProps<T extends LinkRecord> = {
  /** Tên resource REST (vd "accounts" | "parties"). Gọi GET /api/{resource}?q=… */
  resource: string;
  /** id bản ghi đang chọn (controlled). */
  value: string | null | undefined;
  /** Đổi lựa chọn — kèm cả bản ghi khi biết (để cache nhãn). */
  onChange: (id: string, record?: T) => void;
  /** Query params cố định gắn vào mọi lần search (vd { is_group: "0", status: "active" }). */
  params?: Record<string, unknown>;
  /** Lọc thêm phía client sau khi server trả (tuỳ chọn). */
  filterFn?: (item: T) => boolean;
  /** Vẽ 1 dòng kết quả (dùng lại cho cả nút trigger khi đã chọn). */
  renderOption: (item: T) => ReactNode;
  /**
   * FORM GỐC để tạo nhanh. LinkField tự bọc trong <Dialog>, truyền:
   *  - query: từ khoá đang gõ (điền sẵn tên/mã),
   *  - onCreated(record): gọi sau khi tạo xong → LinkField tự chọn + đóng dialog.
   * Node trả về nên là <DialogContent>… (form gốc của entity).
   */
  createForm: (query: string, onCreated: (record: T) => void) => ReactNode;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
  /** Bản ghi biết sẵn (vd danh sách đã nạp) — hiện nhãn tức thì + đỡ 1 request /:id. */
  seedRecords?: T[];
  /** Cho phép dòng "Tạo mới" (mặc định có). */
  allowCreate?: boolean;
  /** Nhãn dòng tạo mới (mặc định "Tạo mới"). */
  createLabel?: string;
};

/**
 * LinkField kiểu ERPNext: Popover + Command tìm bản ghi (GET /api/{resource}?q=…);
 * khi không thấy có dòng cuối "➕ Tạo mới '<từ khoá>'" → mở FORM GỐC (Dialog) →
 * tạo xong tự chọn + điền bản ghi mới vào field hiện tại.
 */
export function LinkField<T extends LinkRecord>({
  resource,
  value,
  onChange,
  params,
  filterFn,
  renderOption,
  createForm,
  placeholder = "Chọn…",
  searchPlaceholder = "Tìm kiếm…",
  emptyText = "Không tìm thấy.",
  disabled,
  className,
  seedRecords,
  allowCreate = true,
  createLabel = "Tạo mới",
}: LinkFieldProps<T>) {
  const currentId = useCompanyStore((s) => s.currentId);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createQuery, setCreateQuery] = useState("");
  /** Bản ghi vừa chọn/vừa tạo — nguồn nhãn ưu tiên khi popover đóng. */
  const [picked, setPicked] = useState<T | null>(null);

  // Debounce ô tìm để hạn chế gọi API mỗi phím.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 200);
    return () => clearTimeout(t);
  }, [search]);

  // Danh sách kết quả (chỉ chạy khi mở popover).
  const listQuery = useQuery({
    queryKey: ["linkfield", resource, currentId, params, debounced],
    enabled: open && !!resource,
    staleTime: 15_000,
    queryFn: async () => {
      const res = await api.get<ListResponse<T>>(`/${resource}`, { ...params, q: debounced || undefined, limit: 20 });
      return res.items ?? [];
    },
  });

  const items = useMemo<T[]>(() => {
    const raw = listQuery.data ?? [];
    return filterFn ? raw.filter(filterFn) : raw;
  }, [listQuery.data, filterFn]);

  // Nhãn bản ghi đang chọn: picked → seed → list → hydrate(/:id).
  const seedMatch = useMemo(
    () => (value ? seedRecords?.find((r) => r.id === value) ?? null : null),
    [value, seedRecords],
  );
  const needsHydrate = !!value && !seedMatch && (!picked || picked.id !== value);
  const hydrateQuery = useQuery({
    queryKey: ["linkfield-one", resource, currentId, value],
    enabled: needsHydrate,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await api.get<ItemResponse<T>>(`/${resource}/${value}`);
      return res.item;
    },
  });

  const selected = useMemo<T | null>(() => {
    if (!value) return null;
    if (picked && picked.id === value) return picked;
    if (seedMatch) return seedMatch;
    const inList = items.find((r) => r.id === value);
    if (inList) return inList;
    if (hydrateQuery.data && hydrateQuery.data.id === value) return hydrateQuery.data;
    return null;
  }, [value, picked, seedMatch, items, hydrateQuery.data]);

  function handleSelect(item: T) {
    setPicked(item);
    onChange(item.id, item);
    setOpen(false);
  }

  function handleCreated(record: T) {
    setPicked(record);
    onChange(record.id, record);
    setCreateOpen(false);
    setSearch("");
  }

  function openCreate() {
    setCreateQuery(search.trim());
    setOpen(false);
    setCreateOpen(true);
  }

  const trigger = (
    <PopoverTrigger asChild>
      <Button
        type="button"
        variant="outline"
        role="combobox"
        aria-expanded={open}
        disabled={disabled}
        className={cn("h-9 w-full justify-between gap-1 px-2 font-normal", !selected && "text-muted-foreground", className)}
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {selected ? renderOption(selected) : needsHydrate && hydrateQuery.isLoading ? "Đang tải…" : placeholder}
        </span>
        <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
      </Button>
    </PopoverTrigger>
  );

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) setSearch("");
        }}
      >
        {trigger}
        <PopoverContent className="w-[min(28rem,90vw)] p-0" align="start">
          {/* shouldFilter=false: server đã lọc theo q. */}
          <Command shouldFilter={false}>
            <CommandInput placeholder={searchPlaceholder} value={search} onValueChange={setSearch} />
            <CommandList>
              {listQuery.isFetching && (
                <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Đang tải…
                </div>
              )}
              {!listQuery.isFetching && listQuery.isError && (
                <div className="px-3 py-4 text-center text-sm text-danger">Không tải được danh sách. Thử lại.</div>
              )}
              {!listQuery.isFetching && !listQuery.isError && items.length === 0 && (
                <CommandEmpty>{emptyText}</CommandEmpty>
              )}
              {items.length > 0 && (
                <CommandGroup>
                  {items.map((item) => (
                    <CommandItem key={item.id} value={item.id} onSelect={() => handleSelect(item)}>
                      <Check className={cn("size-4 shrink-0", item.id === value ? "opacity-100" : "opacity-0")} />
                      <span className="flex min-w-0 items-center gap-1.5 truncate">{renderOption(item)}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {allowCreate && (
                <>
                  <CommandSeparator />
                  <CommandGroup>
                    <CommandItem value="__link_create__" onSelect={openCreate} className="text-primary">
                      <Plus className="size-4 shrink-0" />
                      <span className="truncate">
                        {search.trim() ? `${createLabel} “${search.trim()}”` : createLabel}
                      </span>
                    </CommandItem>
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {/* Dialog form gốc: LinkField làm chủ open; form trả <DialogContent>. */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        {createOpen && createForm(createQuery, handleCreated)}
      </Dialog>
    </>
  );
}
