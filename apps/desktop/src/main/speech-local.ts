/**
 * Local offline STT via faster-whisper sidecar (apps/desktop/stt-sidecar).
 * Continuous mic buffer + silence end-of-utterance — avoids Web Speech skip gaps.
 *
 * Env:
 *   CLINICAL_OS_STT_URL      default http://127.0.0.1:8765
 *   CLINICAL_OS_STT_DISABLE  set 1 to skip local engine
 *   CLINICAL_OS_STT_PYTHON   absolute path to python.exe (3.10–3.12)
 *   CLINICAL_OS_STT_AUTOSTART default 1
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { app } from "electron";
import { resolveBundledPython, resolveWhisperCacheDir } from "./runtime-paths";

export type LocalDictateResult = {
  ok: boolean;
  transcript: string;
  error?: string;
  engine: string;
  /** False when local STT is disabled / unavailable (caller should fall back). */
  attempted: boolean;
  /** True when caller should try Chrome/SAPI next. */
  fallback?: boolean;
};

type HealthPayload = {
  ok?: boolean;
  engine?: string;
  ready?: boolean;
  model_error?: string | null;
};

let sidecarProc: ChildProcess | null = null;
let starting: Promise<boolean> | null = null;
let logPath: string | null = null;
let depsPromise: Promise<boolean> | null = null;

export type LocalSttStatus = {
  enabled: boolean;
  phase: "idle" | "installing-deps" | "starting" | "warming" | "ready" | "error";
  ready: boolean;
  message: string;
  error?: string;
};

let sttStatus: LocalSttStatus = {
  enabled: true,
  phase: "idle",
  ready: false,
  message: "Local STT not started",
};

function setSttStatus(partial: Partial<LocalSttStatus>): void {
  sttStatus = { ...sttStatus, ...partial, enabled: !sttDisabled() };
}

export function getLocalSttStatus(): LocalSttStatus {
  return { ...sttStatus, enabled: !sttDisabled() };
}

const DEFAULT_STT_URL = "http://127.0.0.1:8765";
/** The sidecar moves here when another program holds 8765. */
const ALT_STT_URL = "http://127.0.0.1:18765";
let activeSttUrl = DEFAULT_STT_URL;

function sttBaseUrl(): string {
  const fromEnv = String(process.env.CLINICAL_OS_STT_URL || "").trim();
  return (fromEnv || activeSttUrl).replace(/\/$/, "");
}

function sttPort(): string {
  try {
    return new URL(sttBaseUrl()).port || "8765";
  } catch {
    return "8765";
  }
}

function sttDisabled(): boolean {
  return String(process.env.CLINICAL_OS_STT_DISABLE || "").trim() === "1";
}

function autostartEnabled(): boolean {
  const v = String(process.env.CLINICAL_OS_STT_AUTOSTART ?? "1").trim();
  return v !== "0" && v.toLowerCase() !== "false";
}

function repoRoot(): string {
  // dist/main → dist → desktop → apps → repo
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

function resolvePythonExe(): string | null {
  const fromEnv = process.env.CLINICAL_OS_STT_PYTHON;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;

  // Prefer self-contained runtime shipped with the desktop app.
  const bundled = resolveBundledPython();
  if (bundled) return bundled;

  if (process.platform === "win32") {
    for (const ver of ["-3.12", "-3.11", "-3.10"]) {
      try {
        const out = execFileSync("py", [ver, "-c", "import sys; print(sys.executable)"], {
          encoding: "utf8",
          windowsHide: true,
          timeout: 5_000,
        }).trim();
        if (out && fs.existsSync(out)) return out;
      } catch {
        /* try next */
      }
    }
    const guesses = [
      "C:\\Python312\\python.exe",
      "C:\\Python311\\python.exe",
      "C:\\Python310\\python.exe",
      path.join(process.env.LOCALAPPDATA || "", "Programs", "Python", "Python312", "python.exe"),
      path.join(process.env.LOCALAPPDATA || "", "Programs", "Python", "Python311", "python.exe"),
    ];
    for (const g of guesses) {
      if (g && fs.existsSync(g)) return g;
    }
  }

  for (const name of ["python3", "python"]) {
    try {
      const out = execFileSync(name, ["-c", "import sys; print(sys.executable)"], {
        encoding: "utf8",
        timeout: 5_000,
      }).trim();
      if (out && fs.existsSync(out)) return out;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function ensureLogPath(): string {
  if (logPath) return logPath;
  try {
    const dir = path.join(app.getPath("userData"), "clinical-os", "logs");
    fs.mkdirSync(dir, { recursive: true });
    logPath = path.join(dir, "stt-sidecar.log");
  } catch {
    logPath = path.join(process.cwd(), "stt-sidecar.log");
  }
  return logPath;
}

function sttStateDir(): string {
  const dir = path.join(app.getPath("userData"), "clinical-os", "stt");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function pythonHasSttDeps(py: string): boolean {
  try {
    execFileSync(
      py,
      ["-c", "import faster_whisper, fastapi, sounddevice, uvicorn"],
      { encoding: "utf8", windowsHide: true, timeout: 30_000, stdio: "ignore" }
    );
    return true;
  } catch {
    return false;
  }
}

/** Ensure faster-whisper stack exists (bundled runtime usually already has it). */
async function ensureSttPythonDeps(py: string, sidecarDir: string): Promise<boolean> {
  if (pythonHasSttDeps(py)) return true;

  const req = path.join(sidecarDir, "requirements.txt");
  if (!fs.existsSync(req)) return true;
  const marker = path.join(sttStateDir(), "deps-ok.json");
  const reqStat = fs.statSync(req);
  if (fs.existsSync(marker)) {
    try {
      const prev = JSON.parse(fs.readFileSync(marker, "utf8")) as { mtimeMs?: number };
      if (prev.mtimeMs === reqStat.mtimeMs && pythonHasSttDeps(py)) return true;
    } catch {
      /* reinstall */
    }
  }

  if (depsPromise) return depsPromise;
  depsPromise = (async () => {
    setSttStatus({
      phase: "installing-deps",
      ready: false,
      message: "Installing local speech engine into app runtime…",
    });
    console.info("[stt] pip installing requirements into", py);
    try {
      await new Promise<void>((resolve, reject) => {
        const proc = spawn(py, ["-m", "pip", "install", "-r", req], {
          cwd: sidecarDir,
          windowsHide: true,
          stdio: "ignore",
        });
        const timer = setTimeout(() => {
          try {
            proc.kill();
          } catch {
            /* ignore */
          }
          reject(new Error("pip install timed out"));
        }, 20 * 60_000);
        proc.on("exit", (code) => {
          clearTimeout(timer);
          if (code === 0) resolve();
          else reject(new Error(`pip install exit ${code}`));
        });
        proc.on("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
      fs.writeFileSync(
        marker,
        JSON.stringify({ mtimeMs: reqStat.mtimeMs, at: new Date().toISOString() }),
        "utf8"
      );
      return true;
    } catch (ex) {
      const msg = ex instanceof Error ? ex.message : String(ex);
      setSttStatus({
        phase: "error",
        ready: false,
        message: "Speech engine install failed — rebuild with scripts/prepare-desktop-runtime.ps1",
        error: msg,
      });
      console.warn("[stt] pip install failed", ex);
      return false;
    }
  })().finally(() => {
    depsPromise = null;
  });
  return depsPromise;
}

function httpJson<T>(
  method: string,
  urlPath: string,
  body?: unknown,
  timeoutMs = 15_000,
  base = sttBaseUrl()
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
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

async function probeHealth(base: string): Promise<HealthPayload | null> {
  const res = await httpJson<HealthPayload>("GET", "/health", undefined, 2_000, base);
  if (!res.ok || !res.data?.ok || res.data.engine !== "faster-whisper") return null;
  return res.data;
}

async function fetchHealth(): Promise<HealthPayload | null> {
  const current = sttBaseUrl();
  const here = await probeHealth(current);
  if (here || process.env.CLINICAL_OS_STT_URL) return here;
  const otherUrl = current === DEFAULT_STT_URL ? ALT_STT_URL : DEFAULT_STT_URL;
  const other = await probeHealth(otherUrl);
  activeSttUrl = other ? otherUrl : DEFAULT_STT_URL;
  return other;
}

export async function localSttHealthy(): Promise<boolean> {
  if (sttDisabled()) return false;
  return !!(await fetchHealth());
}

export async function localSttReady(): Promise<boolean> {
  const h = await fetchHealth();
  return !!(h && h.ready);
}

async function waitUntilReady(timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const h = await fetchHealth();
    if (h?.ready) return true;
    if (h && !h.ready) {
      // Kick warmup; ignore errors while model downloads.
      void httpJson("POST", "/warmup", {}, Math.max(60_000, timeoutMs));
    }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  return localSttReady();
}

async function spawnSidecar(): Promise<boolean> {
  if (sttDisabled() || !autostartEnabled()) return false;
  const dir = resolveSidecarDir();
  const py = resolvePythonExe();
  if (!dir || !py) {
    const msg = "missing bundled runtime/python or stt-sidecar";
    console.warn(`[stt] cannot autostart — ${msg}`);
    setSttStatus({
      phase: "error",
      ready: false,
      message: "Desktop runtime missing — run scripts/prepare-desktop-runtime.ps1 before packaging",
      error: msg,
    });
    return false;
  }

  if (!(await ensureSttPythonDeps(py, dir))) return false;

  if (sidecarProc && !sidecarProc.killed) {
    if (await localSttHealthy()) {
      setSttStatus({ phase: "warming", ready: false, message: "Downloading Whisper model if needed…" });
      const ready = await waitUntilReady(300_000);
      setSttStatus(
        ready
          ? { phase: "ready", ready: true, message: "Local Whisper ready" }
          : { phase: "error", ready: false, message: "Whisper model warmup timed out" }
      );
      return ready;
    }
  }

  try {
    setSttStatus({ phase: "starting", ready: false, message: "Starting local speech sidecar…" });
    const serverPy = path.join(dir, "server.py");
    const logFile = ensureLogPath();
    const out = fs.openSync(logFile, "a");
    const whisperCache = resolveWhisperCacheDir();
    sidecarProc = spawn(py, [serverPy], {
      cwd: dir,
      windowsHide: true,
      stdio: ["ignore", out, out],
      detached: false,
      env: {
        ...process.env,
        CLINICAL_OS_STT_HOST: "127.0.0.1",
        CLINICAL_OS_STT_PORT: sttPort(),
        CLINICAL_OS_STT_MODEL: process.env.CLINICAL_OS_STT_MODEL || "small",
        // Embeddable Python ignores cwd for imports; keep sidecar modules discoverable.
        PYTHONPATH: [dir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
        ...(whisperCache
          ? {
              HF_HOME: whisperCache,
              HUGGINGFACE_HUB_CACHE: path.join(whisperCache, "hub"),
              TRANSFORMERS_CACHE: path.join(whisperCache, "transformers"),
            }
          : {}),
      },
    });
    sidecarProc.on("exit", (code) => {
      console.warn(`[stt] sidecar exited code=${code}`);
      sidecarProc = null;
    });
    console.info(`[stt] spawned ${py} ${serverPy} (log: ${logFile})`);
  } catch (ex) {
    console.warn("[stt] spawn failed", ex);
    sidecarProc = null;
    setSttStatus({
      phase: "error",
      ready: false,
      message: "Could not start speech sidecar",
      error: ex instanceof Error ? ex.message : String(ex),
    });
    return false;
  }

  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 400));
    if (await localSttHealthy()) {
      setSttStatus({
        phase: "warming",
        ready: false,
        message: "Downloading Whisper model (one-time)…",
      });
      // First client run must finish model download — do not fire-and-forget.
      const ready = await waitUntilReady(300_000);
      setSttStatus(
        ready
          ? { phase: "ready", ready: true, message: "Local Whisper ready", error: undefined }
          : {
              phase: "error",
              ready: false,
              message: "Whisper model download timed out — check network and retry Mic",
            }
      );
      return ready;
    }
  }
  setSttStatus({
    phase: "error",
    ready: false,
    message: "Speech sidecar did not become healthy",
  });
  return false;
}

/** Ensure sidecar is up, deps installed, Whisper weights downloaded. */
export async function ensureLocalStt(): Promise<boolean> {
  if (sttDisabled()) {
    setSttStatus({ enabled: false, phase: "idle", ready: false, message: "Local STT disabled" });
    return false;
  }
  if (await localSttReady()) {
    setSttStatus({ phase: "ready", ready: true, message: "Local Whisper ready" });
    return true;
  }
  if (await localSttHealthy()) {
    setSttStatus({ phase: "warming", ready: false, message: "Downloading Whisper model…" });
    const ready = await waitUntilReady(300_000);
    setSttStatus(
      ready
        ? { phase: "ready", ready: true, message: "Local Whisper ready" }
        : { phase: "error", ready: false, message: "Whisper warmup timed out" }
    );
    return ready;
  }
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

/** Signal sidecar to end the current recording early (Mic click while listening). */
export async function stopLocalDictate(): Promise<void> {
  try {
    await httpJson("POST", "/dictate/stop", {}, 2_000);
  } catch {
    /* ignore */
  }
}

/** Live mic level / phase while local dictate is running. */
export async function localDictateStatus(): Promise<{
  ok: boolean;
  recording?: boolean;
  ready?: boolean;
  phase?: string;
  level?: number;
  speech?: boolean;
  elapsed_ms?: number;
  partial?: string;
}> {
  if (sttDisabled()) return { ok: false };
  const res = await httpJson<{
    ok?: boolean;
    recording?: boolean;
    ready?: boolean;
    phase?: string;
    level?: number;
    speech?: boolean;
    elapsed_ms?: number;
    partial?: string;
  }>("GET", "/dictate/status", undefined, 1_500);
  if (!res.ok || !res.data) return { ok: false };
  return { ok: true, ...res.data };
}

/**
 * One-shot local dictation: record until silence / stop / max seconds, then Whisper.
 */
export async function dictateOnceLocal(opts?: {
  lang?: string;
  seconds?: number;
  mode?: string;
}): Promise<LocalDictateResult> {
  if (sttDisabled()) {
    return {
      ok: false,
      transcript: "",
      engine: "faster-whisper",
      attempted: false,
      fallback: true,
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
      fallback: true,
      error: "Local STT sidecar not running",
    };
  }

  // First Mic after install: wait for model weights (do not steal the listen window).
  if (!(await localSttReady())) {
    const warmed = await waitUntilReady(120_000);
    if (!warmed) {
      return {
        ok: false,
        transcript: "",
        engine: "faster-whisper",
        attempted: true,
        fallback: true,
        error: "Local STT model still loading — try again in a moment, or use Chrome fallback",
      };
    }
  }

  const seconds = Math.max(3, Math.min(45, Math.floor(opts?.seconds ?? 12)));
  const lang = mapLangHint(opts?.lang);
  const modeRaw = String(opts?.mode || "auto").toLowerCase();
  // drug → medicine search: formulary hotwords, then Ollama picks the formulary name.
  const mode = ["name", "clinical", "auto", "drug"].includes(modeRaw) ? modeRaw : "auto";
  const timeoutMs = (seconds + 120) * 1000;

  const res = await httpJson<{
    ok?: boolean;
    transcript?: string;
    error?: string;
    fallback?: boolean;
    engine?: string;
  }>("POST", "/dictate", { lang, seconds, mode }, timeoutMs);

  if (!res.ok || !res.data) {
    return {
      ok: false,
      transcript: "",
      engine: "faster-whisper",
      attempted: true,
      fallback: true,
      error: res.error || "Local STT request failed",
    };
  }

  const transcript = String(res.data.transcript || "").trim();
  if (res.data.ok && transcript) {
    return {
      ok: true,
      transcript,
      engine: res.data.engine || "faster-whisper",
      attempted: true,
      fallback: false,
    };
  }

  return {
    ok: false,
    transcript: "",
    engine: "faster-whisper",
    attempted: true,
    // No-speech is a real result — don't fight the mic with Chrome immediately.
    fallback: !!res.data.fallback,
    error: res.data.error || "No speech heard",
  };
}
