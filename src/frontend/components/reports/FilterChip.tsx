import { type ReactNode } from "react";

/* ---------------------------------------------------------------------------
 * FilterChip — pill lọc theo phong cách Toka (ReportViewer.vue): 1 <span> viền
 * mềm chứa nhãn xám + control inline (input date / select) đặt border:none,
 * background:transparent. KHÔNG popover — control hiển thị thẳng trong pill để
 * khớp 1:1 filter bar bản Vue. Inline-style + --tk-*, base 12px.
 * ------------------------------------------------------------------------- */

export type FilterChipProps = {
  label: string;
  children?: ReactNode;
};

export function FilterChip({ label, children }: FilterChipProps) {
  return (
    <span
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        height: 30,
        padding: "0 11px",
        border: "1px solid var(--tk-border)",
        borderRadius: 7,
        background: "var(--tk-surface)",
        fontSize: 12,
        color: "var(--tk-text)",
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ color: "var(--tk-faint)" }}>{label}</span>
      {children}
    </span>
  );
}
