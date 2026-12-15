/**
 * Local LLM assistant layer via Ollama + qwen3:4b-instruct.
 * First desktop run: ensure Ollama is installed, serve is up, model is pulled.
 * Not used by the browser web app — desktop only.
 */
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { app } from "electron";
import { resolveBundledOllama, resolveOllamaModelsDir } from "./runtime-paths";

const DEFAULT_MODEL = "qwen3:4b-instruct";
const OLLAMA_HOST = "http://127.0.0.1:11434";
const PORTABLE_ZIP_URL =
  "https://github.com/ollama/ollama/releases/download/v0.40.22/ollama-windows-amd64.zip";

export type LocalLlmStatus = {
  enabled: boolean;
  phase:
    | "idle"
    | "checking"
    | "installing-ollama"
    | "starting"
    | "pulling-model"
    | "ready"
    | "error";
  model: string;
  ready: boolean;
  message: string;
  error?: string;
};

let status: LocalLlmStatus = {
  enabled: true,
  phase: "idle",
  model: process.env.CLINICAL_OS_LLM_MODEL || DEFAULT_MODEL,
  ready: false,
  message: "Local LLM not started",
};

let ensuring: Promise<boolean> | null = null;
let serveProc: ChildProcess | null = null;

function llmDisabled(): boolean {
  return String(process.env.CLINICAL_OS_LLM_DISABLE || "").trim() === "1";
}

function modelName(): string {
  return String(process.env.CLINICAL_OS_LLM_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

function vendorDir(): string {
  const dir = path.join(app.getPath("userData"), "clinical-os", "ollama");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function markerPath(name: string): string {
  return path.join(vendorDir(), name);
}

function setStatus(partial: Partial<LocalLlmStatus>): void {
  status = { ...status, ...partial, model: modelName() };
}

export function getLocalLlmStatus(): LocalLlmStatus {
  return { ...status, model: modelName(), enabled: !llmDisabled() };
}

function findOllamaExe(): string | null {
  const fromEnv = process.env.CLINICAL_OS_OLLAMA;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;

  const bundled = resolveBundledOllama();
  if (bundled) return bundled;

  // App-managed portable copy under userData (downloaded once if package omitted models).
  const portable = path.join(vendorDir(), "portable", "ollama.exe");
  if (fs.existsSync(portable)) return portable;

  return null;
}

function httpJson<T>(
  method: string,
  urlStr: string,
  body?: unknown,
  timeoutMs = 30_000
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const u = new URL(urlStr);
  const payload = body == null ? null : Buffer.from(JSON.stringify(body), "utf8");
  const lib = u.protocol === "https:" ? https : http;

  return new Promise((resolve) => {
    const req = lib.request(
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
      resolve({ ok: false, status: 0, data: null, error: "Ollama timed out" });
    });
    req.on("error", (err) => {
      resolve({ ok: false, status: 0, data: null, error: err.message });
    });
    if (payload) req.write(payload);
    req.end();
  });
}

async function ollamaTags(): Promise<string[]> {
  const res = await httpJson<{ models?: Array<{ name?: string }> }>(
    "GET",
    `${OLLAMA_HOST}/api/tags`,
    undefined,
    3_000
  );
  if (!res.ok || !res.data?.models) return [];
  return res.data.models.map((m) => String(m.name || "")).filter(Boolean);
}

function modelPresent(tags: string[], want: string): boolean {
  const w = want.toLowerCase();
  const wBase = w.split(":")[0];
  return tags.some((t) => {
    const n = t.toLowerCase();
    if (n === w) return true;
    if (n.startsWith(`${w}`)) return true;
    const nBase = n.split(":")[0];
    return nBase === wBase && (n.includes("4b") || w.includes("4b"));
  });
}

function downloadFile(url: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https
      .get(url, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          file.close();
          fs.unlink(dest, () => undefined);
          downloadFile(res.headers.location, dest).then(resolve, reject);
          return;
        }
        if ((res.statusCode || 500) >= 400) {
          reject(new Error(`Download failed HTTP ${res.statusCode}`));
          return;
        }
        res.pipe(file);
        file.on("finish", () => file.close(() => resolve()));
      })
      .on("error", (err) => {
        try {
          fs.unlinkSync(dest);
        } catch {
          /* ignore */
        }
        reject(err);
      });
  });
}

async function installOllamaIfNeeded(): Promise<string | null> {
  let exe = findOllamaExe();
  if (exe) return exe;

  setStatus({
    phase: "installing-ollama",
    ready: false,
    message: "Downloading portable Ollama into app data…",
  });
  const zipPath = path.join(vendorDir(), "ollama-windows-amd64.zip");
  const extractDir = path.join(vendorDir(), "portable");
  try {
    if (!fs.existsSync(zipPath) || fs.statSync(zipPath).size < 50_000_000) {
      await downloadFile(PORTABLE_ZIP_URL, zipPath);
    }
    fs.mkdirSync(extractDir, { recursive: true });
    // Prefer PowerShell Expand-Archive (no extra deps).
    await new Promise<void>((resolve, reject) => {
      const ps = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
        ],
        { windowsHide: true, stdio: "ignore" }
      );
      ps.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`expand exit ${code}`))));
      ps.on("error", reject);
    });
    // Flatten one nested folder if present.
    if (!fs.existsSync(path.join(extractDir, "ollama.exe"))) {
      const nested = fs.readdirSync(extractDir, { withFileTypes: true }).find((d) => d.isDirectory());
      if (nested) {
        const nestPath = path.join(extractDir, nested.name);
        for (const name of fs.readdirSync(nestPath)) {
          fs.renameSync(path.join(nestPath, name), path.join(extractDir, name));
        }
      }
    }
    exe = findOllamaExe();
    if (exe) return exe;
  } catch (ex) {
    const msg = ex instanceof Error ? ex.message : String(ex);
    setStatus({
      phase: "error",
      ready: false,
      message: "Portable Ollama setup failed — rebuild with scripts/prepare-desktop-runtime.ps1",
      error: msg,
    });
    return null;
  }
  setStatus({
    phase: "error",
    ready: false,
    message: "ollama.exe missing after portable extract",
  });
  return null;
}

async function ensureServe(exe: string): Promise<boolean> {
  const tags = await ollamaTags();
  if (tags.length || (await httpJson("GET", `${OLLAMA_HOST}/api/tags`, undefined, 2_000)).ok) {
    return true;
  }
  setStatus({ phase: "starting", ready: false, message: "Starting bundled Ollama…" });
  const modelsDir = resolveOllamaModelsDir();
  try {
    serveProc = spawn(exe, ["serve"], {
      windowsHide: true,
      stdio: "ignore",
      detached: true,
      env: {
        ...process.env,
        OLLAMA_MODELS: modelsDir,
        OLLAMA_HOST: "127.0.0.1:11434",
      },
      cwd: path.dirname(exe),
    });
    serveProc.unref();
  } catch (ex) {
    console.warn("[llm] ollama serve spawn failed", ex);
  }
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if ((await httpJson("GET", `${OLLAMA_HOST}/api/tags`, undefined, 2_000)).ok) return true;
  }
  return false;
}

async function ensureModel(exe: string): Promise<boolean> {
  const want = modelName();
  let tags = await ollamaTags();
  if (modelPresent(tags, want)) {
    fs.writeFileSync(
      markerPath("model-ready.json"),
      JSON.stringify({ model: want, at: new Date().toISOString() }),
      "utf8"
    );
    return true;
  }
  setStatus({
    phase: "pulling-model",
    ready: false,
    message: `Downloading ${want} (one-time, ~2.5 GB)…`,
  });
  try {
    const modelsDir = resolveOllamaModelsDir();
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(exe, ["pull", want], {
        windowsHide: true,
        stdio: "ignore",
        env: {
          ...process.env,
          OLLAMA_MODELS: modelsDir,
          OLLAMA_HOST: "127.0.0.1:11434",
        },
        cwd: path.dirname(exe),
      });
      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {
          /* ignore */
        }
        reject(new Error("ollama pull timed out"));
      }, 45 * 60_000);
      proc.on("exit", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`ollama pull exit ${code}`));
      });
      proc.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  } catch (ex) {
    const msg = ex instanceof Error ? ex.message : String(ex);
    setStatus({
      phase: "error",
      ready: false,
      message: "Model download failed",
      error: msg,
    });
    return false;
  }
  tags = await ollamaTags();
  if (!modelPresent(tags, want)) {
    setStatus({
      phase: "error",
      ready: false,
      message: "Model pull finished but model not listed",
    });
    return false;
  }
  fs.writeFileSync(
    markerPath("model-ready.json"),
    JSON.stringify({ model: want, at: new Date().toISOString() }),
    "utf8"
  );
  return true;
}

/** Install Ollama + pull model once. Safe to call on app boot. */
export async function ensureLocalLlm(): Promise<boolean> {
  if (llmDisabled()) {
    setStatus({
      enabled: false,
      phase: "idle",
      ready: false,
      message: "Local LLM disabled",
    });
    return false;
  }
  if (ensuring) return ensuring;
  ensuring = (async () => {
    setStatus({ phase: "checking", ready: false, message: "Checking local LLM…" });
    const exe = await installOllamaIfNeeded();
    if (!exe) return false;
    if (!(await ensureServe(exe))) {
      setStatus({
        phase: "error",
        ready: false,
        message: "Could not reach Ollama on 127.0.0.1:11434",
      });
      return false;
    }
    if (!(await ensureModel(exe))) return false;
    setStatus({
      phase: "ready",
      ready: true,
      message: `Local LLM ready (${modelName()})`,
      error: undefined,
    });
    console.info(`[llm] ready model=${modelName()}`);
    return true;
  })().finally(() => {
    ensuring = null;
  });
  return ensuring;
}

export async function localLlmAsk(opts: {
  system?: string;
  user: string;
  temperature?: number;
  numPredict?: number;
}): Promise<{ ok: boolean; text: string; error?: string; engine: string }> {
  if (llmDisabled()) {
    return { ok: false, text: "", error: "Local LLM disabled", engine: "ollama" };
  }
  if (!status.ready) {
    const ok = await ensureLocalLlm();
    if (!ok) {
      return {
        ok: false,
        text: "",
        error: status.error || status.message || "Local LLM not ready",
        engine: "ollama",
      };
    }
  }

  const system =
    opts.system ||
    "You are Clinical OS desktop support. Explain product issues in short plain English. Never invent drug doses or medical diagnosis. Prefer cause → what to try next.";

  const res = await httpJson<{
    message?: { content?: string };
    error?: string;
  }>(
    "POST",
    `${OLLAMA_HOST}/api/chat`,
    {
      model: modelName(),
      stream: false,
      messages: [
        { role: "system", content: system },
        { role: "user", content: String(opts.user || "").slice(0, 6000) },
      ],
      options: {
        temperature: opts.temperature ?? 0.2,
        num_predict: opts.numPredict ?? 220,
      },
    },
    180_000
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      text: "",
      error: res.error || "Ollama chat failed",
      engine: "ollama",
    };
  }
  const text = String(res.data.message?.content || "").trim();
  if (!text) {
    return { ok: false, text: "", error: "Empty LLM response", engine: "ollama" };
  }
  return { ok: true, text, engine: `ollama:${modelName()}` };
}
