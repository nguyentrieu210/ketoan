/* NavIcon — vẽ trực tiếp icon Toka từ SVG path `d` (viewBox 0 0 20 20, stroke).
   Dùng chung cho sidebar, Command palette, BottomNav (thay lucide để khớp 1:1). */
export function NavIcon({
  d,
  size = 17,
  strokeWidth = 1.5,
  className,
}: {
  d: string;
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={size}
      height={size}
      className={className}
      style={{ flex: "none" }}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}
