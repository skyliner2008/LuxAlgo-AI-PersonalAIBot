import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const repoRoot = resolve(import.meta.dirname, "../..");

export default defineConfig({
  root: resolve(import.meta.dirname, "web"),
  plugins: [react(), tailwindcss()],
  resolve: {
    preserveSymlinks: false,
  },
  server: {
    fs: {
      allow: [repoRoot],
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, "dist/web"),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, "/");
          if (
            norm.includes("/node_modules/react/") ||
            norm.includes("/node_modules/react-dom/") ||
            norm.includes("/node_modules/scheduler/")
          ) {
            return "vendor-react";
          }
          if (norm.includes("/node_modules/lucide-react/")) {
            return "vendor-icons";
          }
          if (norm.includes("/repos/Vela-pinets/")) {
            return "vendor-vela-pinets";
          }
          if (norm.includes("/repos/PineTS/")) {
            return "vendor-pinets-client";
          }
          if (norm.includes("/repos/Vela/dist/")) {
            if (norm.includes("chunk-HGTBHRGW.js") || norm.endsWith("/ui.js")) return "vendor-vela-ui";
            if (norm.includes("chunk-QFAGOXE7.js") || norm.endsWith("/plugin.js")) return "vendor-vela-ext";
            if (norm.includes("/chunk-")) return "vendor-vela-core";
            return undefined;
          }
          return undefined;
        },
      },
    },
  },
});
