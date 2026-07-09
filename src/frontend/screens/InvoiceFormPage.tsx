import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { todayIso, voucherErrorMessage } from "@/shared/format";

/* ============================================================================
 * Form hóa đơn bán/mua — tạo/sửa nháp + ghi sổ + hủy. Design Toka (inline + --tk-*).
 *   POST /invoices · PATCH /invoices/:id · POST /:id/post · /:id/cancel
 * ========================================================================== */

type Party = { id: string; name: string; tax_code: string | null };
type Account = { id: string; account_number: string | null; account_name: string; is_group: number; status: string; deleted_at: string | null };
type LineState = { description: string; account_id: string; quantity: string; unit_price: string; amount: string; tax_rate: string; item_id: string };
type InvItem = { id: string; code: string | null; name: string; sale_price?: number | null; revenue_account_id?: string | null; inventory_account_id?: string | null; last_purchase_price?: number | null; vat_rate?: string | null; track_inventory?: number | null };
type InvoiceDetail = {
  item: {
    id: string; direction: string; invoice_no: string | null; posting_date: string; status: string;
    party_id: string; invoice_symbol: string | null; invoice_number: string | null; invoice_date: string | null; description: string | null;
    net_amount: number; tax_amount: number; total_amount: number; voucher_id: string | null;
  };
  lines: Array<{ description: string | null; account_id: string; quantity: number | null; unit_price: number | null; amount: number; tax_rate: number | null; item_id?: string | null; warehouse_id?: string | null }>;
  voucher: { voucher_no: string; status: string } | null;
};

const RATE_OPTS = [
  { v: "10", l: "10%" }, { v: "8", l: "8%" }, { v: "5", l: "5%" }, { v: "0", l: "0%" }, { v: "kct", l: "KCT" },
];
const toInt = (s: string): number => { const n = Math.round(Number(String(s).replace(/[^\d.-]/g, "")) || 0); return Number.isFinite(n) ? n : 0; };
const fmt = (n: number): string => Math.round(Number(n) || 0).toLocaleString("vi-VN");
const rateNum = (s: string): number | null => (s === "kct" ? null : Number(s));
const lineTax = (amount: number, rate: number | null): number => (rate === null || rate === 0 ? 0 : Math.round((amount * rate) / 100));
const emptyLine = (): LineState => ({ description: "", account_id: "", quantity: "", unit_price: "", amount: "", tax_rate: "10", item_id: "" });

export default function InvoiceFormPage() {
  const nav = useNavigate();
  const { id } = useParams();
  const [sp] = useSearchParams();
  const currentId = useCompanyStore((s) => s.currentId);
  const isNew = !id;

  const detailQuery = useQuery({
    queryKey: ["invoice", id, currentId], enabled: !!id && !!currentId, retry: false,
    queryFn: () => api.get<InvoiceDetail>(`/invoices/${id}`),
  });

  const [direction, setDirection] = useState<"sales" | "purchase">((sp.get("direction") as "sales" | "purchase") || "sales");
  const [postingDate, setPostingDate] = useState(todayIso());
  const [partyId, setPartyId] = useState("");
  const [invoiceSymbol, setInvoiceSymbol] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("");
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<LineState[]>([emptyLine()]);
  const [busy, setBusy] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [showCancel, setShowCancel] = useState(false);

  const isSales = direction === "sales";
  const loaded = detailQuery.data?.item;
  const readonly = !!loaded && loaded.status !== "draft";

  // Nạp dữ liệu khi mở hóa đơn có sẵn.
  useEffect(() => {
    const d = detailQuery.data;
    if (!d) return;
    setDirection(d.item.direction as "sales" | "purchase");
    setPostingDate(d.item.posting_date);
    setPartyId(d.item.party_id);
    setInvoiceSymbol(d.item.invoice_symbol ?? "");
    setInvoiceNumber(d.item.invoice_number ?? "");
    setInvoiceDate(d.item.invoice_date ?? "");
    setDescription(d.item.description ?? "");
    setLines(d.lines.length ? d.lines.map((l) => ({
      description: l.description ?? "", account_id: l.account_id,
      quantity: l.quantity != null ? String(l.quantity) : "", unit_price: l.unit_price != null ? String(l.unit_price) : "",
      amount: String(l.amount), tax_rate: l.tax_rate == null ? "kct" : String(l.tax_rate), item_id: l.item_id ?? "",
    })) : [emptyLine()]);
  }, [detailQuery.data]);

  const partiesQuery = useQuery({
    queryKey: ["parties", direction, currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Party[] }>("/parties", { party_type: isSales ? "customer" : "supplier", status: "active", limit: 500 }),
  });
  // Hàng hóa để gắn vào dòng → tự động kho khi ghi sổ (bán = giá vốn doc 50, mua = nhập kho doc 51).
  const itemsQuery = useQuery({
    queryKey: ["inv-items-all", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: InvItem[] }>("/inventory/items", { limit: 1000 }),
  });
  const invItems = itemsQuery.data?.items ?? [];
  const accountsQuery = useQuery({
    queryKey: ["accounts-flat", currentId], enabled: !!currentId, retry: false,
    queryFn: () => api.get<{ items: Account[] }>("/accounts", { limit: 1000 }),
  });
  const accounts = useMemo(
    () => (accountsQuery.data?.items ?? []).filter((a) => a.is_group === 0 && a.status === "active" && !a.deleted_at),
    [accountsQuery.data],
  );

  const computed = useMemo(() => {
    let net = 0, tax = 0;
    const rows = lines.map((l) => {
      const amount = toInt(l.amount);
      const t = lineTax(amount, rateNum(l.tax_rate));
      net += amount; tax += t;
      return { amount, tax: t };
    });
    return { rows, net, tax, total: net + tax };
  }, [lines]);

  function setLine(i: number, patch: Partial<LineState>) {
    setLines((ls) => ls.map((l, idx) => {
      if (idx !== i) return l;
      const next = { ...l, ...patch };
      // Auto tính tiền = SL × đơn giá khi sửa 1 trong 2 (không ghi đè nếu người dùng tự nhập tiền).
      if (("quantity" in patch || "unit_price" in patch) && next.quantity && next.unit_price) {
        next.amount = String(Math.round(toInt(next.quantity) * toInt(next.unit_price)));
      }
      return next;
    }));
  }
  const addLine = () => setLines((ls) => [...ls, emptyLine()]);
  const delLine = (i: number) => setLines((ls) => (ls.length > 1 ? ls.filter((_, idx) => idx !== i) : ls));
  // Chọn hàng hóa cho dòng → gán item_id + tự điền diễn giải/TK/đơn giá (bán: TK doanh thu
  // + giá bán; mua: TK kho + giá mua gần nhất).
  function pickItem(i: number, itemId: string) {
    const it = invItems.find((x) => x.id === itemId);
    setLines((ls) => ls.map((l, idx) => {
      if (idx !== i) return l;
      const next = { ...l, item_id: itemId };
      if (it) {
        if (!next.description) next.description = it.name;
        const acc = isSales ? it.revenue_account_id : it.inventory_account_id;
        if (acc) next.account_id = acc;
        const price = isSales ? it.sale_price : it.last_purchase_price;
        if (!next.unit_price && price) next.unit_price = String(price);
        if (it.vat_rate) next.tax_rate = it.vat_rate;
        if (next.quantity && next.unit_price) next.amount = String(Math.round(toInt(next.quantity) * toInt(next.unit_price)));
      }
      return next;
    }));
  }

  function buildBody() {
    const cleanLines = lines
      .filter((l) => l.account_id && toInt(l.amount) > 0)
      .map((l) => ({
        account_id: l.account_id, description: l.description || null,
        quantity: l.quantity ? Number(l.quantity) : null, unit_price: l.unit_price ? toInt(l.unit_price) : null,
        amount: toInt(l.amount), tax_rate: rateNum(l.tax_rate),
        item_id: l.item_id || null,
      }));
    return {
      direction, posting_date: postingDate, party_id: partyId,
      invoice_symbol: invoiceSymbol || null, invoice_number: invoiceNumber || null, invoice_date: invoiceDate || null,
      description: description || null, lines: cleanLines,
    };
  }
  function validate(): string | null {
    if (!partyId) return isSales ? "Chưa chọn khách hàng." : "Chưa chọn nhà cung cấp.";
    if (!postingDate) return "Chưa nhập ngày hạch toán.";
    if (!lines.some((l) => l.account_id && toInt(l.amount) > 0)) return "Cần ít nhất 1 dòng có tài khoản và tiền hàng > 0.";
    return null;
  }

  /** Lưu nháp; trả về id hóa đơn (mới hoặc hiện tại). */
  async function save(): Promise<string | null> {
    const err = validate();
    if (err) { toast.error(err); return null; }
    const body = buildBody();
    if (isNew) {
      const res = await api.post<{ item: { id: string } }>("/invoices", body);
      return res.item.id;
    }
    await api.patch(`/invoices/${id}`, body);
    return id!;
  }
  async function onSaveDraft() {
    setBusy(true);
    try {
      const savedId = await save();
      if (savedId) { toast.success("Đã lưu nháp."); nav(`/hoa-don/${savedId}`); }
    } catch (e) { toast.error(voucherErrorMessage(e, "Không lưu được.")); } finally { setBusy(false); }
  }
  async function onPost() {
    setBusy(true);
    try {
      const savedId = await save();
      if (!savedId) return;
      await api.post(`/invoices/${savedId}/post`, {});
      toast.success("Đã ghi sổ hóa đơn.");
      nav(`/hoa-don/${savedId}`);
    } catch (e) { toast.error(voucherErrorMessage(e, "Không ghi sổ được.")); } finally { setBusy(false); }
  }
  async function onCancel() {
    if (!id || !cancelReason.trim()) return;
    setBusy(true);
    try {
      await api.post(`/invoices/${id}/cancel`, { cancel_reason: cancelReason.trim() });
      toast.success("Đã hủy hóa đơn."); setShowCancel(false); void detailQuery.refetch();
    } catch (e) { toast.error(voucherErrorMessage(e, "Không hủy được.")); } finally { setBusy(false); }
  }

  const label: React.CSSProperties = { fontSize: "11.5px", fontWeight: 600, color: "var(--tk-muted)", marginBottom: 4, display: "block" };
  const input: React.CSSProperties = { height: 34, width: "100%", border: "1px solid var(--tk-border)", borderRadius: 7, padding: "0 10px", fontSize: "13px", fontFamily: "inherit", background: readonly ? "var(--tk-surface2)" : "var(--tk-surface)", color: "var(--tk-text)", outline: "none" };
  const cell: React.CSSProperties = { padding: "5px 7px", borderBottom: "1px solid var(--tk-border)", fontSize: "12.5px" };
  const cellInput: React.CSSProperties = { height: 30, width: "100%", border: "1px solid transparent", borderRadius: 6, padding: "0 7px", fontSize: "12.5px", fontFamily: "inherit", background: "transparent", color: "var(--tk-text)", outline: "none", textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const th: React.CSSProperties = { padding: "7px 8px", borderBottom: "1px solid var(--tk-border)", background: "var(--tk-surface2)", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "var(--tk-muted)", whiteSpace: "nowrap" };

  const title = loaded
    ? `${isSales ? "Hóa đơn bán" : "Hóa đơn mua"} ${loaded.invoice_no ?? "(nháp)"}`
    : isSales ? "Lập hóa đơn bán ra" : "Nhập hóa đơn mua vào";

  return (
    <div style={{ flex: 1, overflow: "auto" }}>
      <div style={{ padding: "18px 24px 100px", maxWidth: 1120, margin: "0 auto", fontSize: "13.5px", color: "var(--tk-text)" }}>
        {/* Breadcrumb + tiêu đề */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button onClick={() => nav(isSales ? "/ban-hang" : "/mua-hang")} style={{ height: 30, padding: "0 10px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-muted)", fontSize: "12.5px", cursor: "pointer", fontFamily: "inherit" }}>← Danh sách</button>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>{title}</h2>
          {readonly && <span style={{ height: 22, display: "inline-flex", alignItems: "center", padding: "0 9px", borderRadius: 99, background: loaded!.status === "cancelled" ? "var(--tk-danger-soft)" : "var(--tk-success-soft)", color: loaded!.status === "cancelled" ? "var(--tk-danger)" : "var(--tk-success)", fontSize: "11.5px", fontWeight: 600 }}>{loaded!.status === "cancelled" ? "Đã hủy" : "Đã ghi sổ"}</span>}
        </div>

        {/* Header */}
        <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, padding: 16, boxShadow: "var(--tk-shadow)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12 }}>
            <div style={{ gridColumn: "span 2" }}>
              <label style={label}>{isSales ? "Khách hàng" : "Nhà cung cấp"} *</label>
              <select value={partyId} disabled={readonly} onChange={(e) => setPartyId(e.target.value)} style={input}>
                <option value="">— Chọn {isSales ? "khách hàng" : "nhà cung cấp"} —</option>
                {(partiesQuery.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}{p.tax_code ? ` (${p.tax_code})` : ""}</option>)}
              </select>
            </div>
            <div><label style={label}>Ngày hạch toán *</label><input type="date" value={postingDate} disabled={readonly} onChange={(e) => setPostingDate(e.target.value)} style={input} /></div>
            <div><label style={label}>Ngày trên hóa đơn</label><input type="date" value={invoiceDate} disabled={readonly} onChange={(e) => setInvoiceDate(e.target.value)} style={input} /></div>
            <div><label style={label}>Ký hiệu hóa đơn</label><input value={invoiceSymbol} disabled={readonly} onChange={(e) => setInvoiceSymbol(e.target.value)} placeholder="1C26TAA" style={input} /></div>
            <div><label style={label}>Số hóa đơn</label><input value={invoiceNumber} disabled={readonly} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="0000123" style={input} /></div>
            <div style={{ gridColumn: "span 2" }}><label style={label}>Diễn giải</label><input value={description} disabled={readonly} onChange={(e) => setDescription(e.target.value)} placeholder="Nội dung hóa đơn" style={input} /></div>
          </div>
        </div>

        {/* Lưới dòng hàng */}
        <div style={{ marginTop: 14, background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", overflow: "hidden" }}>
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", minWidth: 920, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th style={{ ...th, width: 34 }}>#</th>
                <th style={th}>Diễn giải hàng hóa/dịch vụ</th>
                <th style={{ ...th, width: 210 }}>TK {isSales ? "doanh thu" : "chi phí/tài sản"}</th>
                <th style={{ ...th, width: 80, textAlign: "right" }}>SL</th>
                <th style={{ ...th, width: 120, textAlign: "right" }}>Đơn giá</th>
                <th style={{ ...th, width: 130, textAlign: "right" }}>Tiền hàng</th>
                <th style={{ ...th, width: 78 }}>Thuế</th>
                <th style={{ ...th, width: 120, textAlign: "right" }}>Tiền thuế</th>
                <th style={{ ...th, width: 34 }} />
              </tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td style={{ ...cell, textAlign: "center", color: "var(--tk-faint)" }}>{i + 1}</td>
                    <td style={cell}>
                      <select value={l.item_id} disabled={readonly} onChange={(e) => pickItem(i, e.target.value)} title={isSales ? "Chọn hàng hóa → giá vốn tự động khi ghi sổ" : "Chọn hàng hóa → nhập kho tự động khi ghi sổ"} style={{ ...cellInput, textAlign: "left", cursor: "pointer", marginBottom: 3, color: l.item_id ? "var(--tk-primary)" : "var(--tk-faint)" }}>
                        <option value="">— Hàng hóa ({isSales ? "giá vốn" : "nhập kho"} tự động) —</option>
                        {invItems.map((it) => <option key={it.id} value={it.id}>{it.code ? it.code + " - " : ""}{it.name}</option>)}
                      </select>
                      <input value={l.description} disabled={readonly} onChange={(e) => setLine(i, { description: e.target.value })} placeholder="Tên hàng hóa / dịch vụ" style={{ ...cellInput, textAlign: "left" }} />
                    </td>
                    <td style={cell}>
                      <select value={l.account_id} disabled={readonly} onChange={(e) => setLine(i, { account_id: e.target.value })} style={{ ...cellInput, textAlign: "left", cursor: "pointer" }}>
                        <option value="">— TK —</option>
                        {accounts.map((a) => <option key={a.id} value={a.id}>{a.account_number} - {a.account_name}</option>)}
                      </select>
                    </td>
                    <td style={cell}><input value={l.quantity} disabled={readonly} onChange={(e) => setLine(i, { quantity: e.target.value })} style={cellInput} /></td>
                    <td style={cell}><input value={l.unit_price} disabled={readonly} onChange={(e) => setLine(i, { unit_price: e.target.value })} style={cellInput} /></td>
                    <td style={cell}><input value={l.amount} disabled={readonly} onChange={(e) => setLine(i, { amount: e.target.value })} style={{ ...cellInput, fontWeight: 600 }} /></td>
                    <td style={cell}>
                      <select value={l.tax_rate} disabled={readonly} onChange={(e) => setLine(i, { tax_rate: e.target.value })} style={{ ...cellInput, textAlign: "left", cursor: "pointer" }}>
                        {RATE_OPTS.map((r) => <option key={r.v} value={r.v}>{r.l}</option>)}
                      </select>
                    </td>
                    <td style={{ ...cell, textAlign: "right", fontVariantNumeric: "tabular-nums", color: "var(--tk-warning)" }}>{fmt(computed.rows[i]?.tax ?? 0)}</td>
                    <td style={{ ...cell, textAlign: "center" }}>{!readonly && lines.length > 1 && <button onClick={() => delLine(i)} title="Xóa dòng" style={{ width: 22, height: 22, border: "none", borderRadius: 5, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15 }}>×</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!readonly && <div style={{ padding: "8px 12px", borderTop: "1px solid var(--tk-border)" }}><button onClick={addLine} style={{ height: 30, padding: "0 12px", border: "1px dashed var(--tk-border2)", borderRadius: 7, background: "transparent", color: "var(--tk-primary)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Thêm dòng</button></div>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 28, padding: "11px 18px", borderTop: "1px solid var(--tk-border)", background: "var(--tk-surface2)", fontVariantNumeric: "tabular-nums" }}>
            <span style={{ color: "var(--tk-muted)", fontSize: "12.5px" }}>Cộng tiền hàng: <b style={{ color: "var(--tk-text)", fontSize: 15, marginLeft: 6 }}>{fmt(computed.net)}</b></span>
            <span style={{ color: "var(--tk-muted)", fontSize: "12.5px" }}>Thuế GTGT: <b style={{ color: "var(--tk-warning)", fontSize: 15, marginLeft: 6 }}>{fmt(computed.tax)}</b></span>
            <span style={{ color: "var(--tk-muted)", fontSize: "12.5px" }}>Tổng thanh toán: <b style={{ color: "var(--tk-primary)", fontSize: 17, marginLeft: 6 }}>{fmt(computed.total)}</b></span>
          </div>
        </div>

        {/* Định khoản gợi ý */}
        <div style={{ marginTop: 10, fontSize: "11.5px", color: "var(--tk-faint)" }}>
          Định khoản khi ghi sổ: {isSales ? "Nợ 131 / Có 511 · Có 3331 (thuế đầu ra). Dòng gắn hàng hóa còn tự sinh giá vốn Nợ 632 / Có 156 (BQGQ) + trừ kho." : "Nợ TK chi phí-tài sản (dòng gắn hàng hóa = TK kho 15x) · Nợ 133 (thuế được khấu trừ) / Có 331. Dòng gắn hàng hóa tự tăng tồn kho theo giá mua."}
        </div>

        {/* Hành động */}
        {!readonly && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
            <button disabled={busy} onClick={() => nav(isSales ? "/ban-hang" : "/mua-hang")} style={{ height: 38, padding: "0 16px", border: "1px solid var(--tk-border)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "13px", fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>Hủy bỏ</button>
            <button disabled={busy} onClick={() => void onSaveDraft()} style={{ height: 38, padding: "0 18px", border: "1px solid var(--tk-primary)", borderRadius: 8, background: "var(--tk-primary-soft)", color: "var(--tk-primary)", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", opacity: busy ? 0.6 : 1 }}>Lưu nháp</button>
            <button disabled={busy} onClick={() => void onPost()} style={{ height: 38, padding: "0 20px", border: "none", borderRadius: 8, background: "var(--tk-primary)", color: "#fff", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", opacity: busy ? 0.6 : 1 }}>Lưu &amp; ghi sổ</button>
          </div>
        )}
        {loaded && loaded.status === "posted" && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 18 }}>
            <button disabled={busy} onClick={() => setShowCancel(true)} style={{ height: 38, padding: "0 18px", border: "1px solid var(--tk-danger)", borderRadius: 8, background: "var(--tk-surface)", color: "var(--tk-danger)", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Hủy hóa đơn</button>
          </div>
        )}
      </div>

      {showCancel && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,.45)", display: "grid", placeItems: "center", zIndex: 200 }} onClick={() => setShowCancel(false)}>
          <div style={{ width: 420, background: "var(--tk-surface)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Hủy hóa đơn {loaded?.invoice_no}</div>
            <div style={{ fontSize: "12.5px", color: "var(--tk-muted)", marginTop: 4 }}>Hủy = sinh bút toán đảo (giữ vết). Nhập lý do:</div>
            <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} rows={2} placeholder="Lý do hủy (bắt buộc)" style={{ width: "100%", marginTop: 10, border: "1px solid var(--tk-border)", borderRadius: 8, padding: 9, fontSize: 13, fontFamily: "inherit", background: "var(--tk-surface)", color: "var(--tk-text)", outline: "none", resize: "vertical" }} />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
              <button onClick={() => setShowCancel(false)} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer" }}>Đóng</button>
              <button disabled={busy || !cancelReason.trim()} onClick={() => void onCancel()} style={{ height: 34, padding: "0 16px", border: "none", borderRadius: 7, background: "var(--tk-danger)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: "pointer", opacity: busy || !cancelReason.trim() ? 0.6 : 1 }}>Xác nhận hủy</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
