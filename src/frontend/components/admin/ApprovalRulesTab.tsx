import { useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatMoney, formatMoneyInput, parseMoney } from "@/shared/format";

/* ===========================================================================
 * Tab "Hạn mức duyệt" — bậc thang duyệt chứng từ (doc 45 §7A.5, endpoints 45-48).
 * Restyle theo phong cách bản Vue (AdminPage/UserRoleTab): toolbar + card + bảng
 * native + modal overlay inline-style + biến --tk-*. GIỮ NGUYÊN wiring REST
 * (/approval-rules) và toàn bộ logic CRUD.
 * ========================================================================= */

type Rule = {
  id: string;
  voucher_type: string;
  level: number;
  min_amount: number;
  max_amount: number | null;
  required_role: string;
  sort_order: number;
};

const VOUCHER_TYPES = [
  { v: "PV", label: "Phiếu chi (PV)" },
  { v: "RV", label: "Phiếu thu (RV)" },
  { v: "JV", label: "Chứng từ NVK (JV)" },
  { v: "SI", label: "Hóa đơn bán (SI)" },
  { v: "PI", label: "Hóa đơn mua (PI)" },
];
const ROLES = [
  { v: "general_accountant", label: "Kế toán viên" },
  { v: "chief_accountant", label: "Kế toán trưởng" },
  { v: "tenant_admin", label: "Quản trị" },
];
const roleLabel = (r: string) => ROLES.find((x) => x.v === r)?.label ?? r;
const typeLabel = (t: string) => VOUCHER_TYPES.find((x) => x.v === t)?.label ?? t;

type FormState = {
  voucher_type: string;
  level: string;
  min_amount: number;
  max_amount: number | null;
  required_role: string;
  sort_order: string;
};
const emptyForm: FormState = {
  voucher_type: "PV", level: "1", min_amount: 0, max_amount: null,
  required_role: "chief_accountant", sort_order: "1",
};

/* ---- style tokens dùng chung (inline, --tk-*) ----------------------------- */
const TH: CSSProperties = {
  textAlign: "left", padding: "9px 14px", fontSize: 11, fontWeight: 600,
  color: "var(--tk-muted)", textTransform: "uppercase", letterSpacing: ".03em", whiteSpace: "nowrap",
};
const overlayStyle: CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 120,
  display: "grid", placeItems: "center", padding: 20,
};
const modalStyle: CSSProperties = {
  width: 560, maxWidth: "calc(100vw - 40px)", maxHeight: "calc(100vh - 60px)", overflow: "auto",
  background: "var(--tk-surface)", borderRadius: 12, boxShadow: "var(--tk-shadow-lg)",
  padding: "18px 20px", animation: "tkPopIn .16s ease",
};
const labelStyle: CSSProperties = {
  display: "block", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4,
};
const inputStyle: CSSProperties = {
  width: "100%", height: 34, border: "1px solid var(--tk-border)", borderRadius: 8,
  padding: "0 11px", fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)",
  color: "var(--tk-text)", outline: "none",
};
const selectStyle: CSSProperties = { ...inputStyle, cursor: "pointer" };

function IconBtn({ title, danger, onClick, d }: { title: string; danger?: boolean; onClick: () => void; d: string }) {
  return (
    <button
      type="button"
      title={title}
      className="tk-icon-btn"
      style={{ width: 28, height: 28, color: danger ? "var(--tk-danger)" : "var(--tk-muted)" }}
      onClick={onClick}
    >
      <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
        <path d={d} />
      </svg>
    </button>
  );
}

const PENCIL = "M13.2 3.8l3 3M4 16l.7-3 8.5-8.5 3 3L7.7 16.3z";
const TRASH = "M4.5 6h11M8 6V4.6h4V6M6 6l.6 10h6.8l.6-10";

export function ApprovalRulesTab() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [delTarget, setDelTarget] = useState<Rule | null>(null);

  const rulesQuery = useQuery({
    queryKey: ["approval-rules", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<{ items: Rule[] }>("/approval-rules"),
  });
  const rules = rulesQuery.data?.items ?? [];

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setDialogOpen(true);
  }
  function openEdit(r: Rule) {
    setEditing(r);
    setForm({
      voucher_type: r.voucher_type, level: String(r.level), min_amount: r.min_amount,
      max_amount: r.max_amount, required_role: r.required_role, sort_order: String(r.sort_order),
    });
    setDialogOpen(true);
  }

  async function save() {
    setSaving(true);
    try {
      const payload = {
        voucher_type: form.voucher_type,
        level: Number(form.level) || 1,
        min_amount: form.min_amount,
        max_amount: form.max_amount,
        required_role: form.required_role,
        sort_order: Number(form.sort_order) || 0,
      };
      if (editing) await api.patch(`/approval-rules/${editing.id}`, payload);
      else await api.post("/approval-rules", payload);
      toast.success(editing ? "Đã cập nhật quy tắc duyệt." : "Đã thêm quy tắc duyệt.");
      setDialogOpen(false);
      void qc.invalidateQueries({ queryKey: ["approval-rules", currentId] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không lưu được quy tắc.");
    } finally {
      setSaving(false);
    }
  }

  async function doDelete() {
    if (!delTarget) return;
    try {
      await api.del(`/approval-rules/${delTarget.id}`);
      toast.success("Đã xóa quy tắc duyệt.");
      void qc.invalidateQueries({ queryKey: ["approval-rules", currentId] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không xóa được quy tắc.");
    } finally {
      setDelTarget(null);
    }
  }

  return (
    <div>
      {/* Toolbar */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220, fontSize: "12.5px", color: "var(--tk-faint)" }}>
          Bậc thang duyệt chứng từ theo loại &amp; khoảng số tiền — chứng từ vượt hạn mức phải được duyệt trước khi ghi sổ (doc 45 §7A.5)
        </div>
        <button type="button" className="tk-ghost" disabled={rulesQuery.isFetching} onClick={() => void rulesQuery.refetch()}>
          Tải lại
        </button>
        <button type="button" className="tk-cta" onClick={openCreate}>+ Thêm quy tắc</button>
      </div>

      {/* Card + bảng */}
      <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
        {rulesQuery.isLoading ? (
          <div style={{ padding: "24px 16px", textAlign: "center", fontSize: "12.5px", color: "var(--tk-faint)" }}>Đang tải quy tắc duyệt…</div>
        ) : rulesQuery.isError ? (
          <div style={{ padding: "24px 16px", textAlign: "center" }}>
            <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--tk-danger)" }}>Không tải được quy tắc duyệt</div>
            <button type="button" className="tk-retry" onClick={() => void rulesQuery.refetch()}>Thử lại</button>
          </div>
        ) : rules.length === 0 ? (
          <div style={{ padding: "32px 16px", textAlign: "center" }}>
            <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Chưa có quy tắc duyệt</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 5, maxWidth: 430, marginInline: "auto", lineHeight: 1.6 }}>
              Thêm bậc thang duyệt để chứng từ vượt hạn mức phải được duyệt trước khi ghi sổ.
            </div>
            <button type="button" className="tk-cta" style={{ marginTop: 14 }} onClick={openCreate}>+ Thêm quy tắc</button>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
              <thead>
                <tr style={{ background: "var(--tk-surface2)" }}>
                  <th style={TH}>Loại chứng từ</th>
                  <th style={{ ...TH, textAlign: "center" }}>Cấp</th>
                  <th style={{ ...TH, textAlign: "right" }}>Từ (≥)</th>
                  <th style={{ ...TH, textAlign: "right" }}>Đến (≤)</th>
                  <th style={TH}>Vai trò duyệt</th>
                  <th style={{ ...TH, textAlign: "center" }}>Thứ tự</th>
                  <th style={{ ...TH, textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--tk-border)" }}>
                    <td style={{ padding: "10px 14px", fontWeight: 500, whiteSpace: "nowrap" }}>{typeLabel(r.voucher_type)}</td>
                    <td className="tabular-nums" style={{ padding: "10px 14px", textAlign: "center" }}>{r.level}</td>
                    <td className="tabular-nums" style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap" }}>{formatMoney(r.min_amount)}</td>
                    <td className="tabular-nums" style={{ padding: "10px 14px", textAlign: "right", whiteSpace: "nowrap", color: "var(--tk-muted)" }}>
                      {r.max_amount === null ? "Không giới hạn" : formatMoney(r.max_amount)}
                    </td>
                    <td style={{ padding: "10px 14px" }}>
                      <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 99, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", fontSize: 11, fontWeight: 600 }}>
                        {roleLabel(r.required_role)}
                      </span>
                    </td>
                    <td className="tabular-nums" style={{ padding: "10px 14px", textAlign: "center", color: "var(--tk-muted)" }}>{r.sort_order}</td>
                    <td style={{ padding: "8px 14px", textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        <IconBtn title="Sửa quy tắc" d={PENCIL} onClick={() => openEdit(r)} />
                        <IconBtn title="Xóa quy tắc" danger d={TRASH} onClick={() => setDelTarget(r)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal thêm/sửa */}
      {dialogOpen && (
        <div style={overlayStyle} onClick={(e) => { if (e.target === e.currentTarget) setDialogOpen(false); }}>
          <div style={modalStyle}>
            <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: "-.01em" }}>{editing ? "Sửa quy tắc duyệt" : "Thêm quy tắc duyệt"}</div>
            <div style={{ fontSize: 12, color: "var(--tk-faint)", marginTop: 2 }}>Cấu hình bậc thang duyệt theo loại chứng từ và khoảng số tiền.</div>

            <div style={{ marginTop: 14, display: "grid", gap: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={labelStyle}>Loại chứng từ</label>
                  <select style={selectStyle} value={form.voucher_type} onChange={(e) => setForm((f) => ({ ...f, voucher_type: e.target.value }))}>
                    {VOUCHER_TYPES.map((t) => <option key={t.v} value={t.v}>{t.label}</option>)}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Cấp duyệt</label>
                  <input type="number" min={1} style={inputStyle} value={form.level} onChange={(e) => setForm((f) => ({ ...f, level: e.target.value }))} />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={labelStyle}>Từ số tiền (≥)</label>
                  <input inputMode="numeric" className="tabular-nums" style={{ ...inputStyle, textAlign: "right" }}
                    value={formatMoneyInput(form.min_amount)}
                    onChange={(e) => setForm((f) => ({ ...f, min_amount: parseMoney(e.target.value) }))} />
                </div>
                <div>
                  <label style={labelStyle}>Đến số tiền (≤)</label>
                  <input inputMode="numeric" className="tabular-nums" style={{ ...inputStyle, textAlign: "right" }}
                    placeholder="Không giới hạn"
                    value={form.max_amount === null ? "" : formatMoneyInput(form.max_amount)}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      setForm((f) => ({ ...f, max_amount: raw === "" ? null : parseMoney(raw) }));
                    }} />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={labelStyle}>Vai trò duyệt</label>
                  <select style={selectStyle} value={form.required_role} onChange={(e) => setForm((f) => ({ ...f, required_role: e.target.value }))}>
                    {ROLES.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Thứ tự áp dụng</label>
                  <input type="number" min={0} style={inputStyle} value={form.sort_order} onChange={(e) => setForm((f) => ({ ...f, sort_order: e.target.value }))} />
                </div>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button type="button" className="tk-ghost" disabled={saving} onClick={() => setDialogOpen(false)}>Hủy</button>
              <button type="button" className="tk-cta" disabled={saving} onClick={() => void save()}>{saving ? "Đang lưu…" : "Lưu"}</button>
            </div>
          </div>
        </div>
      )}

      {/* Xác nhận xóa */}
      {delTarget && (
        <div style={overlayStyle} onClick={(e) => { if (e.target === e.currentTarget) setDelTarget(null); }}>
          <div style={{ ...modalStyle, width: 420 }}>
            <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: "-.01em" }}>Xóa quy tắc duyệt?</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 8, lineHeight: 1.6 }}>
              Xóa quy tắc <b>{typeLabel(delTarget.voucher_type)}</b> cấp {delTarget.level}. Không thể hoàn tác.
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
              <button type="button" className="tk-ghost" onClick={() => setDelTarget(null)}>Hủy</button>
              <button type="button" className="tk-cta" style={{ background: "var(--tk-danger)" }} onClick={() => void doDelete()}>Xóa</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
