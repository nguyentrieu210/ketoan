import { useMemo, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { accountTypeLabel } from "@/shared/format";
import { AccountFormDialog, type AccountLite } from "@/components/forms/AccountFormDialog";
import { Sheet } from "@/components/ui/sheet";

/* ============================================================================
 * Hệ thống tài khoản (COA) — port 1:1 từ vn_accounting masters (design Toka,
 * inline-style + --tk-*, base 13.5px): breadcrumb + bảng cây (số hiệu → tên → loại →
 * cấp → trạng thái), expand theo parent_account_id. GIỮ wiring REST KeToan:
 *   GET /accounts?include=tree&root_type&is_group&q → {items,tree}
 *   thêm/sửa qua AccountFormDialog (Sheet phải) — POST/PUT /accounts.
 * ========================================================================== */

type AccountNode = {
  id: string;
  company_id: string;
  account_code: string;
  account_number: string | null;
  account_name: string;
  account_type: string | null;
  root_type: string | null;
  parent_account_id: string | null;
  is_group: number;
  currency: string;
  status: string;
  nature?: string | null;
  english_name?: string | null;
  description?: string | null;
  has_gl?: number;
  children?: AccountNode[];
};
type AccountsResponse = { items: AccountNode[]; tree?: AccountNode[] };
const natureLabel = (v?: string | null): string => (v === "debit" ? "Dư Nợ" : v === "credit" ? "Dư Có" : v === "dual" ? "Lưỡng tính" : v === "none" ? "Không có số dư" : "—");

const ROOT_TYPES = [
  { value: "Asset", label: "Tài sản" },
  { value: "Liability", label: "Nợ phải trả" },
  { value: "Equity", label: "Vốn chủ sở hữu" },
  { value: "Income", label: "Doanh thu" },
  { value: "Expense", label: "Chi phí" },
];
const ALL = "__all__";

/** Cây → danh sách hiển thị (theo collapsed set; mặc định mở hết). */
function visibleRows(nodes: AccountNode[], depth: number, collapsed: Set<string>, out: Array<{ node: AccountNode; depth: number }> = []) {
  for (const n of nodes) {
    out.push({ node: n, depth });
    if (n.children?.length && !collapsed.has(n.id)) visibleRows(n.children, depth + 1, collapsed, out);
  }
  return out;
}

export default function AccountsPage() {
  const nav = useNavigate();
  const currentId = useCompanyStore((s) => s.currentId);

  const [rootType, setRootType] = useState<string>(ALL);
  const [isGroup, setIsGroup] = useState<string>(ALL);
  const [q, setQ] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<{ mode: "create" | "edit"; account: AccountLite | null } | null>(null);

  const filtersActive = rootType !== ALL || isGroup !== ALL || q.trim() !== "";

  const query = useQuery({
    queryKey: ["accounts", currentId, rootType, isGroup, q.trim()],
    enabled: !!currentId,
    queryFn: () =>
      api.get<AccountsResponse>("/accounts", {
        include: "tree",
        root_type: rootType === ALL ? undefined : rootType,
        is_group: isGroup === ALL ? undefined : isGroup,
        q: q.trim() || undefined,
      }),
  });

  const tree = useMemo<AccountNode[]>(() => query.data?.tree ?? query.data?.items ?? [], [query.data]);
  const rows = useMemo(() => visibleRows(tree, 0, collapsed), [tree, collapsed]);
  const totalCount = useMemo(() => {
    const count = (nodes: AccountNode[]): number => nodes.reduce((a, n) => a + 1 + (n.children?.length ? count(n.children) : 0), 0);
    return count(tree);
  }, [tree]);

  const allGroupIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (nodes: AccountNode[]) => nodes.forEach((n) => { if (n.children?.length) { ids.push(n.id); walk(n.children); } });
    walk(tree); return ids;
  }, [tree]);
  const allExpanded = collapsed.size === 0;

  function toggle(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleAll() { setCollapsed(allExpanded ? new Set(allGroupIds) : new Set()); }
  function clearFilters() { setRootType(ALL); setIsGroup(ALL); setQ(""); }

  const th: CSSProperties = { position: "sticky", top: 0, background: "var(--tk-surface2)", padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap", zIndex: 1 };
  const td: CSSProperties = { padding: "8px 12px", borderBottom: "1px solid var(--tk-border)" };
  const sel: CSSProperties = { height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 9px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", cursor: "pointer" };

  const state: "loading" | "error" | "empty" | "data" = !currentId || query.isLoading ? "loading" : query.isError ? "error" : rows.length === 0 ? "empty" : "data";

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto", padding: "18px 24px 40px", fontSize: "13.5px", color: "var(--tk-text)" }}>
        {/* Breadcrumb + Thêm */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button onClick={() => nav("/danh-muc")} title="Quay lại Danh mục" style={{ display: "grid", placeItems: "center", width: 28, height: 28, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer" }}>
            <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 4l-6 6 6 6" /></svg>
          </button>
          <nav style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "12.5px", color: "var(--tk-faint)" }}>
            <span onClick={() => nav("/danh-muc")} style={{ color: "var(--tk-muted)", cursor: "pointer" }}>Danh mục</span>
            <span>/</span>
            <span style={{ color: "var(--tk-text)", fontWeight: 600 }}>Hệ thống tài khoản</span>
          </nav>
          <div style={{ flex: 1 }} />
          <button onClick={() => setForm({ mode: "create", account: null })} style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
            <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>Thêm tài khoản
          </button>
        </div>

        {/* Toolbar lọc */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, height: 32, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", width: 260 }}>
            <svg viewBox="0 0 20 20" width={13} height={13} style={{ flex: "none", color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm số hiệu / tên tài khoản" style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", minWidth: 0 }} />
          </div>
          <select value={rootType} onChange={(e) => setRootType(e.target.value)} style={sel}>
            <option value={ALL}>Tất cả loại</option>
            {ROOT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <select value={isGroup} onChange={(e) => setIsGroup(e.target.value)} style={sel}>
            <option value={ALL}>Tất cả tính chất</option>
            <option value="1">Tài khoản nhóm</option>
            <option value="0">Tài khoản chi tiết</option>
          </select>
          {filtersActive && <button onClick={clearFilters} style={{ height: 32, padding: "0 11px", border: "none", borderRadius: 7, background: "transparent", color: "var(--tk-muted)", fontSize: "12.5px", cursor: "pointer", fontFamily: "inherit" }}>Xóa lọc</button>}
          <div style={{ flex: 1 }} />
          {allGroupIds.length > 0 && <button onClick={toggleAll} style={{ height: 32, padding: "0 11px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: "12.5px", cursor: "pointer", fontFamily: "inherit" }}>{allExpanded ? "Thu gọn tất cả" : "Mở rộng tất cả"}</button>}
          <button onClick={() => void query.refetch()} title="Tải lại" style={{ display: "grid", placeItems: "center", width: 32, height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer" }}>
            <svg viewBox="0 0 20 20" width={15} height={15} className={query.isFetching ? "animate-spin" : undefined} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M15.5 6.5A6 6 0 106.5 15M15.5 3v3.5H12" /></svg>
          </button>
        </div>

        {/* Bảng cây */}
        <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto", maxHeight: "calc(100vh - 260px)", minHeight: 280 }}>
            <table style={{ width: "100%", minWidth: 820, borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
              <thead><tr>
                <th style={{ ...th, width: 48 }}>STT</th>
                <th style={th}>Số hiệu</th>
                <th style={th}>Tên tài khoản</th>
                <th style={th}>Loại</th>
                <th style={{ ...th, width: 96 }}>Tính chất</th>
                <th style={th}>Tên tiếng Anh</th>
                <th style={{ ...th, width: 100 }}>Cấp</th>
                <th style={{ ...th, width: 130 }}>Trạng thái</th>
                <th style={{ ...th, width: 56 }} />
              </tr></thead>
              <tbody>
                {state === "loading" && Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}><td colSpan={9} style={{ padding: "11px 12px", borderBottom: "1px solid var(--tk-border)" }}><div className="tk-skel" style={{ height: 12, borderRadius: 4 }} /></td></tr>
                ))}
                {state === "error" && (
                  <tr><td colSpan={9} style={{ padding: 40, textAlign: "center" }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "var(--tk-danger)" }}>Không tải được hệ thống tài khoản</div>
                    <button onClick={() => void query.refetch()} style={{ marginTop: 12, height: 30, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Thử lại</button>
                  </td></tr>
                )}
                {state === "empty" && (
                  <tr><td colSpan={9} style={{ padding: 44, textAlign: "center" }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{filtersActive ? "Không tìm thấy tài khoản" : "Chưa có tài khoản"}</div>
                    <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 4 }}>{filtersActive ? "Thử đổi hoặc xóa bộ lọc." : "Seed COA theo Thông tư 99, hoặc thêm tài khoản đầu tiên."}</div>
                    {!filtersActive && (
                      <button onClick={() => setForm({ mode: "create", account: null })} style={{ marginTop: 12, display: "inline-flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                        <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>Thêm tài khoản
                      </button>
                    )}
                  </td></tr>
                )}
                {state === "data" && rows.map(({ node, depth }, i) => {
                  const active = node.status === "active";
                  const hasChildren = !!node.children?.length;
                  const isOpen = !collapsed.has(node.id);
                  return (
                    <tr key={node.id} className="tk-hv2" onClick={() => setForm({ mode: "edit", account: node as AccountLite })} style={{ cursor: "pointer" }}>
                      <td style={{ ...td, color: "var(--tk-faint)", fontVariantNumeric: "tabular-nums" }}>{i + 1}</td>
                      <td style={td}>
                        <span style={{ display: "flex", alignItems: "center", gap: 4, paddingLeft: depth * 18 }}>
                          {hasChildren ? (
                            <button onClick={(e) => { e.stopPropagation(); toggle(node.id); }} title={isOpen ? "Thu gọn" : "Mở rộng"} style={{ display: "grid", placeItems: "center", width: 20, height: 20, border: "none", borderRadius: 4, background: "transparent", color: "var(--tk-muted)", cursor: "pointer", flex: "none" }}>
                              <svg viewBox="0 0 20 20" width={14} height={14} style={{ transform: isOpen ? "rotate(90deg)" : "none", transition: "transform .12s" }} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M8 6l4 4-4 4" /></svg>
                            </button>
                          ) : <span style={{ display: "inline-block", width: 20, flex: "none" }} />}
                          <span style={{ fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>{node.account_number ?? node.account_code}</span>
                        </span>
                      </td>
                      <td style={{ ...td, fontWeight: 500 }}>{node.account_name}</td>
                      <td style={{ ...td, color: "var(--tk-muted)" }}>{accountTypeLabel(node.account_type, node.root_type)}</td>
                      <td style={{ ...td, color: "var(--tk-muted)" }}>{natureLabel(node.nature)}</td>
                      <td style={{ ...td, color: "var(--tk-faint)", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{node.english_name || "—"}</td>
                      <td style={{ ...td, color: "var(--tk-muted)" }}>{node.is_group ? "Tổng hợp" : "Chi tiết"}</td>
                      <td style={td}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 21, padding: "0 9px", borderRadius: 99, background: active ? "var(--tk-success-soft)" : "var(--tk-gray-soft)", color: active ? "var(--tk-success)" : "var(--tk-muted)", fontSize: 11, fontWeight: 600 }}>
                          <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{active ? "Đang sử dụng" : "Ngừng sử dụng"}
                        </span>
                      </td>
                      <td style={{ ...td, textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => setForm({ mode: "edit", account: node as AccountLite })} title="Sửa tài khoản" style={{ display: "grid", placeItems: "center", width: 28, height: 28, border: "none", borderRadius: 6, background: "transparent", color: "var(--tk-muted)", cursor: "pointer" }}>
                          <svg viewBox="0 0 20 20" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M12.5 4.5l3 3M4 16l1-3.5 8-8 3 3-8 8L4 16z" /></svg>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 10, fontSize: "11.5px", color: "var(--tk-faint)" }}>
          <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 5h11M4.5 10h11M4.5 15h7" /></svg>
          {totalCount} tài khoản · click 1 dòng để sửa nhanh trong side-panel.
        </div>
      </div>

      {/* Form gốc COA (thêm/sửa) — Sheet phải; AccountFormDialog trả <SheetContent>. */}
      <Sheet open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        {form && (
          <AccountFormDialog
            mode={form.mode}
            account={form.account}
            onSaved={() => { setForm(null); void query.refetch(); }}
          />
        )}
      </Sheet>
    </div>
  );
}
