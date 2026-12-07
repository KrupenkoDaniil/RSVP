import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { viteStaticCopy } from "vite-plugin-static-copy";

const proxy = { "/api": { target: "http://127.0.0.1:8000", changeOrigin: false } };

export default defineConfig({
  plugins: [react(), viteStaticCopy({
    targets: ["cmaps", "iccs", "standard_fonts", "wasm"].map(directory => ({
      src: `node_modules/pdfjs-dist/${directory}`,
      dest: "pdfjs",
    })),
  })],
  server: { proxy },
  preview: { proxy },
  test: { include: ["src/**/*.test.ts"] },
});
