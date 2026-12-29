import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Dev only: another local API, e.g. COS_DEV_API=http://127.0.0.1:3201. */
const devApi = process.env.COS_DEV_API || "http://127.0.0.1:3001";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const printKitRoot = path.resolve(__dirname, "../../templates");

/** Serve ../../templates as /print-kit for PadRender in browser/dev. */
function printKitPlugin(): Plugin {
  return {
    name: "clinical-os-print-kit",
    configureServer(server) {
      server.middlewares.use("/print-kit", (req, res, next) => {
        try {
          const rel = decodeURIComponent((req.url || "/").split("?")[0]).replace(/^\/+/, "");
          if (rel.includes("..")) {
            res.statusCode = 400;
            res.end("bad path");
            return;
          }
          const file = path.join(printKitRoot, rel);
          if (!file.startsWith(printKitRoot) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
            res.statusCode = 404;
            res.end("not found");
            return;
          }
          const ext = path.extname(file).toLowerCase();
          const type =
            ext === ".js"
              ? "application/javascript"
              : ext === ".css"
                ? "text/css"
                : ext === ".json"
                  ? "application/json"
                  : ext === ".html"
                    ? "text/html"
                    : "text/plain";
          res.setHeader("Content-Type", type);
          fs.createReadStream(file).pipe(res);
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), printKitPlugin()],
  base: "./",
  server: {
    port: 5177,
    fs: {
      allow: [path.resolve(__dirname, "../..")],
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
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
