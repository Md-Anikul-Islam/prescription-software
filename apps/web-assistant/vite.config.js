import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  server: {
    // apps/shared
    fs: { allow: [".."] },
    host: "127.0.0.1",
    port: 5174,
    proxy: {
      // Desktop injects CLINICAL_OS_API_URL=http://127.0.0.1:5174/api — must reach Nest.
      "/api": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
