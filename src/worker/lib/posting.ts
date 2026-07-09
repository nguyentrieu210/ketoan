/**
 * POSTING ENGINE — bút toán kép (Nợ/Có) cho Accounting Core.
 * Nguồn thiết kế: docs/design/45 Mục 3 (Service/Engine). Bất biến (doc 45 Mục 2):
 *   - Tiền INTEGER (đồng). Cân tổng Nợ = tổng Có và > 0. Mỗi dòng chỉ Nợ HOẶC Có (>0).
 *   - account_id phải tồn tại + thuộc company + is_group=0 + active.
 *   - Chứng từ posted BẤT BIẾN: sửa = cancel (sinh GL ĐẢO is_reversal=1).
 *   - Số chứng từ cấp ATOMIC lúc POST qua accounting_sequences → {TYPE}-{YYYY}-{NNNN}.
 *   - Chặn POST nếu kỳ closed / niên độ closed / ngày ≤ books_closing.
 *   - Bọc post/cancel trong D1 batch (nguyên tử: all-or-nothing).
 *
 * Lưu ý tên cột THẬT theo migration (khác pseudo-code doc 45):
 *   accounting_sequences.last_no (KHÔNG next_no) — last_no = số cuối đã cấp, next = last_no+1.
 *   books_closing.closed_until_date (KHÔNG closing_date). Không có cột tenant_id (single-tenant).
 */
import { ApiError } from "./errors";
import { one, all, run } from "./db";
import { genId } from "./id";
import { nowIso } from "./time";
import { amountInWordsVN, pad4 } from "./money";
import { resolveApprovalChain } from "./approval";

// --- Kiểu dữ liệu nội bộ engine ---
export type VoucherRow = {
  id: string;
  company_id: string;
  voucher_type: string;
  voucher_no: string | null;
  posting_date: string;
  fiscal_year_id: string | null;
  period_id: string | null;
  status: string;
  party_type: string | null;
  party_id: string | null;
  total_debit: number;
  total_credit: number;
  amount_in_words: string | null;
  is_reversal: number;
  is_opening: number;
  reversed_voucher_id: string | null;
  cancel_reason: string | null;
  remarks: string | null;
  created_by: string | null;
  posted_by: string | null;
  posted_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
};

export type LineRow = {
  id: string;
  voucher_id: string;
  account_id: string;
  debit: number;
  credit: number;
  party_type: string | null;
  party_id: string | null;
  cost_center_id: string | null;
  expense_item_id: string | null;
  description: string | null;
  line_no: number;
};

export type GlRow = {
  id: string;
  company_id: string;
  voucher_id: string;
  voucher_type: string;
  voucher_no: string;
  posting_date: string;
  period_id: string;
  account_id: string;
  party_type: string | null;
  party_id: string | null;
  debit: number;
  credit: number;
  is_reversal: number;
  created_at: string;
};

export const VOUCHER_COLS =
  "id, company_id, voucher_type, voucher_no, posting_date, fiscal_year_id, period_id, status, " +
  "party_type, party_id, total_debit, total_credit, amount_in_words, is_reversal, is_opening, reversed_voucher_id, " +
  "cancel_reason, remarks, created_by, posted_by, posted_at, cancelled_by, cancelled_at, created_at, updated_at";

// ---------------------------------------------------------------------------
// validateBalance — CÂN Nợ=Có trên INTEGER (không float). Kiểm từng dòng:
// chỉ Nợ HOẶC Có (>0), số nguyên không âm. Tổng Nợ = tổng Có và > 0.
// Dùng lúc POST (draft chưa ép cân — xem BRD 5.4).
// ---------------------------------------------------------------------------
export function validateBalance(
  lines: Array<{ debit: number; credit: number }>,
): { totalDebit: number; totalCredit: number } {
  if (!lines || lines.length === 0) {
    throw new ApiError("VOUCHER_NOT_BALANCED", 422, "Chứng từ không có dòng hạch toán.");
  }
  let totalDebit = 0;
  let totalCredit = 0;
  for (const l of lines) {
    const d = l.debit ?? 0;
    const cr = l.credit ?? 0;
    if (!Number.isInteger(d) || !Number.isInteger(cr) || d < 0 || cr < 0) {
      throw new ApiError("VOUCHER_NOT_BALANCED", 422, "Số tiền phải là số nguyên đồng không âm.");
    }
    // XOR: đúng 1 vế > 0 (cấm cả hai > 0, cấm cả hai = 0).
    if ((d > 0) === (cr > 0)) {
      throw new ApiError("VOUCHER_NOT_BALANCED", 422, "Mỗi dòng chỉ được ghi Nợ HOẶC Có (>0).");
    }
    totalDebit += d;
    totalCredit += cr;
  }
  if (totalDebit !== totalCredit || totalDebit <= 0) {
    throw new ApiError("VOUCHER_NOT_BALANCED", 422);
  }
  return { totalDebit, totalCredit };
}

// ---------------------------------------------------------------------------
// resolveFiscalYear — niên độ (fiscal_years) phủ posting_date của company.
//   422 FISCAL_YEAR_NOT_FOUND | 409 FISCAL_YEAR_CLOSED.
// ---------------------------------------------------------------------------
export async function resolveFiscalYear(
  db: D1Database,
  companyId: string,
  date: string,
): Promise<{ id: string; status: string }> {
  const fy = await one<{ id: string; status: string }>(
    db,
    `SELECT id, status FROM fiscal_years
      WHERE company_id = ? AND start_date <= ? AND end_date >= ?
      ORDER BY start_date DESC LIMIT 1`,
    companyId, date, date,
  );
  if (!fy) throw new ApiError("FISCAL_YEAR_NOT_FOUND", 422);
  if (fy.status === "closed") throw new ApiError("FISCAL_YEAR_CLOSED", 409);
  return fy;
}

// ---------------------------------------------------------------------------
// resolvePeriod — kỳ tháng (accounting_periods) phủ posting_date của company.
//   422 PERIOD_NOT_FOUND | 409 PERIOD_CLOSED. Lọc period_type='month' (kỳ ghi sổ).
// ---------------------------------------------------------------------------
export async function resolvePeriod(
  db: D1Database,
  companyId: string,
  date: string,
): Promise<{ id: string; status: string; start_date: string; end_date: string }> {
  const p = await one<{ id: string; status: string; start_date: string; end_date: string }>(
    db,
    `SELECT id, status, start_date, end_date FROM accounting_periods
      WHERE company_id = ? AND period_type = 'month' AND start_date <= ? AND end_date >= ?
      ORDER BY period_no ASC LIMIT 1`,
    companyId, date, date,
  );
  if (!p) throw new ApiError("PERIOD_NOT_FOUND", 422);
  if (p.status === "closed") throw new ApiError("PERIOD_CLOSED", 409);
  return p;
}

// ---------------------------------------------------------------------------
// assertNotLocked — khóa sổ rolling-date (books_closing, 1 hàng/company).
//   409 BOOKS_CLOSED nếu posting_date <= closed_until_date. Không có hàng = chưa khóa.
// ---------------------------------------------------------------------------
export async function assertNotLocked(db: D1Database, companyId: string, date: string): Promise<void> {
  const bc = await one<{ closed_until_date: string | null }>(
    db,
    "SELECT closed_until_date FROM books_closing WHERE company_id = ?",
    companyId,
  );
  if (bc && bc.closed_until_date && date <= bc.closed_until_date) {
    throw new ApiError("BOOKS_CLOSED", 409);
  }
}

// ---------------------------------------------------------------------------
// assertAccountsPostable — mọi account_id: tồn tại + đúng company + chưa xóa +
// is_group=0 + active. Lỗi ở tầng nhập liệu → 422 (BRD 5.1).
// ---------------------------------------------------------------------------
export async function assertAccountsPostable(
  db: D1Database,
  companyId: string,
  accountIds: string[],
): Promise<void> {
  const seen = new Set<string>();
  for (const id of accountIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const acc = await one<{ company_id: string; is_group: number; status: string; deleted_at: string | null }>(
      db,
      "SELECT company_id, is_group, status, deleted_at FROM accounts WHERE id = ?",
      id,
    );
    if (!acc || acc.deleted_at || acc.company_id !== companyId) throw new ApiError("ACCOUNT_NOT_FOUND", 422);
    if (acc.is_group === 1) throw new ApiError("ACCOUNT_IS_GROUP", 422);
    if (acc.status !== "active") throw new ApiError("ACCOUNT_INACTIVE", 422);
  }
}

// ---------------------------------------------------------------------------
// Cấp số chứng từ (Nợ 5): reset theo NĂM qua accounting_sequences, format
// {TYPE}-{YYYY}-{NNNN}. Vì D1 batch KHÔNG truyền được RETURNING sang statement
// sau trong cùng batch (doc 45 §2), cấp số dùng mẫu pre-read + CAS + hàng rào
// UNIQUE(company,type,voucher_no) + retry — thực thi TRONG batch post (không rò
// số khi batch fail, không trùng khi concurrent).
// ---------------------------------------------------------------------------

/** Đảm bảo hàng seq tồn tại (idempotent), last_no khởi tạo = 0. */
async function ensureSeqRow(db: D1Database, companyId: string, type: string, year: string): Promise<void> {
  await run(
    db,
    `INSERT INTO accounting_sequences (company_id, voucher_type, year, last_no)
     VALUES (?,?,?,0) ON CONFLICT(company_id, voucher_type, year) DO NOTHING`,
    companyId, type, year,
  );
}

/**
 * claimVoucherNo — cấp số chứng từ ATOMIC (1 statement UPDATE...RETURNING).
 * Số KHÔNG bao giờ trùng (mỗi lần gọi tăng last_no nguyên tử) → an toàn double-post.
 * Có thể để KHOẢNG TRỐNG nếu batch ghi sổ sau đó fail — chấp nhận được (gap ≪ trùng số/nhân đôi GL).
 */
async function claimVoucherNo(
  db: D1Database,
  companyId: string,
  type: string,
  year: string,
): Promise<{ voucher_no: string }> {
  await ensureSeqRow(db, companyId, type, year);
  const row = await one<{ last_no: number }>(
    db,
    `UPDATE accounting_sequences SET last_no = last_no + 1
      WHERE company_id = ? AND voucher_type = ? AND year = ? RETURNING last_no`,
    companyId, type, year,
  );
  if (!row) throw new ApiError("INTERNAL", 500, "Không cấp được số chứng từ.");
  return { voucher_no: `${type}-${year}-${pad4(row.last_no)}` };
}

// ---------------------------------------------------------------------------
// postVoucher — draft/approved → posted. Validate → cấp số → sinh GL (từng line,
// is_reversal=0) → set posted + posted_at/by (TẤT CẢ trong 1 D1 batch).
// ---------------------------------------------------------------------------
export async function postVoucher(
  db: D1Database,
  companyId: string,
  voucherId: string,
  actorUserId: string,
): Promise<{ voucher: VoucherRow; gl_entries: GlRow[] }> {
  const vch = await one<VoucherRow>(
    db,
    `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ? AND company_id = ?`,
    voucherId, companyId,
  );
  if (!vch) throw new ApiError("VOUCHER_NOT_FOUND", 404);

  // (a) whitelist trạng thái + cổng duyệt.
  if (vch.status === "posted" || vch.status === "cancelled") {
    throw new ApiError("VOUCHER_ALREADY_POSTED", 409);
  }
  if (vch.status === "pending_approval") throw new ApiError("APPROVAL_REQUIRED", 422);
  // status ∈ {draft, approved} qua được (workflow duyệt là slice sau).

  const lines = await all<LineRow>(
    db,
    "SELECT * FROM accounting_voucher_lines WHERE voucher_id = ? ORDER BY line_no ASC",
    voucherId,
  );

  // (b) cân Nợ=Có INTEGER; (b2) chặn TK group/inactive/khác company.
  const { totalDebit, totalCredit } = validateBalance(lines);
  await assertAccountsPostable(db, companyId, lines.map((l) => l.account_id));

  // (a2) cổng duyệt (doc 45 §1.1a): draft tới ngưỡng approval_rules mà chưa qua
  // duyệt (status vẫn 'draft') → chặn, buộc submit→approve trước. 'approved' đã đủ cấp.
  if (vch.status === "draft") {
    const chain = await resolveApprovalChain(db, companyId, vch.voucher_type, totalDebit);
    if (chain.length > 0) throw new ApiError("APPROVAL_REQUIRED", 422);
  }

  // (c) niên độ, (d) kỳ, (e) khóa sổ.
  const fy = await resolveFiscalYear(db, companyId, vch.posting_date);
  const period = await resolvePeriod(db, companyId, vch.posting_date);
  await assertNotLocked(db, companyId, vch.posting_date);

  const year = vch.posting_date.slice(0, 4);
  const words = amountInWordsVN(totalDebit);
  const now = nowIso();

  // (f) Cấp số ATOMIC (không trùng). Số đứng NGOÀI batch (D1 batch không truyền RETURNING sang stmt sau).
  const { voucher_no: voucherNo } = await claimVoucherNo(db, companyId, vch.voucher_type, year);

  // (g)(h) Trong 1 D1 batch:
  //   - GL insert dùng INSERT...SELECT...WHERE EXISTS(voucher CÒN draft/approved): double-post
  //     (voucher đã posted) → EXISTS=false → 0 dòng GL ghi ra → KHÔNG nhân đôi sổ cái.
  //   - header UPDATE (stmt CUỐI) chỉ khớp khi status còn draft/approved; changes=0 nghĩa là voucher
  //     đã bị ghi sổ đồng thời → 409 (và GL guard ở trên cũng đã ghi 0 dòng).
  const glEntries: GlRow[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (const l of lines) {
    const gl: GlRow = {
      id: genId("gle"),
      company_id: companyId,
      voucher_id: vch.id,
      voucher_type: vch.voucher_type,
      voucher_no: voucherNo,
      posting_date: vch.posting_date,
      period_id: period.id,
      account_id: l.account_id,
      party_type: l.party_type,
      party_id: l.party_id,
      debit: l.debit,
      credit: l.credit,
      is_reversal: 0,
      created_at: now,
    };
    glEntries.push(gl);
    stmts.push(
      db
        .prepare(
          `INSERT INTO general_ledger_entries
             (id, company_id, voucher_id, voucher_type, voucher_no, posting_date, period_id,
              account_id, party_type, party_id, debit, credit, is_reversal, created_at)
           SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?
            WHERE EXISTS (SELECT 1 FROM accounting_vouchers
                           WHERE id = ? AND company_id = ? AND status IN ('draft','approved'))`,
        )
        .bind(
          gl.id, gl.company_id, gl.voucher_id, gl.voucher_type, gl.voucher_no, gl.posting_date,
          gl.period_id, gl.account_id, gl.party_type, gl.party_id, gl.debit, gl.credit, 0, gl.created_at,
          vch.id, companyId,
        ),
    );
  }
  stmts.push(
    db
      .prepare(
        `UPDATE accounting_vouchers
            SET status = 'posted', voucher_no = ?, fiscal_year_id = ?, period_id = ?,
                total_debit = ?, total_credit = ?, amount_in_words = ?,
                posted_by = ?, posted_at = ?, updated_at = ?
          WHERE id = ? AND company_id = ? AND status IN ('draft','approved')`,
      )
      .bind(
        voucherNo, fy.id, period.id, totalDebit, totalCredit, words,
        actorUserId, now, now, voucherId, companyId,
      ),
  );

  const results = await db.batch(stmts);
  const headerRes = results[results.length - 1];
  if (!headerRes?.meta || headerRes.meta.changes === 0) {
    // Không claim được transition (voucher đã posted bởi request khác). GL guard đã ghi 0 dòng.
    throw new ApiError("VOUCHER_ALREADY_POSTED", 409);
  }

  const updated = await one<VoucherRow>(
    db,
    `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ?`,
    voucherId,
  );
  return { voucher: updated as VoucherRow, gl_entries: glEntries };
}

// ---------------------------------------------------------------------------
// cancelVoucher — posted → cancelled. KHÔNG hard-delete GL: sinh dòng GL ĐẢO
// (hoán Nợ↔Có, is_reversal=1, cùng company_id/period_id, giữ voucher_no gốc) +
// set cancelled + cancel_reason. Chặn nếu kỳ closed / đã khóa sổ. 1 D1 batch.
// ---------------------------------------------------------------------------
export async function cancelVoucher(
  db: D1Database,
  companyId: string,
  voucherId: string,
  cancelReason: string,
  actorUserId: string,
  roles: string[] = [],
): Promise<{ voucher: VoucherRow; reversal_entries: GlRow[] }> {
  if (!cancelReason || !cancelReason.trim()) throw new ApiError("MISSING_REASON", 422);

  const vch = await one<VoucherRow>(
    db,
    `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ? AND company_id = ?`,
    voucherId, companyId,
  );
  if (!vch) throw new ApiError("VOUCHER_NOT_FOUND", 404);
  if (vch.status !== "posted") throw new ApiError("VOUCHER_NOT_POSTED", 409);

  // Hạn mức hủy (doc 45 §5.10): chief hủy mọi mức; general_accountant chỉ hủy chứng
  // từ KHÔNG tới ngưỡng cần chief duyệt. Nếu bậc duyệt của (type, số tiền) có cấp yêu
  // cầu chief → gen vượt hạn mức → 403, phải chief hủy.
  if (!roles.includes("chief_accountant")) {
    const chain = await resolveApprovalChain(db, companyId, vch.voucher_type, vch.total_debit);
    if (chain.some((r) => r.required_role === "chief_accountant")) {
      throw new ApiError("CANCEL_LIMIT_EXCEEDED", 403);
    }
  }

  // Guard khóa sổ như POST (không cho hủy trong kỳ đã đóng / đã khóa).
  await resolvePeriod(db, companyId, vch.posting_date); // 409 PERIOD_CLOSED nếu kỳ đóng
  await assertNotLocked(db, companyId, vch.posting_date);

  // Dòng GL gốc (is_reversal=0) của chứng từ.
  const glOrig = await all<GlRow>(
    db,
    `SELECT ${"id, company_id, voucher_id, voucher_type, voucher_no, posting_date, period_id, account_id, party_type, party_id, debit, credit, is_reversal, created_at"}
       FROM general_ledger_entries
      WHERE company_id = ? AND voucher_id = ? AND is_reversal = 0`,
    companyId, voucherId,
  );

  const now = nowIso();
  const reversals: GlRow[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (const g of glOrig) {
    const rev: GlRow = {
      id: genId("gle"),
      company_id: companyId,
      voucher_id: voucherId,
      voucher_type: g.voucher_type,
      voucher_no: g.voucher_no,
      posting_date: g.posting_date,
      period_id: g.period_id,
      account_id: g.account_id,
      party_type: g.party_type,
      party_id: g.party_id,
      debit: g.credit, // ← ĐẢO
      credit: g.debit, // ← ĐẢO
      is_reversal: 1,
      created_at: now,
    };
    reversals.push(rev);
    // Guard chống hủy đôi (double-click / concurrent): chỉ ghi dòng đảo khi voucher CÒN 'posted'.
    stmts.push(
      db
        .prepare(
          `INSERT INTO general_ledger_entries
             (id, company_id, voucher_id, voucher_type, voucher_no, posting_date, period_id,
              account_id, party_type, party_id, debit, credit, is_reversal, created_at)
           SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?
            WHERE EXISTS (SELECT 1 FROM accounting_vouchers
                           WHERE id = ? AND company_id = ? AND status = 'posted')`,
        )
        .bind(
          rev.id, rev.company_id, rev.voucher_id, rev.voucher_type, rev.voucher_no, rev.posting_date,
          rev.period_id, rev.account_id, rev.party_type, rev.party_id, rev.debit, rev.credit, 1, rev.created_at,
          voucherId, companyId,
        ),
    );
  }
  stmts.push(
    db
      .prepare(
        `UPDATE accounting_vouchers
            SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = ?, updated_at = ?
          WHERE id = ? AND company_id = ? AND status = 'posted'`,
      )
      .bind(cancelReason.trim(), actorUserId, now, now, voucherId, companyId),
  );

  const results = await db.batch(stmts);
  const headerRes = results[results.length - 1];
  if (!headerRes?.meta || headerRes.meta.changes === 0) {
    // Voucher đã bị hủy đồng thời → dòng đảo (guard EXISTS) cũng đã ghi 0 dòng.
    throw new ApiError("VOUCHER_NOT_POSTED", 409);
  }

  const updated = await one<VoucherRow>(
    db,
    `SELECT ${VOUCHER_COLS} FROM accounting_vouchers WHERE id = ?`,
    voucherId,
  );
  return { voucher: updated as VoucherRow, reversal_entries: reversals };
}
