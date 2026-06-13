import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// SINGBOX-UI: served by the Go binary under /editor/ (see server/main.go static routing).
// Dev mode proxies /api to the Go backend on :8080 so login cookies + the local
// sing-box check endpoint work the same as in production (same-origin in prod).
export default defineConfig({
  // Prod base is /editor/; EDITOR_BASE lets a dev/preview run serve at root.
  base: process.env.EDITOR_BASE ?? "/editor/",
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      "/api": {
        target: process.env.SINGBOX_UI_API ?? "http://127.0.0.1:8080",
        changeOrigin: true,
      },
    },
  },
});
