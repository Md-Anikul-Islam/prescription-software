import { defineConfig } from "vite";

/** Dev only: another local API, e.g. COS_DEV_API=http://127.0.0.1:3201. */
const devApi = process.env.COS_DEV_API || "http://127.0.0.1:3001";

export default defineConfig({
  base: "./",
  server: {
    host: "127.0.0.1",
    port: 5180,
    fs: { allow: [".."] },
    proxy: {
      "/api": {
        target: devApi,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
