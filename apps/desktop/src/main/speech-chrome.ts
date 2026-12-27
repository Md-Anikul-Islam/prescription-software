/**
 * Chrome / Edge Web Speech helper for desktop dictation.
 *
 * Electron Chromium cannot use Google cloud STT (Web Speech → "network").
 * Real Chrome/Edge can — same engine as the assistant web panel.
 * Headless Chrome is not suitable (mic + cloud STT); we launch a tiny headed
 * --app window, auto-grant mic UI, collect one utterance, then quit.
 */
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { app } from "electron";

export type ChromeDictateResult = {
  ok: boolean;
  transcript: string;
  error?: string;
  engine: "chrome-web-speech" | "edge-web-speech";
  /** False when no Chrome/Edge binary was found (caller may fall back to SAPI). */
  attempted: boolean;
};

function resolveChromium(): { exe: string; engine: ChromeDictateResult["engine"] } | null {
  const local = process.env.LOCALAPPDATA || "";
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const ordered: Array<{ exe: string; engine: ChromeDictateResult["engine"] }> = [];
  if (process.env.CLINICAL_OS_CHROME) {
    ordered.push({ exe: process.env.CLINICAL_OS_CHROME, engine: "chrome-web-speech" });
  }
  ordered.push(
    { exe: path.join(pf, "Google", "Chrome", "Application", "chrome.exe"), engine: "chrome-web-speech" },
    { exe: path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"), engine: "chrome-web-speech" },
    { exe: path.join(local, "Google", "Chrome", "Application", "chrome.exe"), engine: "chrome-web-speech" },
    { exe: path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"), engine: "edge-web-speech" },
    { exe: path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"), engine: "edge-web-speech" }
  );
  for (const row of ordered) {
    try {
      if (row.exe && fs.existsSync(row.exe)) return row;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function speechPageHtml(lang: string, seconds: number): string {
  const safeLang = JSON.stringify(lang || "en-US");
  const secs = Math.max(4, Math.min(20, Math.floor(seconds)));
  const isBn = String(lang || "")
    .toLowerCase()
    .startsWith("bn");
  const headline = isBn
    ? "<strong>শুনছি…</strong> স্পষ্ট বাংলায় বলুন"
    : "<strong>Listening…</strong> speak clearly";
  const starting = isBn ? "মাইক চালু হচ্ছে (Chrome/Edge)" : "Starting mic (Chrome/Edge)";
  return `<!DOCTYPE html>
<html lang="${isBn ? "bn" : "en"}">
<head>
  <meta charset="utf-8" />
  <title>Clinical OS dictation</title>
  <style>
    html, body { margin: 0; height: 100%; font: 14px/1.35 system-ui, sans-serif; background: #0f1c18; color: #e8efeb; }
    main { display: grid; place-items: center; height: 100%; padding: 16px; text-align: center; }
    strong { color: #7dcea0; }
  </style>
</head>
<body>
  <main>
    <div>
      <div>${headline}</div>
      <div id="status" style="opacity:.75;margin-top:8px;font-size:12px">${starting}</div>
    </div>
  </main>
  <script>
    const lang = ${safeLang};
    const seconds = ${secs};
    const status = document.getElementById('status');
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let done = false;
    function finish(payload) {
      if (done) return;
      done = true;
      status.textContent = payload.ok ? 'Captured — returning…' : (payload.error || 'No speech');
      fetch('/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => {});
      setTimeout(() => { try { window.close(); } catch (_) {} }, 250);
    }
    if (!SR) {
      finish({ ok: false, transcript: '', error: 'Web Speech missing in this browser' });
    } else {
      const rec = new SR();
      rec.lang = lang;
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 5;
      let best = '';
      let bestConf = 0;
      rec.onresult = (ev) => {
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const row = ev.results[i];
          const alt = row[0];
          if (!alt) continue;
          const t = String(alt.transcript || '').trim();
          const c = typeof alt.confidence === 'number' ? alt.confidence : 0.7;
          if (t && (row.isFinal || c >= bestConf)) {
            best = t;
            bestConf = c;
          }
          if (row.isFinal && best) {
            try { rec.stop(); } catch (_) {}
            finish({ ok: true, transcript: best, confidence: bestConf });
            return;
          }
        }
        if (best) status.textContent = best;
      };
      rec.onerror = (ev) => {
        const code = String(ev.error || '');
        if (code === 'aborted' || code === 'no-speech') {
          if (best) finish({ ok: true, transcript: best, confidence: bestConf });
          else finish({ ok: false, transcript: '', error: code === 'no-speech' ? 'No speech heard' : 'Dictation aborted' });
          return;
        }
        const friendly = {
          'network': 'Chrome/Edge speech needs an internet connection — check your network and try again',
          'not-allowed': 'Microphone permission blocked — allow mic in Windows Privacy → Microphone',
          'service-not-allowed': 'Microphone permission blocked — allow mic in Windows Privacy → Microphone',
          'audio-capture': 'Microphone unavailable — check that a microphone is connected',
        };
        finish({ ok: false, transcript: '', error: friendly[code] || ('Speech error: ' + code) });
      };
      rec.onend = () => {
        if (!done) {
          if (best) finish({ ok: true, transcript: best, confidence: bestConf });
          else finish({ ok: false, transcript: '', error: 'No speech heard' });
        }
      };
      try {
        rec.start();
        status.textContent = 'Mic on — speak now';
      } catch (e) {
        finish({ ok: false, transcript: '', error: String(e && e.message || e) });
      }
      setTimeout(() => {
        try { rec.stop(); } catch (_) {}
      }, seconds * 1000);
      // A second Mic click in Clinical OS ends this capture and keeps what was heard.
      const poll = setInterval(() => {
        if (done) { clearInterval(poll); return; }
        fetch('/stop').then((r) => r.json()).then((s) => {
          if (s && s.stop && !done) {
            clearInterval(poll);
            try { rec.stop(); } catch (_) {}
            setTimeout(() => {
              if (best) finish({ ok: true, transcript: best, confidence: bestConf });
              else finish({ ok: false, transcript: '', error: 'Dictation stopped' });
            }, 1500);
          }
        }).catch(() => {});
      }, 200);
    }
  </script>
</body>
</html>`;
}

let requestStop: (() => void) | null = null;

export function stopChromeDictate(): void {
  requestStop?.();
}

export function dictateOnceChrome(opts?: {
  lang?: string;
  seconds?: number;
}): Promise<ChromeDictateResult> {
  if (process.platform !== "win32") {
    return Promise.resolve({
      ok: false,
      transcript: "",
      engine: "chrome-web-speech",
      attempted: false,
      error: "Chrome speech helper is Windows-oriented in this build",
    });
  }

  const browser = resolveChromium();
  if (!browser) {
    return Promise.resolve({
      ok: false,
      transcript: "",
      engine: "chrome-web-speech",
      attempted: false,
      error: "Chrome or Edge not found",
    });
  }

  // Short max — page stops on first final result; leftover was dead wait.
  const seconds = Math.max(4, Math.min(10, Math.floor(opts?.seconds ?? 6)));
  // Dual EN+BN engines break capture — one recognizer only. "auto" → en-US
  // (caller / UI can pass bn-BD when Bangla is needed).
  const rawLang = String(opts?.lang || "en-US");
  const lang =
    !rawLang || rawLang === "auto" || rawLang === "both"
      ? "en-US"
      : rawLang.toLowerCase().startsWith("bn")
        ? "bn-BD"
        : "en-US";
  // Persistent profile — second Mic is much faster than a fresh tmp profile each time.
  let profileDir: string;
  try {
    profileDir = path.join(app.getPath("userData"), "clinical-os-speech-profile");
  } catch {
    profileDir = path.join(os.tmpdir(), "clinical-os-speech-profile");
  }

  return new Promise((resolve) => {
    let settled = false;
    let child: ChildProcess | null = null;
    let server: http.Server | null = null;
    let stopAsked = false;
    let timeout: NodeJS.Timeout | null = null;
    let pageLoaded = false;

    const stopThis = () => {
      stopAsked = true;
      if (!pageLoaded) {
        finish({ ok: false, transcript: "", engine: browser.engine, attempted: true, error: "Dictation stopped" });
      }
    };
    requestStop = stopThis;

    const finish = (result: ChromeDictateResult) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      if (requestStop === stopThis) requestStop = null;
      try {
        child?.kill();
      } catch {
        /* ignore */
      }
      try {
        server?.close();
      } catch {
        /* ignore */
      }
      resolve(result);
    };

    server = http.createServer((req, res) => {
      if (req.method === "GET" && (req.url === "/" || req.url?.startsWith("/?"))) {
        pageLoaded = true;
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(speechPageHtml(lang, seconds));
        return;
      }
      if (req.method === "GET" && req.url === "/stop") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ stop: stopAsked }));
        return;
      }
      if (req.method === "POST" && req.url === "/result") {
        const chunks: Buffer[] = [];
        let size = 0;
        req.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size > 50_000) req.destroy();
        });
        req.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end('{"ok":true}');
          try {
            const parsed = JSON.parse(body) as {
              ok?: boolean;
              transcript?: string;
              error?: string;
            };
            const transcript = String(parsed.transcript || "").trim();
            if (parsed.ok && transcript) {
              finish({
                ok: true,
                transcript,
                engine: browser.engine,
                attempted: true,
              });
            } else {
              finish({
                ok: false,
                transcript: "",
                engine: browser.engine,
                attempted: true,
                error: parsed.error || "No speech heard — click Mic and speak again",
              });
            }
          } catch {
            finish({
              ok: false,
              transcript: "",
              engine: browser.engine,
              attempted: true,
              error: "Dictation helper returned invalid data",
            });
          }
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    server.listen(0, "127.0.0.1", () => {
      const addr = server?.address();
      if (!addr || typeof addr === "string") {
        finish({
          ok: false,
          transcript: "",
          engine: browser.engine,
          attempted: true,
          error: "Could not start dictation helper server",
        });
        return;
      }
      const url = `http://127.0.0.1:${addr.port}/`;
      try {
        fs.mkdirSync(profileDir, { recursive: true });
      } catch {
        /* ignore */
      }

      child = spawn(
        browser.exe,
        [
          `--user-data-dir=${profileDir}`,
          "--no-first-run",
          "--no-default-browser-check",
          "--disable-extensions",
          "--disable-sync",
          "--autoplay-policy=no-user-gesture-required",
          // Auto-accept mic permission prompt (still uses the real default microphone).
          "--use-fake-ui-for-media-stream",
          "--window-size=420,160",
          `--app=${url}`,
        ],
        {
          windowsHide: false,
          stdio: "ignore",
          env: {
            ...process.env,
            Path: [
              path.join(process.env.SystemRoot || "C:\\Windows", "System32"),
              process.env.Path || process.env.PATH || "",
            ].join(";"),
          },
        }
      );

      child.on("error", (err) => {
        finish({
          ok: false,
          transcript: "",
          engine: browser.engine,
          attempted: true,
          error: err.message || "Failed to launch Chrome/Edge for dictation",
        });
      });

      timeout = setTimeout(() => {
        finish({
          ok: false,
          transcript: "",
          engine: browser.engine,
          attempted: true,
          error: "Dictation timed out — click Mic and speak again",
        });
      }, (seconds + 8) * 1000);
    });

    server.on("error", (err) => {
      finish({
        ok: false,
        transcript: "",
        engine: browser.engine,
        attempted: true,
        error: err.message || "Dictation helper server failed",
      });
    });
  });
}
