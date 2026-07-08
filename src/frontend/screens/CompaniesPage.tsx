import { useState, type CSSProperties } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore, type Company } from "@/stores/company";
import { useAuthStore, can } from "@/stores/auth";
import { useIsMobile } from "@/hooks/useIsMobile";

/* ===========================================================================
 * Danh mục / Công ty (doc 44 §C) — restyle theo phong cách bản Vue
 * (AdminPage/UserRoleTab): header h1 + subtitle, toolbar lọc, bảng native
 * (desktop) / thẻ (mobile), modal overlay inline-style, biến --tk-*.
 * GIỮ NGUYÊN wiring REST (/companies) + logic CRUD + validate zod + phân quyền.
 * ========================================================================= */

/** Chế độ kế toán áp dụng (khớp enum backend companies: TT99|TT200|TT133). */
const REGIMES = [
  { value: "TT99", label: "TT99 — Doanh nghiệp siêu nhỏ" },
  { value: "TT200", label: "TT200 — Chế độ kế toán DN" },
  { value: "TT133", label: "TT133 — DN nhỏ và vừa" },
] as const;

const CURRENCIES = ["VND", "USD", "EUR", "JPY"] as const;

const REGIME_LABEL: Record<string, string> = Object.fromEntries(REGIMES.map((r) => [r.value, r.value]));

const COMPANY_ERR: Record<string, string> = {
  UNIQUE_CONFLICT: "Mã công ty đã tồn tại.",
  COMPANY_CODE_LOCKED: "Công ty đã phát sinh sổ cái — không được đổi mã.",
  COMPANY_FORBIDDEN: "Bạn không có quyền sửa công ty này.",
  COMPANY_NOT_FOUND: "Không tìm thấy công ty.",
  VALIDATION_ERROR: "Dữ liệu chưa hợp lệ.",
};
function companyErrorMessage(e: unknown): string {
  if (e instanceof ApiError) return COMPANY_ERR[e.code] ?? e.message;
  return "Không lưu được công ty.";
}

const schema = z.object({
  code: z.string().trim().min(1, "Nhập mã công ty").max(64),
  name: z.string().trim().min(1, "Nhập tên công ty").max(255),
  tax_code: z.string().trim().max(64).optional().or(z.literal("")),
  accounting_regime: z.enum(["TT99", "TT200", "TT133"]),
  base_currency: z.string().trim().min(1).max(8),
});
type FormValues = z.infer<typeof schema>;

/* ---- style tokens dùng chung (inline, --tk-*) ----------------------------- */
const TH: CSSProperties = {
  textAlign: "left", padding: "9px 14px", fontSize: 11, fontWeight: 600,
  color: "var(--tk-muted)", textTransform: "uppercase", letterSpacing: ".03em", whiteSpace: "nowrap",
};
const CARD: CSSProperties = {
  background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10,
  boxShadow: "var(--tk-shadow)", overflow: "hidden",
};
const overlayStyle: CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 120,
  display: "grid", placeItems: "center", padding: 20,
};
const modalStyle: CSSProperties = {
  width: 580, maxWidth: "calc(100vw - 40px)", maxHeight: "calc(100vh - 60px)", overflow: "auto",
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
const errStyle: CSSProperties = { fontSize: 11, color: "var(--tk-danger)", marginTop: 4 };

const PENCIL = "M13.2 3.8l3 3M4 16l.7-3 8.5-8.5 3 3L7.7 16.3z";

/** Pill trạng thái (phong cách UserRoleTab.vue). */
function StatusBadge({ status }: { status: string }) {
  const active = status === "active";
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99,
      fontSize: 11, fontWeight: 600,
      background: active ? "var(--tk-success-soft)" : "var(--tk-gray-soft)",
      color: active ? "var(--tk-success)" : "var(--tk-muted)",
    }}>
      <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />
      {active ? "Đang hoạt động" : "Ngừng"}
    </span>
  );
}

/** Form gốc Công ty (inline modal) — POST /companies · PUT /companies/:id. */
function CompanyFormDialog({
  mode,
  company,
  onSaved,
  onClose,
}: {
  mode: "create" | "edit";
  company: Company | null;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      code: company?.code ?? "",
      name: company?.name ?? "",
      tax_code: company?.tax_code ?? "",
      accounting_regime: (company?.accounting_regime as FormValues["accounting_regime"]) ?? "TT99",
      base_currency: company?.base_currency ?? "VND",
    },
  });

  async function onSubmit(values: FormValues) {
    const payload = {
      code: values.code.trim(),
      name: values.name.trim(),
      tax_code: values.tax_code?.trim() || null,
      accounting_regime: values.accounting_regime,
      base_currency: values.base_currency.trim().toUpperCase(),
    };
    setSubmitting(true);
    try {
      if (mode === "edit" && company) {
        await api.put<{ item: Company }>(`/companies/${company.id}`, payload);
        toast.success("Đã cập nhật công ty.");
      } else {
        await api.post<{ item: Company }>("/companies", payload);
        toast.success("Đã tạo công ty.");
      }
      onSaved();
    } catch (e) {
      toast.error(companyErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={overlayStyle} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={modalStyle}>
        <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: "-.01em" }}>{mode === "edit" ? "Sửa công ty" : "Thêm công ty"}</div>
        <div style={{ fontSize: 12, color: "var(--tk-faint)", marginTop: 2 }}>
          Mã công ty là duy nhất toàn hệ thống.{mode === "edit" && " Không đổi được mã sau khi đã phát sinh sổ cái."}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} style={{ marginTop: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 12 }}>
            <div>
              <label style={labelStyle} htmlFor="com-code">Mã công ty</label>
              <input id="com-code" placeholder="Vd CTY01" style={inputStyle} {...register("code")} />
              {errors.code && <p style={errStyle}>{errors.code.message}</p>}
            </div>
            <div>
              <label style={labelStyle} htmlFor="com-name">Tên công ty</label>
              <input id="com-name" placeholder="Vd Công ty TNHH ABC" style={inputStyle} {...register("name")} />
              {errors.name && <p style={errStyle}>{errors.name.message}</p>}
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <label style={labelStyle} htmlFor="com-tax">Mã số thuế (MST)</label>
            <input id="com-tax" placeholder="Vd 0312345678" style={inputStyle} {...register("tax_code")} />
          </div>

          <div style={{ marginTop: 12, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              <label style={labelStyle}>Chế độ kế toán</label>
              <Controller
                control={control}
                name="accounting_regime"
                render={({ field }) => (
                  <select style={selectStyle} value={field.value} onChange={(e) => field.onChange(e.target.value)}>
                    {REGIMES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </select>
                )}
              />
            </div>
            <div>
              <label style={labelStyle}>Đơn vị tiền tệ</label>
              <Controller
                control={control}
                name="base_currency"
                render={({ field }) => (
                  <select style={selectStyle} value={field.value} onChange={(e) => field.onChange(e.target.value)}>
                    {CURRENCIES.map((cur) => <option key={cur} value={cur}>{cur}</option>)}
                  </select>
                )}
              />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
            <button type="button" className="tk-ghost" onClick={onClose}>Hủy</button>
            <button type="submit" className="tk-cta" disabled={submitting}>{submitting ? "Đang lưu…" : "Lưu"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function CompaniesPage() {
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const currentId = useCompanyStore((s) => s.currentId);
  const perms = useAuthStore((s) => s.perms);

  const canView = can(perms, "Company", "view");
  const canCreate = can(perms, "Company", "create");
  const canUpdate = can(perms, "Company", "update");

  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ mode: "create" | "edit"; company: Company | null } | null>(null);

  const query = useQuery({
    queryKey: ["companies", "list", q.trim()],
    enabled: canView,
    queryFn: () => api.get<{ items: Company[] }>("/companies", { q: q.trim() || undefined }),
  });

  const items = query.data?.items ?? [];
  const filtersActive = q.trim() !== "";

  /** Sau khi tạo/sửa: đóng form + làm mới cả list lẫn cache switcher (["companies"]). */
  function afterSaved() {
    setForm(null);
    void qc.invalidateQueries({ queryKey: ["companies"] });
  }

  /* ---- các khối trạng thái (loading/error/empty/perm) --------------------- */
  function StateCard({ children }: { children: React.ReactNode }) {
    return <div style={CARD}><div style={{ padding: "32px 20px", textAlign: "center" }}>{children}</div></div>;
  }

  let content: React.ReactNode;
  if (!canView) {
    content = (
      <StateCard>
        <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Không có quyền xem</div>
        <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 6 }}>Bạn không có quyền xem danh mục công ty.</div>
      </StateCard>
    );
  } else if (query.isLoading) {
    content = <StateCard><span style={{ fontSize: "12.5px", color: "var(--tk-faint)" }}>Đang tải danh sách công ty…</span></StateCard>;
  } else if (query.isError) {
    content = (
      <StateCard>
        <div style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--tk-danger)" }}>Không tải được danh sách công ty</div>
        <button type="button" className="tk-retry" onClick={() => void query.refetch()}>Thử lại</button>
      </StateCard>
    );
  } else if (items.length === 0) {
    content = filtersActive ? (
      <StateCard>
        <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Không tìm thấy công ty</div>
        <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 6 }}>Không có công ty nào khớp bộ lọc.</div>
        <button type="button" className="tk-ghost" style={{ marginTop: 14 }} onClick={() => setQ("")}>Xóa lọc</button>
      </StateCard>
    ) : (
      <StateCard>
        <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Chưa có công ty</div>
        <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 6, maxWidth: 420, marginInline: "auto", lineHeight: 1.6 }}>
          Tạo công ty (đơn vị hạch toán) đầu tiên để bắt đầu ghi sổ.
        </div>
        {canCreate && <button type="button" className="tk-cta" style={{ marginTop: 14 }} onClick={() => setForm({ mode: "create", company: null })}>+ Thêm công ty</button>}
      </StateCard>
    );
  } else if (isMobile) {
    content = (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {items.map((cpy) => (
          <div key={cpy.id} style={{ ...CARD, padding: 12 }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <span className="tabular-nums" style={{ fontWeight: 600, color: "var(--tk-primary)" }}>{cpy.code}</span>
                  {cpy.id === currentId && (
                    <span style={{ padding: "1px 7px", borderRadius: 99, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", fontSize: "10.5px", fontWeight: 600 }}>Hiện hành</span>
                  )}
                </div>
                <div style={{ marginTop: 2, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cpy.name}</div>
                <div style={{ marginTop: 2, fontSize: 11.5, color: "var(--tk-faint)" }}>
                  {REGIME_LABEL[cpy.accounting_regime] ?? cpy.accounting_regime} · {cpy.base_currency}
                  {cpy.tax_code ? ` · MST ${cpy.tax_code}` : ""}
                </div>
              </div>
              <div style={{ display: "flex", flexShrink: 0, alignItems: "center", gap: 6 }}>
                <StatusBadge status={cpy.status} />
                {canUpdate && (
                  <button type="button" className="tk-icon-btn" style={{ width: 28, height: 28 }} title="Sửa công ty" onClick={() => setForm({ mode: "edit", company: cpy })}>
                    <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d={PENCIL} /></svg>
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  } else {
    content = (
      <div style={CARD}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
            <thead>
              <tr style={{ background: "var(--tk-surface2)" }}>
                <th style={{ ...TH, textAlign: "center", width: 52 }}>STT</th>
                <th style={TH}>Mã</th>
                <th style={TH}>Tên công ty</th>
                <th style={TH}>MST</th>
                <th style={TH}>Chế độ</th>
                <th style={TH}>Tiền tệ</th>
                <th style={TH}>Trạng thái</th>
                <th style={{ ...TH, textAlign: "right" }}>Hành động</th>
              </tr>
            </thead>
            <tbody>
              {items.map((cpy, i) => (
                <tr key={cpy.id} style={{ borderTop: "1px solid var(--tk-border)", background: cpy.id === currentId ? "var(--tk-primary-soft)" : "transparent" }}>
                  <td className="tabular-nums" style={{ padding: "10px 14px", textAlign: "center", color: "var(--tk-muted)" }}>{i + 1}</td>
                  <td style={{ padding: "10px 14px", whiteSpace: "nowrap" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                      <span className="tabular-nums" style={{ fontWeight: 600, color: "var(--tk-primary)" }}>{cpy.code}</span>
                      {cpy.id === currentId && (
                        <span style={{ padding: "1px 7px", borderRadius: 99, background: "var(--tk-surface)", color: "var(--tk-primary)", border: "1px solid var(--tk-primary-soft)", fontSize: "10.5px", fontWeight: 600 }}>Hiện hành</span>
                      )}
                    </span>
                  </td>
                  <td style={{ padding: "10px 14px" }}>{cpy.name}</td>
                  <td className="tabular-nums" style={{ padding: "10px 14px", whiteSpace: "nowrap" }}>{cpy.tax_code || <span style={{ color: "var(--tk-faint)" }}>—</span>}</td>
                  <td style={{ padding: "10px 14px" }}>
                    <span style={{ display: "inline-block", padding: "1px 7px", borderRadius: 6, border: "1px solid var(--tk-border2)", color: "var(--tk-muted)", fontSize: 11, fontWeight: 600 }}>
                      {REGIME_LABEL[cpy.accounting_regime] ?? cpy.accounting_regime}
                    </span>
                  </td>
                  <td className="tabular-nums" style={{ padding: "10px 14px", whiteSpace: "nowrap" }}>{cpy.base_currency}</td>
                  <td style={{ padding: "10px 14px" }}><StatusBadge status={cpy.status} /></td>
                  <td style={{ padding: "8px 14px", textAlign: "right" }}>
                    {canUpdate && (
                      <button type="button" className="tk-icon-btn" style={{ width: 28, height: 28, marginLeft: "auto" }} title="Sửa công ty" onClick={() => setForm({ mode: "edit", company: cpy })}>
                        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d={PENCIL} /></svg>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 1080, margin: "0 auto" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-.02em" }}>Công ty</h1>
          <div style={{ fontSize: "12.5px", color: "var(--tk-faint)", marginTop: 2 }}>
            Danh mục / Đơn vị hạch toán — chế độ kế toán &amp; đơn vị tiền tệ (doc 44 §C)
          </div>
        </div>
        {canCreate && (
          <button type="button" className="tk-cta" onClick={() => setForm({ mode: "create", company: null })}>+ Thêm công ty</button>
        )}
      </div>

      {/* Toolbar lọc */}
      {canView && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <div style={{ position: "relative", flex: 1, minWidth: 200, maxWidth: 320 }}>
            <svg viewBox="0 0 20 20" width="14" height="14" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} fill="none" stroke="var(--tk-faint)" strokeWidth={1.6} strokeLinecap="round"><path d="M9 14.5a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM13 13l4 4" /></svg>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Tìm mã / tên công ty"
              style={{ ...inputStyle, height: 32, padding: "0 10px 0 30px", fontSize: "12.5px" }}
            />
          </div>
          {filtersActive && <button type="button" className="tk-ghost" onClick={() => setQ("")}>Xóa lọc</button>}
          <button type="button" className="tk-ghost" style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 }} onClick={() => void query.refetch()} title="Tải lại">
            <svg viewBox="0 0 20 20" width="13" height="13" className={query.isFetching ? "animate-spin" : undefined} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M16 10a6 6 0 11-1.8-4.3M16 2.5V6h-3.5" /></svg>
            Tải lại
          </button>
        </div>
      )}

      {content}

      {/* Ghi chú khóa mã */}
      {canView && items.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 10, fontSize: "11.5px", color: "var(--tk-faint)" }}>
          <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9V6.5a4 4 0 018 0V9M4.8 9h10.4v7H4.8z" /></svg>
          {items.length} công ty · mã bị khóa sau khi công ty đã phát sinh sổ cái
        </div>
      )}

      {/* Form gốc Công ty (inline modal) */}
      {form && <CompanyFormDialog mode={form.mode} company={form.company} onSaved={afterSaved} onClose={() => setForm(null)} />}
    </div>
  );
}
