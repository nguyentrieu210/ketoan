import { ThemeProvider as NextThemes } from "next-themes";
import type { ReactNode } from "react";

/** 3 chế độ: Sáng / Tối / Theo hệ thống (class trên <html>). */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemes attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
    </NextThemes>
  );
}
