import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// KHÔNG selfDestroying cho app sẽ deploy (xem RULES.md — bug PWA install prompt).
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src/frontend", import.meta.url)) } },
  build: { outDir: "dist/frontend" },
});
