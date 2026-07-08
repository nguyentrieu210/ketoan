import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { useIsMobile } from "@/hooks/useIsMobile";
import { formatMoney, todayIso, voucherErrorMessage } from "@/shared/format";
import {
  JournalGrid, sumJournal, emptyLine, type JournalLine, type AccountOption,
} from "@/components/kit/JournalGrid";

/* ============================================================================
 * OpeningManualModal — RESTYLE 1:1 từ opening/OpeningManualModal.vue (design Toka,
 * inline-style + biến --tk-*, base 13.5px). Modal Nhập tay số dư đầu kỳ: Ngày mở sổ
 * + Diễn giải + <JournalGrid> (kit, DÙNG NGUYÊN) + tổng Nợ/Có/cân đối realtime.
 * Footer: Đóng | Cất (nháp) POST /opening post:false | Cất & Ghi sổ POST /opening post:true.
 * GIỮ wiring REST KeToan (GET /accounts; POST /opening) + logic cân Nợ=Có để ghi sổ.
 * ========================================================================== */

type AccountsResponse = { items: AccountOption[] };

export type OpeningManualModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Gọi sau khi lưu/ghi sổ thành công → nơi gọi invalidate ["opening-status"] + đóng. */
  onSaved: () => void;
};

const fieldLabel: React.CSSProperties = { fontSize: "11.5px", color: "var(--tk-muted)", display: "block", marginBottom: 4 };
const fieldInput: React.CSSProperties = { width: "100%", height: 32, padding: "0 8px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontFamily: "inherit", outline: "none" };

export function OpeningManualModal({ open, onOpenChange, onSaved }: OpeningManualModalProps) {
  const currentId = useCompanyStore((s) => s.currentId);
  const isMobile = useIsMobile();

  const [obDate, setObDate] = useState<string>(todayIso());
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<JournalLine[]>(() => [emptyLine(), emptyLine()]);
  /** null = rảnh · "draft"/"post" = đang gửi (khóa nút + không cho đóng modal). */
  const [busy, setBusy] = useState<null | "draft" | "post">(null);

  // TK chọn được (is_group=0, active) — seed cho picker trong lưới; chỉ tải khi mở.
  const accountsQuery = useQuery({
    queryKey: ["accounts", "postable", currentId],
    enabled: open && !!currentId,
    queryFn: () => api.get<AccountsResponse>("/accounts", { is_group: "0", status: "active" }),
  });
  const accounts = accountsQuery.data?.items ?? [];

  const sums = useMemo(() => sumJournal(lines), [lines]);

  function reset() {
    setLines([emptyLine(), emptyLine()]);
    setRemarks("");
    setObDate(todayIso());
  }

  // Reset mỗi lần mở modal (parity onOpen của bản Vue).
  useEffect(() => {
    if (open) reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submit(post: boolean) {
    const payloadLines = lines
      .filter((l) => l.account_id)
      .map((l) => ({
        account_id: l.account_id, debit: l.debit, credit: l.credit,
        party_type: l.party_type || undefined, party_id: l.party_id || undefined,
        description: l.description || undefined,
      }));
    if (payloadLines.length === 0) {
      toast.error("Cần ít nhất 1 dòng có chọn tài khoản.");
      return;
    }
    if (post && !sums.balanced) {
      toast.error("Số dư chưa cân (tổng Nợ phải bằng tổng Có và > 0) — không thể ghi sổ.");
      return;
    }
    setBusy(post ? "post" : "draft");
    try {
      await api.post("/opening", {
        opening_date: obDate,
        remarks: remarks.trim() || undefined,
        lines: payloadLines,
        post,
      });
      toast.success(post ? "Đã ghi sổ số dư đầu kỳ." : "Đã lưu nháp số dư đầu kỳ.");
      reset();
      onSaved();
    } catch (e) {
      toast.error(voucherErrorMessage(e, "Không lưu được số dư đầu kỳ."));
    } finally {
      setBusy(null);
    }
  }

  function close() {
    if (!busy) onOpenChange(false);
  }

  if (!open) return null;

  const emptyGrid = sums.totalDebit === 0 && sums.totalCredit === 0;
  const postDisabled = !!busy || !sums.balanced;

  return (
    <div onClick={close} style={{ position: "fixed", inset: 0, zIndex: 130, background: "rgba(16,24,40,.5)", display: "grid", placeItems: "center", padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 960, maxWidth: "calc(100vw - 40px)", maxHeight: "calc(100vh - 60px)", background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 13, boxShadow: "var(--tk-shadow-lg)", display: "flex", flexDirection: "column" }}>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: "1px solid var(--tk-border)" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Nhập tay số dư đầu kỳ</div>
            <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", marginTop: 1 }}>Bút toán mở sổ (is_opening) đa dòng Nợ/Có — dòng công nợ 131/331 phải gắn đối tượng. Ghi sổ yêu cầu tổng Nợ = tổng Có.</div>
          </div>
          <button onClick={close} title="Đóng" style={{ width: 28, height: 28, border: "none", borderRadius: 7, background: "transparent", color: "var(--tk-faint)", cursor: "pointer", fontSize: 15, fontFamily: "inherit" }}>✕</button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflow: "auto", padding: "16px 18px" }}>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "180px 1fr", gap: 12, marginBottom: 14 }}>
            <label style={{ display: "block" }}>
              <span style={fieldLabel}>Ngày mở sổ</span>
              <input type="date" value={obDate} disabled={!!busy} onChange={(e) => setObDate(e.target.value)} style={fieldInput} />
            </label>
            <label style={{ display: "block" }}>
              <span style={fieldLabel}>Diễn giải</span>
              <input type="text" value={remarks} disabled={!!busy} onChange={(e) => setRemarks(e.target.value)} placeholder="Vd Số dư đầu kỳ chuyển sổ năm trước" style={fieldInput} />
            </label>
          </div>

          <JournalGrid
            lines={lines}
            onChange={setLines}
            accounts={accounts}
            accountsLoading={accountsQuery.isLoading}
            mobile={isMobile}
            disabled={!!busy}
          />

          {/* Tổng Nợ / Có / cân đối realtime */}
          <div style={{ display: "flex", gap: 26, justifyContent: "flex-end", marginTop: 14, fontSize: "12.5px", flexWrap: "wrap", fontVariantNumeric: "tabular-nums" }}>
            <span style={{ color: "var(--tk-muted)" }}>Tổng Nợ <b style={{ color: "var(--tk-text)" }}>{formatMoney(sums.totalDebit)}</b></span>
            <span style={{ color: "var(--tk-muted)" }}>Tổng Có <b style={{ color: "var(--tk-text)" }}>{formatMoney(sums.totalCredit)}</b></span>
            <span style={{ color: sums.balanced ? "var(--tk-success)" : emptyGrid ? "var(--tk-faint)" : "var(--tk-danger)" }}>
              {sums.balanced ? "Cân đối ✓" : emptyGrid ? "Chưa nhập" : <>Lệch <b>{formatMoney(Math.abs(sums.diff))}</b></>}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 18px", borderTop: "1px solid var(--tk-border)" }}>
          <div style={{ fontSize: "11.5px", color: "var(--tk-faint)", flex: 1 }}>Cất & Ghi sổ chỉ bật khi Tổng Nợ = Tổng Có</div>
          <button onClick={close} disabled={!!busy} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.55 : 1, fontFamily: "inherit" }}>Đóng</button>
          <button onClick={() => void submit(false)} disabled={!!busy} style={{ height: 34, padding: "0 14px", border: "1px solid var(--tk-border)", borderRadius: 7, background: "var(--tk-surface)", color: "var(--tk-text)", fontSize: "12.5px", fontWeight: 500, cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.55 : 1, fontFamily: "inherit" }}>{busy === "draft" ? "Đang cất…" : "Cất (nháp)"}</button>
          <button onClick={() => void submit(true)} disabled={postDisabled} style={{ height: 34, padding: "0 16px", border: "none", borderRadius: 7, background: "var(--tk-primary)", color: "#fff", fontSize: "12.5px", fontWeight: 600, cursor: postDisabled ? "not-allowed" : "pointer", opacity: postDisabled ? 0.55 : 1, fontFamily: "inherit" }}>{busy === "post" ? "Đang ghi sổ…" : "Cất & Ghi sổ"}</button>
        </div>
      </div>
    </div>
  );
}
