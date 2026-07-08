import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { formatDateVN } from "@/shared/format";

/* ============================================================================
 * Công trình, dự án — bespoke (khác SimpleLookupPage vì có dropdown Loại công
 * trình + ngày bắt đầu/kết thúc). GET/POST/PUT/DELETE /projects (lib/simpleLookup.ts).
 * ========================================================================== */

type ProjectType = { id: string; code: string; name: string };
type Project = { id: string; code: string; name: string; project_type_id: string | null; start_date: string | null; end_date: string | null; status: string; note: string | null };

const th: CSSProperties = { position: "sticky", top: 0, background: "var(--tk-surface2)", padding: "7px 12px", borderBottom: "1px solid var(--tk-border)", textAlign: "left", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };
const td: CSSProperties = { padding: "9px 12px", borderBottom: "1px solid var(--tk-border)" };

export default function ProjectsPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);
  const canCreate = can(perms, "Voucher", "create");
  const canUpdate = can(perms, "Voucher", "update");
  const canDelete = can(perms, "Voucher", "delete");

  const [form, setForm] = useState<{ mode: "create" | "edit"; row: Project | null } | null>(null);

  const listQuery = useQuery({
    queryKey: ["projects", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: Project[] }>("/projects", { limit: 500 }),
  });
  const typesQuery = useQuery({
    queryKey: ["project-types", currentId], enabled: !!currentId,
    queryFn: () => api.get<{ items: ProjectType[] }>("/project-types", { limit: 500 }),
  });
  const items = listQuery.data?.items ?? [];
  const typeMap = new Map((typesQuery.data?.items ?? []).map((t) => [t.id, t]));

  async function del(row: Project) {
    if (!confirm(`Xóa công trình "${row.name}"?`)) return;
    try { await api.del(`/projects/${row.id}`); toast.success("Đã xóa."); void qc.invalidateQueries({ queryKey: ["projects"] }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Không xóa được."); }
  }

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ maxWidth: 1080, margin: "0 auto", padding: "18px 24px 40px", fontSize: "13.5px", color: "var(--tk-text)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button onClick={() => nav("/danh-muc")} style={{ display: "grid", placeItems: "center", width: 28, height: 28, border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", cursor: "pointer" }}>
            <svg viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 4l-6 6 6 6" /></svg>
          </button>
          <nav style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "12.5px", color: "var(--tk-faint)" }}>
            <span onClick={() => nav("/danh-muc")} style={{ color: "var(--tk-muted)", cursor: "pointer" }}>Danh mục</span><span>/</span>
            <span style={{ color: "var(--tk-text)", fontWeight: 600 }}>Công trình, dự án</span>
          </nav>
          <div style={{ flex: 1 }} />
          {canCreate && (
            <button onClick={() => setForm({ mode: "create", row: null })} style={{ height: 32, padding: "0 12px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Thêm công trình</button>
          )}
        </div>

        <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", minWidth: 760, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={{ ...th, width: 120 }}>Mã</th><th style={th}>Tên công trình</th><th style={th}>Loại công trình</th>
                <th style={th}>Thời gian</th><th style={{ ...th, width: 120 }}>Trạng thái</th><th style={{ ...th, width: 70 }} />
              </tr></thead>
              <tbody>
                {listQuery.isLoading && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--tk-faint)" }}>Đang tải…</td></tr>}
                {items.length === 0 && !listQuery.isLoading && <tr><td colSpan={6} style={{ padding: 30, textAlign: "center", color: "var(--tk-faint)" }}>Chưa có công trình, dự án.</td></tr>}
                {items.map((r) => (
                  <tr key={r.id} className="tk-hv2" style={{ cursor: canUpdate ? "pointer" : "default" }} onClick={() => canUpdate && setForm({ mode: "edit", row: r })}>
                    <td style={{ ...td, fontWeight: 600, color: "var(--tk-primary)" }}>{r.code}</td>
                    <td style={{ ...td, fontWeight: 500 }}>{r.name}</td>
                    <td style={{ ...td, color: "var(--tk-muted)" }}>{r.project_type_id ? (typeMap.get(r.project_type_id)?.name ?? "—") : "—"}</td>
                    <td style={{ ...td, color: "var(--tk-muted)", fontSize: "12.5px" }}>{r.start_date ? formatDateVN(r.start_date) : "—"}{r.end_date ? ` → ${formatDateVN(r.end_date)}` : ""}</td>
                    <td style={td}>
                      <span style={{ display: "inline-flex", alignItems: "center", height: 21, padding: "0 9px", borderRadius: 99, background: r.status === "active" ? "var(--tk-success-soft)" : "var(--tk-gray-soft)", color: r.status === "active" ? "var(--tk-success)" : "var(--tk-muted)", fontSize: 11, fontWeight: 600 }}>{r.status === "active" ? "Đang dùng" : "Ngừng dùng"}</span>
                    </td>
                    <td style={{ ...td, textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                      {canDelete && <button onClick={() => void del(r)} style={{ width: 26, height: 26, border: "none", borderRadius: 6, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Sheet open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
        {form && (
          <ProjectForm
            row={form.row} mode={form.mode} types={typesQuery.data?.items ?? []}
            onSaved={() => { setForm(null); void qc.invalidateQueries({ queryKey: ["projects"] }); }}
          />
        )}
      </Sheet>
    </div>
  );
}

function ProjectForm({ row, mode, types, onSaved }: { row: Project | null; mode: "create" | "edit"; types: ProjectType[]; onSaved: () => void }) {
  const [code, setCode] = useState(row?.code ?? "");
  const [name, setName] = useState(row?.name ?? "");
  const [typeId, setTypeId] = useState(row?.project_type_id ?? "");
  const [startDate, setStartDate] = useState(row?.start_date ?? "");
  const [endDate, setEndDate] = useState(row?.end_date ?? "");
  const [status, setStatus] = useState(row?.status ?? "active");
  const [busy, setBusy] = useState(false);

  const label: CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
  const input: CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };

  async function submit() {
    if (!code.trim() || !name.trim()) return toast.error("Chưa nhập mã/tên.");
    setBusy(true);
    const payload = { code: code.trim(), name: name.trim(), project_type_id: typeId || null, start_date: startDate || null, end_date: endDate || null, status };
    try {
      if (mode === "create") await api.post("/projects", payload); else await api.put(`/projects/${row!.id}`, payload);
      toast.success(mode === "create" ? "Đã thêm." : "Đã lưu.");
      onSaved();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Không lưu được."); } finally { setBusy(false); }
  }

  return (
    <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-md">
      <div style={{ padding: "18px 20px", borderBottom: "1px solid var(--tk-border)" }}>
        <SheetTitle style={{ fontSize: 16 }}>{mode === "create" ? "Thêm công trình" : "Sửa công trình"}</SheetTitle>
      </div>
      <div style={{ padding: 20, display: "grid", gap: 12, flex: 1 }}>
        <div><label style={label}>Mã *</label><input value={code} onChange={(e) => setCode(e.target.value)} style={input} /></div>
        <div><label style={label}>Tên công trình *</label><input value={name} onChange={(e) => setName(e.target.value)} style={input} /></div>
        <div><label style={label}>Loại công trình</label>
          <select value={typeId} onChange={(e) => setTypeId(e.target.value)} style={input}>
            <option value="">— Chọn —</option>
            {types.map((t) => <option key={t.id} value={t.id}>{t.code} - {t.name}</option>)}
          </select>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div><label style={label}>Ngày bắt đầu</label><input type="date" value={startDate ?? ""} onChange={(e) => setStartDate(e.target.value)} style={input} /></div>
          <div><label style={label}>Ngày kết thúc</label><input type="date" value={endDate ?? ""} onChange={(e) => setEndDate(e.target.value)} style={input} /></div>
        </div>
        <div><label style={label}>Trạng thái</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)} style={input}>
            <option value="active">Đang dùng</option><option value="inactive">Ngừng dùng</option>
          </select>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "14px 20px", borderTop: "1px solid var(--tk-border)" }}>
        <button disabled={busy} onClick={() => void submit()} style={{ height: 36, padding: "0 20px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>Lưu</button>
      </div>
    </SheetContent>
  );
}
