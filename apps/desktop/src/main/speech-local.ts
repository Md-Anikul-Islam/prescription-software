/**
 * Local offline STT via faster-whisper sidecar (apps/desktop/stt-sidecar).
 * Records a continuous mic buffer then transcribes — avoids Web Speech skip gaps.
 *
 * Env:
 *   CLINICAL_OS_STT_URL      default http://127.0.0.1:8765
 *   CLINICAL_OS_STT_DISABLE  set 1 to skip local engine
 *   CLINICAL_OS_STT_PYTHON   python executable
 *   CLINICAL_OS_STT_AUTOSTART default 1 — spawn sidecar if health fails
 */
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { app } from "electron";

export type LocalDictateResult = {
  ok: boolean;
  transcript: string;
  error?: string;
  engine: "faster-whisper";
  /** False when local STT is disabled / unavailable (caller should fall back). */
  attempted: boolean;
};

let sidecarProc: ChildProcess | null = null;
let starting: Promise<boolean> | null = null;

function sttBaseUrl(): string {
  return String(process.env.CLINICAL_OS_STT_URL || "http://127.0.0.1:8765").replace(/\/$/, "");
}

function sttDisabled(): boolean {
  return String(process.env.CLINICAL_OS_STT_DISABLE || "").trim() === "1";
}

function autostartEnabled(): boolean {
  const v = String(process.env.CLINICAL_OS_STT_AUTOSTART ?? "1").trim();
  return v !== "0" && v.toLowerCase() !== "false";
}

function repoRoot(): string {
  // dist/main → apps/desktop → apps → repo
  return path.resolve(__dirname, "..", "..", "..", "..");
}

function resolveSidecarDir(): string | null {
  const packaged = path.join(process.resourcesPath || "", "stt-sidecar");
  if (app.isPackaged && fs.existsSync(path.join(packaged, "server.py"))) {
    return packaged;
  }
  const dev = path.join(repoRoot(), "apps", "desktop", "stt-sidecar");
  if (fs.existsSync(path.join(dev, "server.py"))) return dev;
  return null;
}

/** Prefer Python 3.12/3.11 — faster-whisper needs onnxruntime wheels. */
function resolvePython(): { exe: string; prefixArgs: string[] } | null {
  const fromEnv = process.env.CLINICAL_OS_STT_PYTHON;
  if (fromEnv && fs.existsSync(fromEnv)) {
    return { exe: fromEnv, prefixArgs: [] };
  }
  if (process.platform === "win32") {
    // `py -3.12` / `py -3.11` — avoid default 3.13+ until onnxruntime ships wheels.
    return { exe: "py", prefixArgs: ["-3.12"] };
  }
  return { exe: "python3", prefixArgs: [] };
}

function httpJson<T>(
  method: string,
  urlPath: string,
  body?: unknown,
  timeoutMs = 15_000
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const base = sttBaseUrl();
  const u = new URL(urlPath, `${base}/`);
  const payload = body == null ? null : Buffer.from(JSON.stringify(body), "utf8");

  return new Promise((resolve) => {
    const req = http.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method,
        headers: {
          "Content-Type": "application/json",
          ...(payload ? { "Content-Length": String(payload.length) } : {}),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          let data: T | null = null;
          try {
            data = raw ? (JSON.parse(raw) as T) : null;
          } catch {
            data = null;
          }
          resolve({
            ok: (res.statusCode || 500) < 400,
            status: res.statusCode || 0,
            data,
          });
        });
      }
    );
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, status: 0, data: null, error: "Local STT timed out" });
    });
    req.on("error", (err) => {
      resolve({
        ok: false,
        status: 0,
        data: null,
        error: err.message || "Local STT unreachable",
      });
    });
    if (payload) req.write(payload);
    req.end();
  });
}

export async function localSttHealthy(): Promise<boolean> {
  if (sttDisabled()) return false;
  const res = await httpJson<{ ok?: boolean }>("GET", "/health", undefined, 2_000);
  return !!(res.ok && res.data && (res.data as { ok?: boolean }).ok);
}

async function spawnSidecar(): Promise<boolean> {
  if (sttDisabled() || !autostartEnabled()) return false;
  const dir = resolveSidecarDir();
  const py = resolvePython();
  if (!dir || !py) return false;

  if (sidecarProc && !sidecarProc.killed) {
    return localSttHealthy();
  }

  try {
    const serverPy = path.join(dir, "server.py");
    // Try 3.12 then 3.11 then bare on Windows py launcher.
    const attempts: string[][] =
      process.platform === "win32" && py.exe === "py"
        ? [
            [...py.prefixArgs, serverPy],
            ["-3.11", serverPy],
            ["-3.10", serverPy],
            [serverPy],
          ]
        : [[...py.prefixArgs, serverPy]];
    const pyArgs = attempts[0];
    sidecarProc = spawn(py.exe, pyArgs, {
      cwd: dir,
      windowsHide: true,
      stdio: "ignore",
      detached: false,
      env: {
        ...process.env,
        CLINICAL_OS_STT_HOST: "127.0.0.1",
        CLINICAL_OS_STT_PORT: String(
          process.env.CLINICAL_OS_STT_PORT || new URL(sttBaseUrl()).port || "8765"
        ),
        CLINICAL_OS_STT_MODEL: process.env.CLINICAL_OS_STT_MODEL || "small",
      },
    });
    sidecarProc.on("exit", () => {
      sidecarProc = null;
    });
    sidecarProc.unref?.();
  } catch {
    sidecarProc = null;
    return false;
  }

  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await localSttHealthy()) {
      // Warm model in background (first download can take minutes).
      void httpJson("POST", "/warmup", {}, 600_000);
      return true;
    }
  }
  return false;
}

/** Ensure sidecar is up (spawn once if needed). Safe to call on app boot. */
export async function ensureLocalStt(): Promise<boolean> {
  if (sttDisabled()) return false;
  if (await localSttHealthy()) return true;
  if (!autostartEnabled()) return false;
  if (!starting) {
    starting = spawnSidecar().finally(() => {
      starting = null;
    });
  }
  return starting;
}

function mapLangHint(lang?: string): string {
  const v = String(lang || "auto").toLowerCase();
  if (v.startsWith("bn")) return "bn";
  if (v === "auto" || v === "both" || !v) return "auto";
  return "en";
}

/**
 * One-shot local dictation: record continuous audio for `seconds`, then Whisper.
 */
export async function dictateOnceLocal(opts?: {
  lang?: string;
  seconds?: number;
}): Promise<LocalDictateResult> {
  if (sttDisabled()) {
    return {
      ok: false,
      transcript: "",
      engine: "faster-whisper",
      attempted: false,
      error: "Local STT disabled",
    };
  }

  const up = (await localSttHealthy()) || (await ensureLocalStt());
  if (!up) {
    return {
      ok: false,
      transcript: "",
      engine: "faster-whisper",
      attempted: false,
      error: "Local STT sidecar not running",
    };
  }

  const seconds = Math.max(3, Math.min(45, Math.floor(opts?.seconds ?? 14)));
  const lang = mapLangHint(opts?.lang);
  // Allow record + first-run model time
  const timeoutMs = (seconds + 90) * 1000;

  const res = await httpJson<{
    ok?: boolean;
    transcript?: string;
    error?: string;
  }>("POST", "/dictate", { lang, seconds }, timeoutMs);

  if (!res.ok || !res.data) {
    return {
      ok: false,
      transcript: "",
      engine: "faster-whisper",
      attempted: true,
      error: res.error || "Local STT request failed",
    };
  }

  const transcript = String(res.data.transcript || "").trim();
  if (res.data.ok && transcript) {
    return {
      ok: true,
      transcript,
      engine: "faster-whisper",
      attempted: true,
    };
  }

  return {
    ok: false,
    transcript: "",
    engine: "faster-whisper",
    attempted: true,
    error: res.data.error || "No speech heard",
  };
}
