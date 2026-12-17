/**
 * Self-contained desktop AI runtime paths (bundled Python + Ollama + models).
 * Prefer packaged extraResources / apps/desktop/runtime over any system install.
 */
import fs from "node:fs";
import path from "node:path";
import { app } from "electron";

function repoRoot(): string {
  return path.resolve(__dirname, "..", "..", "..", "..");
}

/** Root of bundled runtime: …/resources/runtime or apps/desktop/runtime */
export function resolveRuntimeRoot(): string | null {
  const packaged = path.join(process.resourcesPath || "", "runtime");
  if (app.isPackaged && fs.existsSync(packaged)) return packaged;
  const dev = path.join(repoRoot(), "apps", "desktop", "runtime");
  if (fs.existsSync(dev)) return dev;
  return null;
}

export function resolveBundledPython(): string | null {
  const root = resolveRuntimeRoot();
  if (!root) return null;
  const exe = path.join(root, "python", "python.exe");
  return fs.existsSync(exe) ? exe : null;
}

export function resolveBundledOllama(): string | null {
  const root = resolveRuntimeRoot();
  if (!root) return null;
  const exe = path.join(root, "ollama", "ollama.exe");
  return fs.existsSync(exe) ? exe : null;
}

export function resolveWhisperCacheDir(): string | null {
  const root = resolveRuntimeRoot();
  if (!root) return null;
  const dir = path.join(root, "models", "whisper");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Writable Ollama models dir — prefer bundled models, else userData copy target. */
export function resolveOllamaModelsDir(): string {
  const root = resolveRuntimeRoot();
  const bundled = root ? path.join(root, "models", "ollama") : null;
  if (bundled && fs.existsSync(bundled)) {
    // Packaged resources may be read-only — if writable, use in place; else mirror to userData.
    try {
      const probe = path.join(bundled, ".write-probe");
      fs.writeFileSync(probe, "1");
      fs.unlinkSync(probe);
      return bundled;
    } catch {
      /* fall through */
    }
  }
  const user = path.join(app.getPath("userData"), "clinical-os", "ollama-models");
  fs.mkdirSync(user, { recursive: true });
  // One-time copy of pre-bundled blobs if present and user dir empty.
  if (bundled && fs.existsSync(bundled)) {
    const hasUserBlobs = fs.existsSync(path.join(user, "blobs"));
    if (!hasUserBlobs) {
      try {
        fs.cpSync(bundled, user, { recursive: true });
      } catch (ex) {
        console.warn("[runtime] could not copy bundled ollama models", ex);
      }
    }
  }
  return user;
}

export function runtimeManifest(): Record<string, unknown> | null {
  const root = resolveRuntimeRoot();
  if (!root) return null;
  const file = path.join(root, "runtime-manifest.json");
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}
