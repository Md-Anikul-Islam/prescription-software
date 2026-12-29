import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

/** Dev only: another local API, e.g. COS_DEV_API=http://127.0.0.1:3201. */
const devApi = process.env.COS_DEV_API || "http://127.0.0.1:3001";
// In a browser the panel calls the API directly; send it through the proxy too.
if (process.env.COS_DEV_API && process.env.NODE_ENV !== "production") process.env.VITE_API_URL ||= "/api";

const root = path.dirname(fileURLToPath(import.meta.url));
const appBuild =
  process.env.VITE_APP_BUILD ||
  process.env.GITHUB_SHA ||
  new Date().toISOString().replace(/\W/g, "").slice(0, 14);

const own = (file) => path.resolve(root, file);
const ADMIN_DEPS = Object.keys(JSON.parse(readFileSync(own("package.json"), "utf8")).dependencies || {});

/**
 * The admin panel runs the doctor app's print profile pages
 * (apps/web-doctor/src/print-profiles). These modules stand in for the
 * doctor's sign-in, API client and per-computer signature.
 */
const PRINT_SHIMS = {
  "api/client": own("src/print-admin/client.js"),
  "lib/auth": own("src/print-admin/auth.js"),
  "lib/realtime": own("src/print-admin/realtime.js"),
  "lib/doctorSignature": own("src/print-admin/signature.js"),
};
const doctorSrc = path.resolve(root, "../web-doctor/src").replace(/\\/g, "/");

function printAdminShims() {
  return {
    name: "print-admin-shims",
    enforce: "pre",
    resolveId(source, importer) {
      const from = (importer || "").replace(/\\/g, "/");
      if (!source.startsWith(".") || !from.startsWith(`${doctorSrc}/`)) return null;
      const target = path.posix.join(path.posix.dirname(from), source).slice(doctorSrc.length + 1);
      return PRINT_SHIMS[target.replace(/\.tsx?$/, "")] || null;
    },
  };
}

export default defineConfig({
  plugins: [printAdminShims()],
  // Packages used by the shared doctor sources resolve from this app.
  resolve: { dedupe: ADMIN_DEPS },
  esbuild: { jsx: "automatic" },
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
        target: devApi,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
      // Desktop update feed (electron-updater) — not under /api
      "/updates/desktop": {
        target: devApi,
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
    // The print editor loads only when an admin opens it.
    chunkSizeWarningLimit: 1500,
    // Hashed asset filenames + emptyOutDir so deploys replace previous JS/CSS.
    rollupOptions: {
      input: {
        main: path.resolve(root, "index.html"),
        client: path.resolve(root, "client.html"),
        "print-admin": path.resolve(root, "print-admin.html"),
      },
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
