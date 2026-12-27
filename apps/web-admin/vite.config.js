import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));
const appBuild =
  process.env.VITE_APP_BUILD ||
  process.env.GITHUB_SHA ||
  new Date().toISOString().replace(/\W/g, "").slice(0, 14);

export default defineConfig({
  // Relative base so Electron loadFile / file:// works when packaged
  base: "./",
  define: {
    "import.meta.env.VITE_APP_BUILD": JSON.stringify(appBuild),
  },
  server: {
    // apps/shared
    fs: { allow: [".."] },
    host: "127.0.0.1",
    port: 5173,
    headers: {
      // Dev: never let the browser keep a stale Admin shell.
      "Cache-Control": "no-store",
    },
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
      // Desktop update feed (electron-updater) — not under /api
      "/updates/desktop": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
    },
  },
  preview: {
    headers: {
      "Cache-Control": "no-store",
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Hashed asset filenames + emptyOutDir so deploys replace previous JS/CSS.
    rollupOptions: {
      input: {
        main: path.resolve(root, "index.html"),
        client: path.resolve(root, "client.html"),
      },
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
