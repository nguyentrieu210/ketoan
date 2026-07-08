import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Check, Loader2, Upload, Download, FileSpreadsheet, AlertTriangle, CheckCircle2, BookCheck,
} from "lucide-react";
import { api, ApiError } from "@/lib/apiClient";
import { formatMoney, parseMoney, todayIso, deburr, voucherErrorMessage } from "@/shared/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from "@/components/ui/table";

/* ===========================================================================
 * CSV parser tối giản (không dùng thư viện ngoài) — hỗ trợ ô có dấu ngoặc kép,
 * dấu phân cách , / ; / TAB, xuống dòng trong ô. Trả mảng dòng × mảng ô.
 * ========================================================================= */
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
  // Bỏ dòng trống hoàn toàn.
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/* ===========================================================================
 * Cấu hình bước + trường đích cần ghép cột.
 * ========================================================================= */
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

const NONE = "__none__";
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

/**
 * Modal Excel — wizard 4 bước (Tệp → Ghép cột → Kiểm tra → Ghi sổ) (doc 44 §H.1).
 * Bước 3 validate qua POST /opening/import post:false (nhận lỗi 422 details.errors);
 * bước 4 ghi sổ qua POST /opening/import post:true. Không dùng thư viện CSV ngoài.
 */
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
      // Tiêu đề rỗng → đặt tên tạm "Cột N" (tránh SelectItem value="" mà Radix cấm).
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
    setMapping((m) => ({ ...m, [field]: value === NONE ? "" : value }));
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

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="max-h-[92vh] max-w-[860px] gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nhập số dư đầu kỳ từ Excel/CSV</DialogTitle>
          <DialogDescription>Ghép cột tệp của bạn với các trường số dư đầu kỳ rồi kiểm tra trước khi ghi sổ.</DialogDescription>
        </DialogHeader>

        {/* Stepper */}
        <ol className="flex flex-wrap items-center gap-y-2 text-xs">
          {STEPS.map((s, i) => (
            <li key={s.n} className="flex items-center">
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-full border text-[11px] font-semibold",
                  step > s.n ? "border-success bg-success text-white"
                    : step === s.n ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-muted-foreground",
                )}
              >
                {step > s.n ? <Check className="size-3.5" /> : s.n}
              </span>
              <span className={cn("ml-2", step === s.n ? "font-medium text-foreground" : "text-muted-foreground")}>{s.label}</span>
              {i < STEPS.length - 1 && <span className="mx-3 h-px w-6 bg-border sm:w-10" />}
            </li>
          ))}
        </ol>

        {/* ------------------------------------------------------------- Bước 1 */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[200px_1fr]">
              <div className="space-y-1.5">
                <Label htmlFor="ob-xls-date">Ngày mở sổ</Label>
                <Input id="ob-xls-date" type="date" value={obDate} onChange={(e) => setObDate(e.target.value)} />
              </div>
            </div>

            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border bg-muted/30 px-6 py-8 text-center">
              <FileSpreadsheet className="size-8 text-muted-foreground" />
              <div className="text-sm text-muted-foreground">
                Chọn tệp CSV có tiêu đề cột. Cần các cột: <b>số hiệu TK</b>, <b>dư Nợ</b>, <b>dư Có</b> (mã đối tượng tùy chọn).
              </div>
              <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void onPickFile(e)} />
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="outline" onClick={() => fileRef.current?.click()}>
                  <Upload className="size-4" /> Chọn tệp CSV
                </Button>
                <Button variant="ghost" onClick={downloadSample}>
                  <Download className="size-4" /> Tải file mẫu
                </Button>
              </div>
              {fileName && (
                <p className="text-sm">
                  Đã đọc <b>{fileName}</b> — {rows.length} dòng, {headers.length} cột.
                </p>
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------- Bước 2 */}
        {step === 2 && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Ghép mỗi trường bên dưới với cột tương ứng trong tệp ({headers.length} cột được phát hiện).
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {TARGET_FIELDS.map((f) => (
                <div key={f.key} className="space-y-1.5">
                  <Label>
                    {f.label} {f.required && <span className="text-danger">*</span>}
                  </Label>
                  <Select
                    value={mapping[f.key] || (f.required ? "" : NONE)}
                    onValueChange={(v) => setMap(f.key, v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="— Chọn cột —" />
                    </SelectTrigger>
                    <SelectContent>
                      {!f.required && <SelectItem value={NONE}>— Không dùng —</SelectItem>}
                      {headers.map((h, i) => (
                        <SelectItem key={`${h}_${i}`} value={h}>{h}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
            {!mappedOk && (
              <p className="text-xs text-danger">Cần ghép đủ 3 trường bắt buộc: số hiệu TK, dư Nợ, dư Có.</p>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------- Bước 3 */}
        {step === 3 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                Xem trước {Math.min(importRows.length, 8)}/{importRows.length} dòng. Nhấn <b>Kiểm tra</b> để backend soát TK &amp; đối tượng.
              </p>
              {/* Đã kiểm tra rồi thì khóa nút (đổi ghép cột/tệp sẽ reset validation → mở lại). */}
              <Button variant="outline" size="sm" disabled={validating || !!validation?.checked} onClick={() => void runCheck()}>
                {validating ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Kiểm tra
              </Button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border">
              <Table className="min-w-[520px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">#</TableHead>
                    <TableHead>Số hiệu TK</TableHead>
                    <TableHead className="text-right">Dư Nợ</TableHead>
                    <TableHead className="text-right">Dư Có</TableHead>
                    <TableHead>Đối tượng</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {importRows.slice(0, 8).map((r, i) => (
                    <TableRow key={i}>
                      <TableCell className="text-muted-foreground tabular-nums">{i + 1}</TableCell>
                      <TableCell className="font-medium tabular-nums">{r.account_number || "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(r.debit)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(r.credit)}</TableCell>
                      <TableCell className="text-muted-foreground">{r.party_code ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {validation?.checked && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                  <span className="text-muted-foreground">Tổng Nợ: <b className="tabular-nums text-foreground">{formatMoney(validation.totalDebit)}</b></span>
                  <span className="text-muted-foreground">Tổng Có: <b className="tabular-nums text-foreground">{formatMoney(validation.totalCredit)}</b></span>
                  <Badge className={cn("gap-1 border-transparent", validation.balanced ? "bg-success/12 text-success" : "bg-danger/12 text-danger")}>
                    {validation.balanced ? <CheckCircle2 className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
                    {validation.balanced ? "Cân Nợ = Có" : "Chưa cân"}
                  </Badge>
                </div>

                {validation.errors.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-lg border border-success/40 bg-success/5 px-3 py-2 text-sm text-success">
                    <CheckCircle2 className="size-4" /> Không có lỗi — {validation.rowCount} dòng hợp lệ.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-danger/40">
                    <Table className="min-w-[420px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-16">Dòng</TableHead>
                          <TableHead>Mã lỗi</TableHead>
                          <TableHead>Mô tả</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {validation.errors.map((er, i) => (
                          <TableRow key={i}>
                            <TableCell className="tabular-nums text-danger">{er.row}</TableCell>
                            <TableCell className="font-mono text-xs">{er.code}</TableCell>
                            <TableCell className="text-sm">{er.message}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------- Bước 4 */}
        {step === 4 && (
          <div className="space-y-4">
            {!imported ? (
              <>
                <div className="rounded-lg border border-border bg-muted/30 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    <span className="text-muted-foreground">Số dòng: <b className="tabular-nums text-foreground">{validation?.rowCount ?? importRows.length}</b></span>
                    <span className="text-muted-foreground">Tổng Nợ: <b className="tabular-nums text-foreground">{formatMoney(validation?.totalDebit ?? 0)}</b></span>
                    <span className="text-muted-foreground">Tổng Có: <b className="tabular-nums text-foreground">{formatMoney(validation?.totalCredit ?? 0)}</b></span>
                    <Badge className={cn("gap-1 border-transparent", validation?.balanced ? "bg-success/12 text-success" : "bg-danger/12 text-danger")}>
                      {validation?.balanced ? "Cân Nợ = Có" : "Chưa cân"}
                    </Badge>
                  </div>
                </div>
                {!validation?.balanced && (
                  <p className="flex items-center gap-2 text-sm text-danger">
                    <AlertTriangle className="size-4" /> Tổng Nợ chưa bằng tổng Có — không thể ghi sổ. Quay lại chỉnh tệp.
                  </p>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <div className="grid size-14 place-items-center rounded-2xl bg-success/12 text-success [&_svg]:size-7">
                  <CheckCircle2 />
                </div>
                <p className="text-base font-semibold">
                  {imported.posted ? "Đã ghi sổ số dư đầu kỳ" : "Đã nhập số dư đầu kỳ (nháp)"}
                </p>
                <p className="text-sm text-muted-foreground">
                  {imported.count} dòng · {imported.posted ? "đã ghi sổ" : "chưa ghi sổ (chưa cân)"}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Footer điều hướng */}
        <DialogFooter className="gap-2 sm:gap-2">
          {step > 1 && !imported && (
            <Button variant="outline" disabled={busy} onClick={() => setStep((s) => (s - 1) as Step)}>
              Quay lại
            </Button>
          )}
          {step < 3 && (
            <Button disabled={!canNext} onClick={() => setStep((s) => (s + 1) as Step)}>
              Tiếp tục
            </Button>
          )}
          {step === 3 && (
            <Button disabled={!canNext} onClick={() => setStep(4)}>
              Tiếp tục
            </Button>
          )}
          {step === 4 && !imported && (
            <Button disabled={posting || !validation?.balanced} onClick={() => void runImport()}>
              {posting ? <Loader2 className="size-4 animate-spin" /> : <BookCheck className="size-4" />} Ghi sổ
            </Button>
          )}
          {step === 4 && imported && (
            <Button onClick={() => onOpenChange(false)}>Xong</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
