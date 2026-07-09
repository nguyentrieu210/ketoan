import { useState, type CSSProperties } from "react";
import { toast } from "sonner";

/* ============================================================================
 * Modal "Thêm thông tin người phụ thuộc" — port 1:1 MISA AMIS: 2 cột (Thông tin
 * người phụ thuộc + Thông tin khai sinh). Overlay giữa màn (trên Sheet nhân viên).
 * Không gọi API — trả object cho EmployeeFormDialog gộp vào danh sách, lưu cùng NV.
 * ========================================================================== */

export type Dependent = {
  full_name: string; relationship: string; tax_code: string; birth_date: string;
  deduction_from: string; deduction_to: string; nationality: string;
  document_type: string; document_number: string;
  birth_book_no: string; birth_country: string; birth_province: string; birth_district: string; birth_ward: string;
};

export const emptyDependent = (): Dependent => ({
  full_name: "", relationship: "Con", tax_code: "", birth_date: "", deduction_from: "", deduction_to: "",
  nationality: "Việt Nam", document_type: "", document_number: "",
  birth_book_no: "", birth_country: "Việt Nam", birth_province: "", birth_district: "", birth_ward: "",
});

const RELATIONSHIPS = ["Con", "Vợ", "Chồng", "Cha", "Mẹ", "Anh ruột", "Chị ruột", "Em ruột", "Ông nội", "Bà nội", "Ông ngoại", "Bà ngoại", "Cháu", "Khác"];
const DOC_TYPES = [
  { value: "cccd", label: "Căn cước công dân" }, { value: "cmnd", label: "Chứng minh nhân dân" },
  { value: "passport", label: "Hộ chiếu" }, { value: "birth_cert", label: "Giấy khai sinh" },
];
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

const lb: CSSProperties = { display: "block", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4 };
const fi: CSSProperties = { width: "100%", height: 32, border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 9px", fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
const req: CSSProperties = { color: "var(--tk-danger)" };

/** Tách "YYYY-MM" → {m, y}; ghép lại khi đủ. */
function splitYM(s: string): { m: string; y: string } {
  const [y, m] = (s || "").split("-");
  return { m: m ? String(Number(m)) : "", y: y ?? "" };
}
function joinYM(m: string, y: string): string {
  if (!m || !y) return "";
  return `${y}-${String(Number(m)).padStart(2, "0")}`;
}

export function DependentFormDialog({ initial, onSave, onClose }: {
  initial?: Dependent | null; onSave: (d: Dependent, addNew: boolean) => void; onClose: () => void;
}) {
  const [d, setD] = useState<Dependent>(() => ({ ...emptyDependent(), ...(initial ?? {}) }));
  const set = (patch: Partial<Dependent>) => setD((p) => ({ ...p, ...patch }));
  // Tháng/năm giảm trừ giữ RIÊNG (tránh joinYM wipe khi chỉ mới chọn 1 vế); ghép khi lưu.
  const [fromM, setFromM] = useState(() => splitYM(initial?.deduction_from ?? "").m);
  const [fromY, setFromY] = useState(() => splitYM(initial?.deduction_from ?? "").y);
  const [toM, setToM] = useState(() => splitYM(initial?.deduction_to ?? "").m);
  const [toY, setToY] = useState(() => splitYM(initial?.deduction_to ?? "").y);

  function save(addNew: boolean) {
    if (!d.relationship) return toast.error("Chưa chọn quan hệ.");
    if (!d.full_name.trim()) return toast.error("Chưa nhập họ và tên.");
    if (!fromM || !fromY) return toast.error("Chưa chọn tháng/năm bắt đầu giảm trừ.");
    onSave({ ...d, full_name: d.full_name.trim(), deduction_from: joinYM(fromM, fromY), deduction_to: joinYM(toM, toY) }, addNew);
    if (addNew) { setD(emptyDependent()); setFromM(""); setFromY(""); setToM(""); setToY(""); }
  }

  const ymRow = (label: string, m: string, y: string, onM: (m: string) => void, onY: (y: string) => void, required?: boolean) => (
    <div>
      <label style={lb}>{label}{required && <span style={req}> *</span>}</label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 90px", gap: 8 }}>
        <select value={m} onChange={(e) => onM(e.target.value)} style={fi}>
          <option value="">Tháng</option>
          {MONTHS.map((mm) => <option key={mm} value={mm}>Tháng {mm}</option>)}
        </select>
        <input type="number" value={y} onChange={(e) => onY(e.target.value)} placeholder="Năm" style={{ ...fi, textAlign: "right", fontVariantNumeric: "tabular-nums" }} />
      </div>
    </div>
  );

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.5)", display: "grid", placeItems: "center", zIndex: 220 }} onClick={onClose}>
      <div style={{ width: "min(900px, 96vw)", maxHeight: "92vh", display: "flex", flexDirection: "column", background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", overflow: "hidden", color: "var(--tk-text)" }} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", padding: "16px 20px", borderBottom: "1px solid var(--tk-border)" }}>
          <div style={{ fontSize: 17, fontWeight: 700 }}>{initial ? "Sửa thông tin người phụ thuộc" : "Thêm thông tin người phụ thuộc"}</div>
          <div style={{ flex: 1 }} />
          <button onClick={onClose} style={{ width: 30, height: 30, border: "none", borderRadius: 7, background: "transparent", color: "var(--tk-muted)", cursor: "pointer", fontSize: 18 }}>×</button>
        </div>

        <div style={{ flex: 1, overflow: "auto", padding: 20, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
          {/* Cột trái: Thông tin người phụ thuộc */}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--tk-muted)" }}>Thông tin người phụ thuộc</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <label style={lb}>Quan hệ<span style={req}> *</span></label>
                <select value={d.relationship} onChange={(e) => set({ relationship: e.target.value })} style={fi}>
                  <option value="">— Chọn —</option>
                  {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div><label style={lb}>Họ và tên<span style={req}> *</span></label><input value={d.full_name} onChange={(e) => set({ full_name: e.target.value })} style={fi} /></div>
            </div>
            {ymRow("Tính giảm trừ từ tháng", fromM, fromY, setFromM, setFromY, true)}
            {ymRow("Tính giảm trừ đến tháng", toM, toY, setToM, setToY)}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><label style={lb}>Ngày sinh</label><input type="date" value={d.birth_date} onChange={(e) => set({ birth_date: e.target.value })} style={fi} /></div>
              <div><label style={lb}>Mã số thuế</label><input value={d.tax_code} onChange={(e) => set({ tax_code: e.target.value })} style={{ ...fi, fontVariantNumeric: "tabular-nums" }} /></div>
            </div>
            <div><label style={lb}>Quốc tịch</label><input value={d.nationality} onChange={(e) => set({ nationality: e.target.value })} style={fi} /></div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <label style={lb}>Loại giấy tờ</label>
                <select value={d.document_type} onChange={(e) => set({ document_type: e.target.value })} style={fi}>
                  <option value="">— Chọn —</option>
                  {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
              <div><label style={lb}>Số giấy tờ</label><input value={d.document_number} onChange={(e) => set({ document_number: e.target.value })} style={{ ...fi, fontVariantNumeric: "tabular-nums" }} /></div>
            </div>
          </div>

          {/* Cột phải: Thông tin khai sinh */}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--tk-muted)" }}>Thông tin khai sinh</div>
            <div><label style={lb}>Quyển số</label><input value={d.birth_book_no} onChange={(e) => set({ birth_book_no: e.target.value })} style={fi} /></div>
            <div><label style={lb}>Quốc gia</label><input value={d.birth_country} onChange={(e) => set({ birth_country: e.target.value })} style={fi} /></div>
            <div><label style={lb}>Tỉnh/Thành phố</label><input value={d.birth_province} onChange={(e) => set({ birth_province: e.target.value })} style={fi} /></div>
            <div><label style={lb}>Quận/huyện</label><input value={d.birth_district} onChange={(e) => set({ birth_district: e.target.value })} style={fi} /></div>
            <div><label style={lb}>Xã/Phường</label><input value={d.birth_ward} onChange={(e) => set({ birth_ward: e.target.value })} style={fi} /></div>
          </div>
        </div>

        {/* Footer */}
        <div style={{ display: "flex", gap: 8, padding: "14px 20px", borderTop: "1px solid var(--tk-border)" }}>
          <button onClick={onClose} style={{ height: 36, padding: "0 16px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Hủy</button>
          <div style={{ flex: 1 }} />
          <button onClick={() => save(false)} style={{ height: 36, padding: "0 18px", border: "1px solid var(--tk-primary)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-primary)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Cất</button>
          {!initial && <button onClick={() => save(true)} style={{ height: 36, padding: "0 18px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Cất và Thêm</button>}
        </div>
      </div>
    </div>
  );
}
