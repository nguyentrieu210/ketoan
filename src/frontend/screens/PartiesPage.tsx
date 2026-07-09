import { useState, type CSSProperties } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { type PartyLite } from "@/components/forms/PartyFormDialog";
import { EmployeeFormDialog } from "@/components/forms/EmployeeFormDialog";
import { CustomerFormDialog } from "@/components/forms/CustomerFormDialog";
import { Sheet } from "@/components/ui/sheet";

/* ============================================================================
 * Đối tượng (KH/NCC/NV) — port 1:1 từ vn_accounting masters/MasterList.vue (design
 * Toka, inline-style + --tk-*, base 13.5px): breadcrumb + bảng danh sách + status pill,
 * thêm/sửa qua PartyFormDialog (Sheet phải), xóa mềm. GIỮ wiring REST KeToan:
 *   GET /parties?party_type&q&limit&offset → {items,total,has_more}
 *   POST/PUT /parties · DELETE /parties/:id (xóa mềm, PARTY_IN_USE nếu đã có chứng từ).
 * ========================================================================== */

type PartyRow = {
  id: string; company_id: string; party_type: string; code: string; name: string;
  tax_code: string | null; phone: string | null; email: string | null; address: string | null; status: string;
  // Nhân viên (view riêng khối 5a): chức danh / đơn vị / số TK.
  job_title?: string | null; department_id?: string | null; bank_account?: string | null;
};
type PartyListResponse = { items: PartyRow[]; total: number; limit: number; offset: number; has_more: boolean };

const ALL = "__all__";
const LIMIT = 20;

const PARTY_TYPE_META: Record<string, { label: string; bg: string; cl: string }> = {
  customer: { label: "Khách hàng", bg: "var(--tk-primary-soft)", cl: "var(--tk-primary)" },
  supplier: { label: "Nhà cung cấp", bg: "var(--tk-warning-soft)", cl: "var(--tk-warning)" },
  employee: { label: "Nhân viên", bg: "var(--tk-success-soft)", cl: "var(--tk-success)" },
  other: { label: "Khác", bg: "var(--tk-gray-soft)", cl: "var(--tk-muted)" },
};
const TYPE_FILTERS = [
  { value: "customer", label: "Khách hàng (131)" },
  { value: "supplier", label: "Nhà cung cấp (331)" },
  { value: "employee", label: "Nhân viên (141/334)" },
  { value: "other", label: "Khác" },
];
const FORM_CREATE_TYPES = ["customer", "supplier", "employee"] as const;
const PARTY_DELETE_ERR: Record<string, string> = {
  PARTY_IN_USE: "Đối tượng đã phát sinh chứng từ — không thể xóa.",
  PARTY_NOT_FOUND: "Không tìm thấy đối tượng (có thể đã xóa).",
};

function typeMeta(t: string) { return PARTY_TYPE_META[t] ?? PARTY_TYPE_META.other; }

export default function PartiesPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);
  const [sp] = useSearchParams();

  const canView = can(perms, "Party", "view");
  const canCreate = can(perms, "Party", "create");
  const canUpdate = can(perms, "Party", "update");
  const canDelete = can(perms, "Party", "delete");

  const initialType = sp.get("type");
  const [partyType, setPartyType] = useState<string>(
    initialType && ["customer", "supplier", "employee", "other"].includes(initialType) ? initialType : ALL,
  );
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [form, setForm] = useState<{ mode: "create" | "edit"; party: PartyLite | null } | null>(null);
  const [delTarget, setDelTarget] = useState<PartyRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtersActive = partyType !== ALL || q.trim() !== "";

  const query = useQuery({
    queryKey: ["parties", currentId, partyType, q.trim(), page],
    enabled: !!currentId && canView,
    queryFn: () =>
      api.get<PartyListResponse>("/parties", {
        party_type: partyType === ALL ? undefined : partyType,
        q: q.trim() || undefined,
        limit: LIMIT,
        offset: page * LIMIT,
      }),
  });

  // View riêng cho Nhân viên (khối 5a): cột Chức danh / Đơn vị / Số TK. Nạp danh mục Phòng ban để resolve tên.
  const isEmployeeView = partyType === "employee";
  const deptsQuery = useQuery({
    queryKey: ["departments", currentId], enabled: !!currentId && isEmployeeView && canView, retry: false,
    queryFn: () => api.get<{ items: Array<{ id: string; code: string; name: string }> }>("/departments", { status: "active", limit: 500 }),
  });
  const deptMap = new Map((deptsQuery.data?.items ?? []).map((d) => [d.id, d.name]));

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const from = total === 0 ? 0 : page * LIMIT + 1;
  const to = page * LIMIT + items.length;
  const defaultCreateType = (FORM_CREATE_TYPES as readonly string[]).includes(partyType)
    ? (partyType as (typeof FORM_CREATE_TYPES)[number]) : "customer";

  function clearFilters() { setPartyType(ALL); setQ(""); setPage(0); }

  async function doDelete() {
    if (!delTarget) return;
    setDeleting(true);
    try {
      await api.del(`/parties/${delTarget.id}`);
      toast.success("Đã xóa đối tượng.");
      setDelTarget(null);
      void qc.invalidateQueries({ queryKey: ["parties"] });
    } catch (e) {
      toast.error(e instanceof ApiError ? PARTY_DELETE_ERR[e.code] ?? e.message : "Không xóa được đối tượng.");
    } finally { setDeleting(false); }
  }

  const th: CSSProperties = { position: "sticky", top: 0, background: "var(--tk-surface2)", padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap", zIndex: 1 };
  const td: CSSProperties = { padding: "9px 12px", borderBottom: "1px solid var(--tk-border)" };
  const sel: CSSProperties = { height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 9px", fontSize: "12.5px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", cursor: "pointer" };
  const iconBtn: CSSProperties = { display: "grid", placeItems: "center", width: 28, height: 28, border: "none", borderRadius: 6, background: "transparent", cursor: "pointer" };

  const state: "denied" | "loading" | "error" | "empty" | "data" = !canView ? "denied"
    : !currentId || query.isLoading ? "loading" : query.isError ? "error" : items.length === 0 ? "empty" : "data";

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
            <span style={{ color: "var(--tk-text)", fontWeight: 600 }}>{isEmployeeView ? "Nhân viên" : "Đối tượng (KH / NCC)"}</span>
          </nav>
          <div style={{ flex: 1 }} />
          {canCreate && (
            <button onClick={() => setForm({ mode: "create", party: null })} style={{ display: "flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
              <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>{isEmployeeView ? "Thêm nhân viên" : "Thêm đối tượng"}
            </button>
          )}
        </div>

        {state === "denied" ? (
          <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", padding: "48px 24px", textAlign: "center" }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>Không có quyền xem đối tượng</div>
            <div style={{ fontSize: 12, color: "var(--tk-faint)" }}>Liên hệ quản trị để được cấp quyền danh mục Đối tượng.</div>
          </div>
        ) : (
          <>
            {/* Toolbar lọc */}
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7, height: 32, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", width: 260 }}>
                <svg viewBox="0 0 20 20" width={13} height={13} style={{ flex: "none", color: "var(--tk-faint)" }} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
                <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Tìm mã / tên / MST / điện thoại" style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", minWidth: 0 }} />
              </div>
              <select value={partyType} onChange={(e) => { setPartyType(e.target.value); setPage(0); }} style={sel}>
                <option value={ALL}>Tất cả loại</option>
                {TYPE_FILTERS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              {filtersActive && <button onClick={clearFilters} style={{ height: 32, padding: "0 11px", border: "none", borderRadius: 7, background: "transparent", color: "var(--tk-muted)", fontSize: "12.5px", cursor: "pointer", fontFamily: "inherit" }}>Xóa lọc</button>}
              <div style={{ flex: 1 }} />
              <button onClick={() => void query.refetch()} title="Tải lại" style={{ display: "grid", placeItems: "center", width: 32, height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer" }}>
                <svg viewBox="0 0 20 20" width={15} height={15} className={query.isFetching ? "animate-spin" : undefined} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M15.5 6.5A6 6 0 106.5 15M15.5 3v3.5H12" /></svg>
              </button>
            </div>

            {/* Bảng */}
            <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
              <div style={{ overflow: "auto" }}>
                <table style={{ width: "100%", minWidth: 860, borderCollapse: "separate", borderSpacing: 0, fontSize: 13 }}>
                  <thead><tr>
                    <th style={{ ...th, width: 48 }}>STT</th>
                    <th style={{ ...th, width: 120 }}>{isEmployeeView ? "Mã NV" : "Mã"}</th>
                    <th style={th}>{isEmployeeView ? "Tên nhân viên" : "Tên đối tượng"}</th>
                    {isEmployeeView ? (
                      <>
                        <th style={{ ...th, width: 170 }}>Chức danh</th>
                        <th style={{ ...th, width: 170 }}>Tên đơn vị</th>
                        <th style={th}>Số tài khoản</th>
                      </>
                    ) : (
                      <>
                        <th style={{ ...th, width: 130 }}>Loại</th>
                        <th style={{ ...th, width: 140 }}>MST</th>
                        <th style={th}>Liên hệ</th>
                      </>
                    )}
                    <th style={{ ...th, width: 130 }}>Trạng thái</th>
                    <th style={{ ...th, width: 84 }} />
                  </tr></thead>
                  <tbody>
                    {state === "loading" && Array.from({ length: 6 }).map((_, i) => (
                      <tr key={i}><td colSpan={8} style={{ padding: "11px 12px", borderBottom: "1px solid var(--tk-border)" }}><div className="tk-skel" style={{ height: 12, borderRadius: 4 }} /></td></tr>
                    ))}
                    {state === "error" && (
                      <tr><td colSpan={8} style={{ padding: 40, textAlign: "center" }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--tk-danger)" }}>Không tải được danh sách đối tượng</div>
                        <button onClick={() => void query.refetch()} style={{ marginTop: 12, height: 30, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Thử lại</button>
                      </td></tr>
                    )}
                    {state === "empty" && (
                      <tr><td colSpan={8} style={{ padding: 44, textAlign: "center" }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{filtersActive ? "Không tìm thấy đối tượng" : "Chưa có đối tượng"}</div>
                        <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 4 }}>{filtersActive ? "Thử đổi hoặc xóa bộ lọc." : "Thêm khách hàng / nhà cung cấp để theo dõi công nợ 131 / 331."}</div>
                        {!filtersActive && canCreate && (
                          <button onClick={() => setForm({ mode: "create", party: null })} style={{ marginTop: 12, display: "inline-flex", alignItems: "center", gap: 6, height: 32, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                            <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg>Thêm đối tượng
                          </button>
                        )}
                      </td></tr>
                    )}
                    {state === "data" && items.map((p, i) => {
                      const m = typeMeta(p.party_type);
                      const active = p.status === "active";
                      return (
                        <tr key={p.id} className="tk-hv2" onClick={() => canUpdate && setForm({ mode: "edit", party: p })} style={{ cursor: canUpdate ? "pointer" : "default" }}>
                          <td style={{ ...td, color: "var(--tk-faint)", fontVariantNumeric: "tabular-nums" }}>{page * LIMIT + i + 1}</td>
                          <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)", fontVariantNumeric: "tabular-nums", fontSize: "12.5px" }}>{p.code}</td>
                          <td style={{ ...td, fontWeight: 500 }}>{p.name}</td>
                          {isEmployeeView ? (
                            <>
                              <td style={{ ...td, color: "var(--tk-muted)" }}>{p.job_title || "—"}</td>
                              <td style={{ ...td, color: "var(--tk-muted)" }}>{p.department_id ? (deptMap.get(p.department_id) ?? "—") : "—"}</td>
                              <td style={{ ...td, color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums" }}>{p.bank_account || "—"}</td>
                            </>
                          ) : (
                            <>
                              <td style={td}>
                                <span style={{ display: "inline-flex", alignItems: "center", height: 21, padding: "0 9px", borderRadius: 99, background: m.bg, color: m.cl, fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>{m.label}</span>
                              </td>
                              <td style={{ ...td, color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums" }}>{p.tax_code || "—"}</td>
                              <td style={td}>
                                <div style={{ fontVariantNumeric: "tabular-nums" }}>{p.phone || <span style={{ color: "var(--tk-faint)" }}>—</span>}</div>
                                {p.email && <div style={{ fontSize: 11, color: "var(--tk-faint)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 200 }}>{p.email}</div>}
                              </td>
                            </>
                          )}
                          <td style={td}>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 21, padding: "0 9px", borderRadius: 99, background: active ? "var(--tk-success-soft)" : "var(--tk-gray-soft)", color: active ? "var(--tk-success)" : "var(--tk-muted)", fontSize: 11, fontWeight: 600 }}>
                              <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{active ? "Đang giao dịch" : "Ngừng theo dõi"}
                            </span>
                          </td>
                          <td style={{ ...td, textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                            <span style={{ display: "inline-flex", gap: 2, justifyContent: "flex-end" }}>
                              {canUpdate && (
                                <button onClick={() => setForm({ mode: "edit", party: p })} title="Sửa" style={{ ...iconBtn, color: "var(--tk-muted)" }}>
                                  <svg viewBox="0 0 20 20" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M12.5 4.5l3 3M4 16l1-3.5 8-8 3 3-8 8L4 16z" /></svg>
                                </button>
                              )}
                              {canDelete && (
                                <button onClick={() => setDelTarget(p)} title="Xóa" style={{ ...iconBtn, color: "var(--tk-faint)" }}>
                                  <svg viewBox="0 0 20 20" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M5 6h10M8 6V4.5h4V6M6.5 6l.5 9.5h6L13.5 6" /></svg>
                                </button>
                              )}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {/* Footer đếm + phân trang */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "9px 16px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontSize: "12.5px", flexWrap: "wrap" }}>
                <span style={{ color: "var(--tk-muted)", fontVariantNumeric: "tabular-nums" }}>{from}–{to} / {total} đối tượng</span>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <button disabled={page === 0 || query.isFetching} onClick={() => setPage((p) => Math.max(0, p - 1))} style={{ display: "flex", alignItems: "center", gap: 4, height: 28, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "11.5px", fontWeight: 500, cursor: "pointer", opacity: page === 0 || query.isFetching ? 0.5 : 1, fontFamily: "inherit" }}>
                    <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 4l-6 6 6 6" /></svg>Trước
                  </button>
                  <button disabled={!query.data?.has_more || query.isFetching} onClick={() => setPage((p) => p + 1)} style={{ display: "flex", alignItems: "center", gap: 4, height: 28, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "11.5px", fontWeight: 500, cursor: "pointer", opacity: !query.data?.has_more || query.isFetching ? 0.5 : 1, fontFamily: "inherit" }}>
                    Sau<svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M8 4l6 6-6 6" /></svg>
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Form Đối tượng (thêm/sửa) — Sheet phải. Nhân viên dùng form riêng 1:1 MISA. */}
      <Sheet open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        {form && (
          (form.mode === "edit" ? form.party?.party_type === "employee" : defaultCreateType === "employee") ? (
            <EmployeeFormDialog
              mode={form.mode}
              party={form.party}
              onClose={() => setForm(null)}
              onSaved={(_rec, addNew) => { void qc.invalidateQueries({ queryKey: ["parties"] }); if (!addNew) setForm(null); }}
            />
          ) : (
            <CustomerFormDialog
              mode={form.mode}
              party={form.party}
              defaultType={(form.mode === "create" ? defaultCreateType : (form.party?.party_type === "supplier" ? "supplier" : "customer")) as "customer" | "supplier"}
              onClose={() => setForm(null)}
              onSaved={(_rec, addNew) => { void qc.invalidateQueries({ queryKey: ["parties"] }); if (!addNew) setForm(null); }}
            />
          )
        )}
      </Sheet>

      {/* Xác nhận xóa mềm */}
      {delTarget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={() => !deleting && setDelTarget(null)}>
          <div style={{ width: 420, background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Xóa đối tượng {delTarget.code}?</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 6, lineHeight: 1.55 }}>{delTarget.name} sẽ được ẩn khỏi danh mục (xóa mềm). Không xóa được nếu đối tượng đã phát sinh chứng từ.</div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button onClick={() => setDelTarget(null)} disabled={deleting} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Hủy</button>
              <button onClick={() => void doDelete()} disabled={deleting} style={{ height: 34, padding: "0 16px", border: "none", borderRadius: 7, background: "var(--tk-danger)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: deleting ? 0.6 : 1, fontFamily: "inherit" }}>{deleting ? "Đang xóa…" : "Xác nhận xóa"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
