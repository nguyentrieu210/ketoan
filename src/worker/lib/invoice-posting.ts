/**
 * INVOICE POSTING — quy đổi hóa đơn bán/mua thành bút toán kép (Nợ/Có).
 * KHÔNG tự ghi GL: chỉ dựng dòng hạch toán để route tạo accounting_voucher (SI/PI)
 * rồi gọi postVoucher() — tái dùng toàn bộ engine (cân Nợ=Có, cấp số, kỳ/khóa sổ).
 *
 * Sơ đồ định khoản (TT99):
 *   BÁN (sales, voucher SI):
 *     Nợ 131 (KH)         = total (net + thuế)
 *     Có  <TK doanh thu>  = net theo từng TK (gộp)
 *     Có  3331            = thuế GTGT đầu ra (nếu > 0)
 *   MUA (purchase, voucher PI):
 *     Nợ <TK chi phí/TS>  = net theo từng TK (gộp)
 *     Nợ 133              = thuế GTGT đầu vào được khấu trừ (nếu > 0)
 *     Có  331 (NCC)       = total (net + thuế)
 *
 * Tiền INTEGER (đồng). Thuế dòng = round(amount * rate / 100); rate=null → không chịu thuế.
 */
import { ApiError } from "./errors";

export type InvoiceDirection = "sales" | "purchase";

/** Dòng hóa đơn (đầu vào tính toán). tax_rate null = không chịu thuế (KCT). */
export type InvoiceLineInput = {
  account_id: string;
  amount: number;
  tax_rate: number | null;
  description?: string | null;
};

/** Dòng hóa đơn sau khi đã tính thuế server-side. */
export type InvoiceLineComputed = InvoiceLineInput & { tax_amount: number };

/** Dòng hạch toán để ghi vào accounting_voucher_lines. */
export type VoucherLineDraft = {
  account_id: string;
  debit: number;
  credit: number;
  party_type: string | null;
  party_id: string | null;
  description: string | null;
};

/** Thuế 1 dòng: làm tròn về đồng. rate null/0 → 0. */
export function computeLineTax(amount: number, rate: number | null): number {
  if (rate === null || rate === undefined || rate === 0) return 0;
  return Math.round((amount * rate) / 100);
}

/**
 * Tính thuế từng dòng + tổng hóa đơn. Ép amount là số nguyên đồng không âm.
 * Trả lines đã kèm tax_amount + net/tax/total.
 */
export function computeInvoiceTotals(lines: InvoiceLineInput[]): {
  lines: InvoiceLineComputed[];
  netAmount: number;
  taxAmount: number;
  totalAmount: number;
} {
  if (!lines || lines.length === 0) {
    throw new ApiError("VALIDATION_ERROR", 400, "Hóa đơn phải có ít nhất 1 dòng.");
  }
  let netAmount = 0;
  let taxAmount = 0;
  const computed: InvoiceLineComputed[] = lines.map((l) => {
    const amount = l.amount ?? 0;
    if (!Number.isInteger(amount) || amount < 0) {
      throw new ApiError("VALIDATION_ERROR", 400, "Tiền hàng phải là số nguyên đồng không âm.");
    }
    const tax = computeLineTax(amount, l.tax_rate ?? null);
    netAmount += amount;
    taxAmount += tax;
    return { ...l, amount, tax_amount: tax };
  });
  if (netAmount <= 0) {
    throw new ApiError("VALIDATION_ERROR", 400, "Tổng tiền hàng phải lớn hơn 0.");
  }
  return { lines: computed, netAmount, taxAmount, totalAmount: netAmount + taxAmount };
}

/** Gộp tiền hàng theo account_id, GIỮ thứ tự xuất hiện đầu tiên. */
function groupByAccount(lines: InvoiceLineComputed[]): Array<{ account_id: string; amount: number; description: string | null }> {
  const order: string[] = [];
  const map = new Map<string, { account_id: string; amount: number; description: string | null }>();
  for (const l of lines) {
    const cur = map.get(l.account_id);
    if (cur) {
      cur.amount += l.amount;
    } else {
      order.push(l.account_id);
      map.set(l.account_id, { account_id: l.account_id, amount: l.amount, description: l.description ?? null });
    }
  }
  return order.map((id) => map.get(id)!);
}

/**
 * Dựng các dòng hạch toán Nợ/Có cho voucher từ hóa đơn đã tính thuế.
 * party = đối tượng công nợ đặt trên dòng 131/331 (để lên sổ chi tiết công nợ).
 * Đảm bảo tổng Nợ = tổng Có = total (engine sẽ kiểm lại lần nữa).
 */
export function buildInvoiceVoucherLines(params: {
  direction: InvoiceDirection;
  controlAccountId: string;
  taxAccountId: string | null;
  party: { type: string; id: string };
  lines: InvoiceLineComputed[];
  taxAmount: number;
  totalAmount: number;
}): VoucherLineDraft[] {
  const { direction, controlAccountId, taxAccountId, party, lines, taxAmount, totalAmount } = params;
  const grouped = groupByAccount(lines);
  const out: VoucherLineDraft[] = [];

  if (taxAmount > 0 && !taxAccountId) {
    throw new ApiError("TAX_ACCOUNT_NOT_FOUND", 422, "Hóa đơn có thuế nhưng thiếu tài khoản thuế GTGT (3331/133).");
  }

  if (direction === "sales") {
    // Nợ 131 (KH) = total.
    out.push({ account_id: controlAccountId, debit: totalAmount, credit: 0, party_type: party.type, party_id: party.id, description: null });
    // Có <doanh thu> theo từng TK.
    for (const g of grouped) {
      out.push({ account_id: g.account_id, debit: 0, credit: g.amount, party_type: null, party_id: null, description: g.description });
    }
    // Có 3331 = thuế đầu ra.
    if (taxAmount > 0 && taxAccountId) {
      out.push({ account_id: taxAccountId, debit: 0, credit: taxAmount, party_type: null, party_id: null, description: "Thuế GTGT đầu ra" });
    }
  } else {
    // Nợ <chi phí/tài sản> theo từng TK.
    for (const g of grouped) {
      out.push({ account_id: g.account_id, debit: g.amount, credit: 0, party_type: null, party_id: null, description: g.description });
    }
    // Nợ 133 = thuế đầu vào được khấu trừ.
    if (taxAmount > 0 && taxAccountId) {
      out.push({ account_id: taxAccountId, debit: taxAmount, credit: 0, party_type: null, party_id: null, description: "Thuế GTGT được khấu trừ" });
    }
    // Có 331 (NCC) = total.
    out.push({ account_id: controlAccountId, debit: 0, credit: totalAmount, party_type: party.type, party_id: party.id, description: null });
  }
  return out;
}
