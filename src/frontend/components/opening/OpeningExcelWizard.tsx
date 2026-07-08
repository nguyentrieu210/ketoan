import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/apiClient";
import { formatMoney, parseMoney, todayIso, deburr, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * OpeningExcelWizard — RESTYLE 1:1 từ opening/OpeningExcelModal.vue (design Toka,
 * inline-style + biến --tk-*, base 13.5px). Wizard 4 bước: Tệp → Ghép cột →
 * Kiểm tra → Ghi sổ. GIỮ NGUYÊN logic KeToan: parse CSV client, đoán ghép cột,
 * bước Kiểm tra qua POST /opening/import post:false (dry-run, nhận 422
 * IMPORT_VALIDATION_FAILED details.errors), bước Ghi sổ post:true.
 * ========================================================================== */

/* --- CSV parser tối giản (không thư viện ngoài): ô có ", phân cách , / ; / TAB. --- */
function detectDelimiter(firstLine: string): string {
  const counts: Record<string, number> = {
    ",": (firstLine.match(/,/g) ?? []).length,
    ";": (firstLine.match(/;/g) ?? []).length,
    "\t": (firstLine.match(/\t/g) ?? []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function parseCsv(text: string, delimiter: string): string[][] {
  const s = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field); field = "";
    } else if (ch === "\n") {
      row.push(field); rows.push(row); row = []; field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

type Step = 1 | 2 | 3 | 4;
type TargetField = "account_number" | "debit" | "credit" | "party_code";

const STEPS: Array<{ n: Step; label: string }> = [
  { n: 1, label: "Tệp" },
  { n: 2, label: "Ghép cột" },
  { n: 3, label: "Kiểm tra" },
  { n: 4, label: "Ghi sổ" },
];

const TARGET_FIELDS: Array<{ key: TargetField; label: string; required: boolean }> = [
  { key: "account_number", label: "Số hiệu TK", required: true },
  { key: "debit", label: "Dư Nợ", required: true },
  { key: "credit", label: "Dư Có", required: true },
  { key: "party_code", label: "Mã đối tượng (131/331)", required: false },
];

const SAMPLE_CSV =
  "account_number,debit,credit,party_code\n" +
  "1111,50000000,0,\n" +
  "1121,300000000,0,\n" +
  "131,120000000,0,KH001\n" +
  "331,0,80000000,NCC001\n" +
  "411,0,390000000,\n";

/** Đoán ghép cột từ tên tiêu đề (bỏ dấu, so khớp gần đúng). */
function guessMapping(headers: string[]): Record<TargetField, string> {
  const norm = (s: string) => deburr(s).toLowerCase().replace(/[^a-z0-9]/g, "");
  const find = (keys: string[]) => headers.find((h) => { const n = norm(h); return keys.some((k) => n.includes(k)); }) ?? "";
  return {
    account_number: find(["accountnumber", "sohieu", "taikhoan", "matk", "account"]),
    debit: find(["debit", "duno", "psno", "soduno"]),
    credit: find(["credit", "duco", "psco", "soduco"]),
    party_code: find(["partycode", "madoituong", "makh", "mancc", "doituong"]),
  };
}

type RowError = { row: number; code: string; message: string };
type Validation = {
  checked: boolean;
  errors: RowError[];
  balanced: boolean;
  totalDebit: number;
  totalCredit: number;
  rowCount: number;
};
type ImportSuccess = { imported: number; errors: RowError[]; balanced: boolean; voucher_id: string; posted: boolean };

export type OpeningExcelWizardProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gọi sau khi ghi sổ import thành công → nơi gọi invalidate ["opening-status"]. */
  onImported: () => void;
};

/* --- Style helpers (inline --tk-*) --- */
const th: React.CSSProperties = { textAlign: "left", padding: "6px 8px", fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", borderBottom: "1px solid var(--tk-border)", whiteSpace: "nowrap" };
const thR: React.CSSProperties = { ...th, textAlign: "right" };
const td: React.CSSProperties = { padding: "5px 8px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
const tdR: React.CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
const selectStyle: React.CSSProperties = { width: "100%", height: 30, padding: "0 6px", border: "1px solid var(--tk-border)", borderRadius: 6, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: 12, fontFamily: "inherit", outline: "none" };
const dateInput: React.CSSProperties = { height: 32, padding: "0 8px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", outline: "none" };
const fieldLabel: React.CSSProperties = { fontSize: "11.5px", color: "var(--tk-muted)", display: "block", marginBottom: 4 };
const statBox: React.CSSProperties = { minWidth: 108, padding: "8px 12px", border: "1px solid var(--tk-border)", borderRadius: 9, background: "var(--tk-surface2)" };

function primBtn(disabled?: boolean): React.CSSProperties {
  return { height: 34, padding: "0 16px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.55 : 1, fontFamily: "inherit" };
}
function bdBtn(disabled?: boolean): React.CSSProperties {
  return { height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.55 : 1, fontFamily: "inherit" };
}

export function OpeningExcelWizard({ open, onOpenChange, onImported }: OpeningExcelWizardProps) {
  const [step, setStep] = useState<Step>(1);
  const [obDate, setObDate] = useState<string>(todayIso());
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<TargetField, string>>({
    account_number: "", debit: "", credit: "", party_code: "",
  });
  const [validation, setValidation] = useState<Validation | null>(null);
  const [validating, setValidating] = useState(false);
  const [posting, setPosting] = useState(false);
  const [imported, setImported] = useState<{ count: number; posted: boolean; balanced: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const busy = validating || posting;

  // Mở lại wizard → làm mới toàn bộ trạng thái.
  useEffect(() => {
    if (open) {
      setStep(1);
      setObDate(todayIso());
      setFileName("");
      setHeaders([]);
      setRows([]);
      setMapping({ account_number: "", debit: "", credit: "", party_code: "" });
      setValidation(null);
      setImported(null);
    }
  }, [open]);

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const firstLine = text.replace(/\r\n/g, "\n").split("\n")[0] ?? "";
      const grid = parseCsv(text, detectDelimiter(firstLine));
      if (grid.length < 2) {
        toast.error("Tệp không có dòng dữ liệu (cần dòng tiêu đề + ít nhất 1 dòng).");
        return;
      }
      const hdr = grid[0].map((h, i) => h.trim() || `Cột ${i + 1}`);
      setHeaders(hdr);
      setRows(grid.slice(1));
      setMapping(guessMapping(hdr));
      setFileName(file.name);
      setValidation(null);
    } catch {
      toast.error("Không đọc được tệp. Hãy chọn tệp CSV hợp lệ.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function downloadSample() {
    const blob = new Blob(["﻿" + SAMPLE_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mau_so_du_dau_ky.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function setMap(field: TargetField, value: string) {
    setMapping((m) => ({ ...m, [field]: value }));
    setValidation(null); // đổi ghép cột → phải kiểm tra lại.
  }

  // Dòng import đã map (bỏ dòng trống hoàn toàn).
  const importRows = useMemo(() => {
    const idx = {
      account_number: headers.indexOf(mapping.account_number),
      debit: headers.indexOf(mapping.debit),
      credit: headers.indexOf(mapping.credit),
      party_code: mapping.party_code ? headers.indexOf(mapping.party_code) : -1,
    };
    const out: Array<{ account_number: string; debit: number; credit: number; party_code?: string }> = [];
    for (const r of rows) {
      const account_number = (idx.account_number >= 0 ? r[idx.account_number] ?? "" : "").trim();
      const debit = idx.debit >= 0 ? parseMoney(r[idx.debit] ?? "") : 0;
      const credit = idx.credit >= 0 ? parseMoney(r[idx.credit] ?? "") : 0;
      const party = idx.party_code >= 0 ? (r[idx.party_code] ?? "").trim() : "";
      if (!account_number && debit === 0 && credit === 0) continue;
      out.push({ account_number, debit, credit, party_code: party || undefined });
    }
    return out;
  }, [rows, headers, mapping]);

  const mappedOk = !!mapping.account_number && !!mapping.debit && !!mapping.credit;

  async function runCheck() {
    if (importRows.length === 0) { toast.error("Không có dòng dữ liệu để kiểm tra."); return; }
    const totalDebit = importRows.reduce((s, r) => s + r.debit, 0);
    const totalCredit = importRows.reduce((s, r) => s + r.credit, 0);
    setValidating(true);
    try {
      const res = await api.post<ImportSuccess>("/opening/import", {
        opening_date: obDate, rows: importRows, post: false,
      });
      setValidation({ checked: true, errors: [], balanced: res.balanced, totalDebit, totalCredit, rowCount: importRows.length });
      toast.success(`Dữ liệu hợp lệ (${importRows.length} dòng).`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "IMPORT_VALIDATION_FAILED") {
        const d = (e.details ?? {}) as { errors?: RowError[]; balanced?: boolean };
        setValidation({
          checked: true, errors: d.errors ?? [], balanced: !!d.balanced,
          totalDebit, totalCredit, rowCount: importRows.length,
        });
        toast.error(`Có ${d.errors?.length ?? 0} dòng lỗi — xem chi tiết bên dưới.`);
      } else {
        toast.error(voucherErrorMessage(e, "Không kiểm tra được dữ liệu."));
      }
    } finally {
      setValidating(false);
    }
  }

  async function runImport() {
    setPosting(true);
    try {
      const res = await api.post<ImportSuccess>("/opening/import", {
        opening_date: obDate, rows: importRows, post: true,
      });
      setImported({ count: res.imported, posted: res.posted, balanced: res.balanced });
      toast.success(res.posted
        ? `Đã ghi sổ ${res.imported} dòng số dư đầu kỳ.`
        : `Đã nhập ${res.imported} dòng (chưa ghi sổ vì chưa cân).`);
      onImported();
    } catch (e) {
      if (e instanceof ApiError && e.code === "IMPORT_VALIDATION_FAILED") {
        const d = (e.details ?? {}) as { errors?: RowError[]; balanced?: boolean };
        setValidation((v) => ({
          checked: true, errors: d.errors ?? [], balanced: !!d.balanced,
          totalDebit: v?.totalDebit ?? 0, totalCredit: v?.totalCredit ?? 0, rowCount: importRows.length,
        }));
        setStep(3);
        toast.error("Dữ liệu có lỗi — vui lòng kiểm tra lại.");
      } else {
        toast.error(voucherErrorMessage(e, "Không ghi sổ được số dư đầu kỳ."));
      }
    } finally {
      setPosting(false);
    }
  }

  const canNext =
    step === 1 ? rows.length > 0 && !!obDate
      : step === 2 ? mappedOk
        : step === 3 ? !!validation?.checked && validation.errors.length === 0
          : false;

  function close() {
    if (!busy) onOpenChange(false);
  }

  if (!open) return null;

  const previewErrors = validation?.errors ?? [];

  return (
    <div onClick={close} style={{ position: "fixed", inset: 0, zIndex: 130, background: "rgba(16,24,40,.5)", display: "grid", placeItems: "center", padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 860, maxWidth: "calc(100vw - 40px)", maxHeight: "calc(100vh - 60px)", background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", display: "flex", flexDirection: "column" }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: "1px solid var(--tk-border)" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Nhập số dư đầu kỳ từ Excel/CSV</div>
            <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 1 }}>TK công nợ (131/331) khai theo TỪNG đối tượng · ghép cột tệp rồi kiểm tra trước khi ghi sổ (1 bút toán mở sổ).</div>
          </div>
          <button onClick={close} title="Đóng" style={{ width: 28, height: 28, border: "none", borderRadius: 7, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15, fontFamily: "inherit" }}>✕</button>
        </div>

        {/* Thanh bước */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "10px 18px", borderBottom: "1px solid var(--tk-border)" }}>
          {STEPS.map((s, i) => (
            <div key={s.n} style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 20, height: 20, borderRadius: 99, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 600, background: step >= s.n ? "var(--tk-primary)" : "var(--tk-surface2)", color: step >= s.n ? "#fff" : "var(--tk-muted)" }}>{s.n}</span>
              <span style={{ fontSize: 12, fontWeight: step === s.n ? 600 : 400, color: step === s.n ? "var(--tk-text)" : "var(--tk-faint)" }}>{s.label}</span>
              {i < STEPS.length - 1 && <span style={{ width: 18, height: 1, background: "var(--tk-border)", margin: "0 2px" }} />}
            </div>
          ))}
        </div>

        {/* Body */}
        <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "16px 18px", fontSize: "13.5px", color: "var(--tk-text)" }}>
          {/* Bước 1 — chọn tệp + tải mẫu */}
          {step === 1 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <label style={{ display: "block", maxWidth: 220 }}>
                <span style={fieldLabel}>Ngày mở sổ</span>
                <input type="date" value={obDate} onChange={(e) => setObDate(e.target.value)} style={{ ...dateInput, width: "100%" }} />
              </label>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, border: "1.5px dashed var(--tk-border2)", borderRadius: 12, padding: "30px 24px", textAlign: "center", background: "var(--tk-surface2)" }}>
                <svg viewBox="0 0 20 20" width={30} height={30} fill="none" stroke="var(--tk-faint)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"><path d="M5 2.5h7L16 6.5V17.5H5zM12 2.5V6.5h4M7.5 10.5h5M7.5 13.5h5" /></svg>
                <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", maxWidth: 460 }}>Chọn tệp CSV có tiêu đề cột. Cần các cột: <b>số hiệu TK</b>, <b>dư Nợ</b>, <b>dư Có</b> (mã đối tượng tùy chọn).</div>
                <input ref={fileRef} type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={(e) => void onPickFile(e)} />
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
                  <button onClick={() => fileRef.current?.click()} style={primBtn()}>Chọn tệp CSV</button>
                  <button onClick={downloadSample} style={bdBtn()}>⬇ Tải file mẫu</button>
                </div>
                {fileName && <div style={{ fontSize: "12.5px", color: "var(--tk-muted)" }}>Đã đọc <b>{fileName}</b> — {rows.length} dòng, {headers.length} cột.</div>}
              </div>
            </div>
          )}

          {/* Bước 2 — ghép cột */}
          {step === 2 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: "12.5px", color: "var(--tk-muted)" }}>Ghép mỗi trường bên dưới với cột tương ứng trong tệp ({headers.length} cột được phát hiện, đã gợi ý sẵn).</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 12 }}>
                {TARGET_FIELDS.map((f) => (
                  <label key={f.key} style={{ display: "block" }}>
                    <span style={fieldLabel}>{f.label} {f.required && <span style={{ color: "var(--tk-danger)" }}>*</span>}</span>
                    <select value={mapping[f.key]} onChange={(e) => setMap(f.key, e.target.value)} style={selectStyle}>
                      <option value="">{f.required ? "— Chọn cột —" : "— Không dùng —"}</option>
                      {headers.map((h, i) => <option key={`${h}_${i}`} value={h}>{h}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              {!mappedOk && <div style={{ fontSize: "11.5px", color: "var(--tk-danger)" }}>Cần ghép đủ 3 trường bắt buộc: số hiệu TK, dư Nợ, dư Có.</div>}
            </div>
          )}

          {/* Bước 3 — xem trước + kiểm tra */}
          {step === 3 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div style={{ fontSize: "12.5px", color: "var(--tk-muted)" }}>Xem trước {Math.min(importRows.length, 8)}/{importRows.length} dòng. Nhấn <b>Kiểm tra</b> để backend soát TK &amp; đối tượng.</div>
                <button disabled={validating || !!validation?.checked} onClick={() => void runCheck()} style={bdBtn(validating || !!validation?.checked)}>{validating ? "Đang kiểm tra…" : "Kiểm tra dữ liệu"}</button>
              </div>

              <div style={{ overflowX: "auto", border: "1px solid var(--tk-border)", borderRadius: 10 }}>
                <table style={{ width: "100%", minWidth: 520, borderCollapse: "separate", borderSpacing: 0 }}>
                  <thead><tr>
                    <th style={{ ...th, width: 44 }}>#</th>
                    <th style={th}>Số hiệu TK</th>
                    <th style={thR}>Dư Nợ</th>
                    <th style={thR}>Dư Có</th>
                    <th style={th}>Đối tượng</th>
                  </tr></thead>
                  <tbody>
                    {importRows.slice(0, 8).map((r, i) => (
                      <tr key={i}>
                        <td style={{ ...td, color: "var(--tk-faint)", fontVariantNumeric: "tabular-nums" }}>{i + 1}</td>
                        <td style={{ ...td, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{r.account_number || "—"}</td>
                        <td style={tdR}>{formatMoney(r.debit)}</td>
                        <td style={tdR}>{formatMoney(r.credit)}</td>
                        <td style={{ ...td, color: "var(--tk-muted)" }}>{r.party_code ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {validation?.checked && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                    <div style={statBox}><div style={{ fontSize: 11, color: "var(--tk-faint)" }}>Tổng dòng</div><div style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{validation.rowCount}</div></div>
                    <div style={statBox}><div style={{ fontSize: 11, color: "var(--tk-faint)" }}>Lỗi</div><div style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: validation.errors.length ? "var(--tk-danger)" : "var(--tk-muted)" }}>{validation.errors.length}</div></div>
                    <div style={statBox}><div style={{ fontSize: 11, color: "var(--tk-faint)" }}>Tổng Nợ</div><div style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{formatMoney(validation.totalDebit)}</div></div>
                    <div style={statBox}><div style={{ fontSize: 11, color: "var(--tk-faint)" }}>Tổng Có</div><div style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{formatMoney(validation.totalCredit)}</div></div>
                    <div style={{ ...statBox, display: "flex", alignItems: "center" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 22, padding: "0 9px", borderRadius: 99, background: validation.balanced ? "var(--tk-success-soft)" : "var(--tk-danger-soft)", color: validation.balanced ? "var(--tk-success)" : "var(--tk-danger)", fontSize: "11.5px", fontWeight: 600 }}>
                        <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{validation.balanced ? "Cân Nợ = Có" : "Chưa cân"}
                      </span>
                    </div>
                  </div>

                  {previewErrors.length === 0 ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--tk-success-soft)", background: "var(--tk-success-soft)", color: "var(--tk-success)", borderRadius: 8, padding: "9px 12px", fontSize: "12.5px" }}>
                      Không có lỗi — {validation.rowCount} dòng hợp lệ. Chọn ngày mở sổ rồi sang bước Ghi sổ.
                    </div>
                  ) : (
                    <div style={{ overflowX: "auto", border: "1px solid var(--tk-danger-soft)", borderRadius: 10 }}>
                      <table style={{ width: "100%", minWidth: 420, borderCollapse: "separate", borderSpacing: 0 }}>
                        <thead><tr>
                          <th style={{ ...th, width: 64 }}>Dòng</th>
                          <th style={{ ...th, width: 150 }}>Mã lỗi</th>
                          <th style={th}>Mô tả</th>
                        </tr></thead>
                        <tbody>
                          {previewErrors.map((er, i) => (
                            <tr key={i}>
                              <td style={{ ...td, color: "var(--tk-danger)", fontVariantNumeric: "tabular-nums" }}>{er.row}</td>
                              <td style={{ ...td, fontFamily: "ui-monospace, monospace", fontSize: 11.5 }}>{er.code}</td>
                              <td style={{ ...td, color: "var(--tk-danger)" }}>{er.message}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Bước 4 — ghi sổ + kết quả */}
          {step === 4 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {!imported ? (
                <>
                  <div style={{ border: "1px solid var(--tk-border)", background: "var(--tk-surface2)", borderRadius: 10, padding: 14 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 20, fontSize: "12.5px", fontVariantNumeric: "tabular-nums" }}>
                      <span style={{ color: "var(--tk-muted)" }}>Số dòng: <b style={{ color: "var(--tk-text)" }}>{validation?.rowCount ?? importRows.length}</b></span>
                      <span style={{ color: "var(--tk-muted)" }}>Tổng Nợ: <b style={{ color: "var(--tk-text)" }}>{formatMoney(validation?.totalDebit ?? 0)}</b></span>
                      <span style={{ color: "var(--tk-muted)" }}>Tổng Có: <b style={{ color: "var(--tk-text)" }}>{formatMoney(validation?.totalCredit ?? 0)}</b></span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: validation?.balanced ? "var(--tk-success)" : "var(--tk-danger)", fontWeight: 600 }}>
                        <span style={{ width: 6, height: 6, borderRadius: 99, background: "currentColor" }} />{validation?.balanced ? "Cân Nợ = Có" : "Chưa cân"}
                      </span>
                    </div>
                  </div>
                  {!validation?.balanced && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--tk-danger)", fontSize: "12.5px" }}>
                      Tổng Nợ chưa bằng tổng Có — không thể ghi sổ. Quay lại chỉnh tệp.
                    </div>
                  )}
                </>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "22px 10px", textAlign: "center" }}>
                  <div style={{ width: 52, height: 52, borderRadius: 14, background: "var(--tk-success-soft)", color: "var(--tk-success)", display: "grid", placeItems: "center" }}>
                    <svg viewBox="0 0 20 20" width={26} height={26} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M10 2.5a7.5 7.5 0 100 15 7.5 7.5 0 000-15zM6.5 10.2l2.3 2.3 4.7-5" /></svg>
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 600 }}>{imported.posted ? "Đã ghi sổ số dư đầu kỳ" : "Đã nhập số dư đầu kỳ (nháp)"}</div>
                  <div style={{ fontSize: "12.5px", color: "var(--tk-muted)" }}>{imported.count} dòng · {imported.posted ? "đã ghi sổ" : "chưa ghi sổ (chưa cân)"}</div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer điều hướng */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 18px", borderTop: "1px solid var(--tk-border)", justifyContent: "flex-end" }}>
          {step > 1 && !imported && (
            <button disabled={busy} onClick={() => setStep((s) => (s - 1) as Step)} style={bdBtn(busy)}>← Quay lại</button>
          )}
          <button disabled={busy} onClick={close} style={bdBtn(busy)}>Đóng</button>
          {step < 4 && (
            <button disabled={!canNext} onClick={() => setStep((s) => (s + 1) as Step)} style={primBtn(!canNext)}>Tiếp tục →</button>
          )}
          {step === 4 && !imported && (
            <button disabled={posting || !validation?.balanced} onClick={() => void runImport()} style={primBtn(posting || !validation?.balanced)}>{posting ? "Đang ghi sổ…" : "Ghi sổ"}</button>
          )}
          {step === 4 && imported && (
            <button onClick={() => onOpenChange(false)} style={primBtn()}>Xong</button>
          )}
        </div>
      </div>
    </div>
  );
}
