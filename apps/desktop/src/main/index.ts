import { app, BrowserWindow, session, systemPreferences } from "electron";
import { registerIpcHandlers } from "./ipc";
import { initLocalDb } from "./local-db";
import { buildAppMenu } from "./menu";
import { ensureDataDirs } from "./paths";
import { ensureLocalLlm } from "./llm-local";
import { ensureLocalStt } from "./speech-local";
import { initAutoUpdater } from "./updater";
import { createMainWindow, openPanelWindow } from "./window";
import type { PanelKind } from "./paths";

app.setName("Clinical OS");
// Helps Windows Privacy → Microphone list this app (packaged builds show "Clinical OS";
// unpackaged `electron .` often still appears as "Electron").
if (process.platform === "win32") {
  app.setAppUserModelId("bd.clinicalos.desktop");
}

// Single instance — important for offline DB / sync locks later
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;

const ENTRY = process.env.CLINICAL_OS_ENTRY || "login";
const REMOTE = process.env.CLINICAL_OS_URL;

function getWindow(): BrowserWindow | null {
  return mainWindow;
}

/** Headset mic + device location (auto chamber) — grant in-app for Chromium APIs. */
function installMediaPermissions(): void {
  const allow = (permission: string) =>
    permission === "media" ||
    permission === "microphone" ||
    permission === "audioCapture" ||
    permission === "mediaKeySystem" ||
    permission === "geolocation";

  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allow(permission));
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allow(permission));
  });

  if (process.platform === "darwin") {
    void (async () => {
      try {
        if (systemPreferences.getMediaAccessStatus("microphone") !== "granted") {
          await systemPreferences.askForMediaAccess("microphone");
        }
      } catch (err) {
        console.warn("[permissions] microphone ask failed", err);
      }
    })();
  } else if (process.platform === "win32") {
    try {
      const status = systemPreferences.getMediaAccessStatus("microphone");
      if (status !== "granted") {
        console.warn(
          `[permissions] Microphone is "${status}". Windows Settings → Privacy → Microphone: enable desktop apps, then allow “Clinical OS” (installer) or “Electron” (dev npm start). Browser Mic uses Chrome/Edge in that list.`
        );
      }
    } catch {
      /* older Electron builds */
    }
  }
}

async function boot(): Promise<void> {
  ensureDataDirs();
  installMediaPermissions();
  await initLocalDb();
  registerIpcHandlers(getWindow, ENTRY);
  buildAppMenu(getWindow);

  mainWindow = createMainWindow({
    entry: ENTRY,
    remoteUrl: REMOTE,
  });

  // Selective panels: CLINICAL_OS_OPEN_PANELS=assistant,pharmacy (comma/space list).
  // Or CLINICAL_OS_OPEN_ALL=1 opens every role panel beside Doctor.
  const panelList = String(process.env.CLINICAL_OS_OPEN_PANELS || "").trim();
  if (panelList) {
    const allowed = new Set<PanelKind>(["admin", "assistant", "patient", "pharmacy", "store"]);
    for (const raw of panelList.split(/[,+\s]+/)) {
      const kind = raw.trim().toLowerCase() as PanelKind;
      if (allowed.has(kind)) void openPanelWindow(kind);
    }
  } else if (String(process.env.CLINICAL_OS_OPEN_ALL || "").trim() === "1") {
    const all: PanelKind[] = ["admin", "assistant", "patient", "pharmacy", "store"];
    for (const kind of all) void openPanelWindow(kind);
  }

  initAutoUpdater(getWindow);

  // Local AI bootstrap (desktop only): Whisper STT + Ollama/Qwen assistant.
  // First run installs deps / downloads models once into userData / Ollama store.
  void ensureLocalStt().then((ok) => {
    if (ok) console.info("[stt] local faster-whisper ready (model downloaded if needed)");
    else console.info("[stt] local sidecar not ready — Mic falls back to Chrome/Edge or Windows SAPI");
  });
  void ensureLocalLlm().then((ok) => {
    if (ok) console.info("[llm] local Ollama/Qwen ready");
    else console.info("[llm] local LLM not ready — Helper uses API wording only");
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.on("web-contents-created", (_event, contents) => {
  contents.on("preload-error", (_e, preloadPath, error) => {
    console.error("[preload-error]", preloadPath, error);
  });
});

app.whenReady().then(() => void boot());

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  // Recreate window only — avoid re-registering IPC handlers via full boot().
  if (BrowserWindow.getAllWindows().length === 0) {
    mainWindow = createMainWindow({
      entry: ENTRY,
      remoteUrl: REMOTE,
    });
    mainWindow.on("closed", () => {
      mainWindow = null;
    });
  }
});
