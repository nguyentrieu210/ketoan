import { formatDateVN } from "@/shared/format";
import type { VoucherApproval } from "@/shared/vouchers";

/** Nhãn hành động duyệt/từ chối cho từng cấp. */
function actionLabel(a: VoucherApproval): string {
  return a.action === "reject" ? "Từ chối" : `Duyệt cấp ${a.level}`;
}

export type ApprovalTimelineProps = {
  approvals: VoucherApproval[];
  className?: string;
};

const CHECK = <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M5 10.5l3.5 3.5 6.5-8" /></svg>;
const X = <svg viewBox="0 0 20 20" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /></svg>;

/**
 * Dòng thời gian duyệt đa cấp (doc 44 §D.5) — dựng từ GET /vouchers/:id .approvals[].
 * RESTYLE inline-style + biến --tk-* cho khớp form phiếu Toka. Rỗng → không render.
 */
export function ApprovalTimeline({ approvals }: ApprovalTimelineProps) {
  if (!approvals.length) return null;

  return (
    <div style={{ background: "var(--tk-surface)", border: "1px solid var(--tk-border)", borderRadius: 10, boxShadow: "var(--tk-shadow)", padding: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <svg viewBox="0 0 20 20" width={15} height={15} style={{ color: "var(--tk-muted)" }} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M10 5.5V10l3 2M10 17.5a7.5 7.5 0 110-15 7.5 7.5 0 010 15" /></svg>
        <span style={{ fontSize: 13, fontWeight: 600 }}>Lịch sử duyệt</span>
      </div>
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {approvals.map((a, i) => {
          const rejected = a.action === "reject";
          const last = i === approvals.length - 1;
          return (
            <li key={`${a.level}_${a.acted_at}_${i}`} style={{ display: "flex", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                <span style={{ display: "inline-flex", width: 24, height: 24, flex: "none", alignItems: "center", justifyContent: "center", borderRadius: 99, background: rejected ? "var(--tk-danger-soft)" : "var(--tk-success-soft)", color: rejected ? "var(--tk-danger)" : "var(--tk-success)" }}>
                  {rejected ? X : CHECK}
                </span>
                {!last && <span style={{ width: 1, flex: 1, background: "var(--tk-border)" }} aria-hidden />}
              </div>
              <div style={{ minWidth: 0, paddingBottom: last ? 0 : 16 }}>
                <div style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  {actionLabel(a)}
                  <span style={{ marginLeft: 4, fontWeight: 400, color: "var(--tk-muted)" }}>· {a.approver_role || "—"}</span>
                </div>
                <div style={{ fontSize: "11.5px", color: "var(--tk-faint)" }}>{formatDateVN(a.acted_at)}</div>
                {a.note && <div style={{ marginTop: 2, fontSize: "11.5px", color: "var(--tk-muted)" }}>“{a.note}”</div>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
