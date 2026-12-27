import { BrowserWindow, dialog, Notification, net, powerMonitor } from "electron";
import { autoUpdater, type UpdateInfo } from "electron-updater";
import { app } from "electron";
import { resolveUpdateFeedUrl } from "./resolve-api-base";

export type UpdateState = {
  status:
    | "idle"
    | "checking"
    | "available"
    | "not-available"
    | "downloading"
    | "downloaded"
    | "error"
    | "disabled";
  message: string;
  version?: string;
  progress?: number;
};

/** Default: re-check every hour while the app stays open (clinic day). */
const DEFAULT_INTERVAL_MS = 60 * 60 * 1000;
const BOOT_DELAY_MS = 8_000;

let state: UpdateState = {
  status: "idle",
  message: "Auto-update idle",
};

let getWindow: (() => BrowserWindow | null) | null = null;
let activeFeedUrl = "";
let checkInFlight = false;
let intervalHandle: ReturnType<typeof setInterval> | null = null;
let bootTimer: ReturnType<typeof setTimeout> | null = null;
let resumeTimer: ReturnType<typeof setTimeout> | null = null;
let readyNotifiedVersion: string | null = null;
let started = false;

export function getUpdateState(): UpdateState {
  return { ...state };
}

function setState(next: Partial<UpdateState>) {
  state = { ...state, ...next };
}

function pollIntervalMs(): number {
  const raw = Number(process.env.CLINICAL_OS_UPDATE_INTERVAL_MS || "");
  if (Number.isFinite(raw) && raw >= 60_000) return raw;
  return DEFAULT_INTERVAL_MS;
}

function notifyUser(
  title: string,
  body: string,
  opts?: { onClick?: () => void }
): void {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body });
    if (opts?.onClick) {
      n.on("click", () => {
        try {
          opts.onClick?.();
        } catch {
          /* ignore */
        }
      });
    }
    n.show();
  } catch {
    /* ignore */
  }
}

function applyFeedUrl(): string {
  const feed = resolveUpdateFeedUrl();
  activeFeedUrl = feed;
  autoUpdater.setFeedURL({ provider: "generic", url: feed });
  return feed;
}

function isOnline(): boolean {
  try {
    return net.isOnline();
  } catch {
    return true;
  }
}

/** Busy / terminal-in-progress states where another quiet poll must not run. */
export function shouldSkipQuietCheck(
  status: UpdateState["status"],
  inFlight: boolean
): boolean {
  return (
    inFlight ||
    status === "disabled" ||
    status === "checking" ||
    status === "available" ||
    status === "downloading" ||
    status === "downloaded"
  );
}

/** Offline quiet polls must not wipe an in-progress download / ready update. */
export function shouldPreserveStatusWhenOffline(
  status: UpdateState["status"]
): boolean {
  return (
    status === "available" ||
    status === "downloading" ||
    status === "downloaded" ||
    status === "checking"
  );
}

function installUpdateNow(): void {
  try {
    // isSilent=true, isForceRunAfter=true — install without the setup wizard and restart into the new build.
    autoUpdater.quitAndInstall(true, true);
  } catch {
    autoUpdater.quitAndInstall();
  }
}

function clearTimers(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
  if (bootTimer) {
    clearTimeout(bootTimer);
    bootTimer = null;
  }
  if (resumeTimer) {
    clearTimeout(resumeTimer);
    resumeTimer = null;
  }
}

/** Wire electron-updater. No-op in unpackaged/dev unless CLINICAL_OS_UPDATE_FORCE=1. */
export function initAutoUpdater(getter: () => BrowserWindow | null): void {
  getWindow = getter;

  // boot() can run again on macOS activate — never double-register listeners/timers.
  if (started) return;
  started = true;

  const force = process.env.CLINICAL_OS_UPDATE_FORCE === "1";
  if (!app.isPackaged && !force) {
    setState({ status: "disabled", message: "Auto-update only runs in packaged builds" });
    return;
  }

  applyFeedUrl();

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => {
    setState({ status: "checking", message: "Checking for updates…" });
  });

  autoUpdater.on("update-available", (info: UpdateInfo) => {
    setState({
      status: "available",
      message: `Update ${info.version} available — downloading…`,
      version: info.version,
    });
    notifyUser(
      "Clinical OS update",
      `Version ${info.version} is downloading in the background.`
    );
  });

  autoUpdater.on("update-not-available", () => {
    setState({ status: "not-available", message: "You are on the latest version" });
  });

  autoUpdater.on("download-progress", (p) => {
    setState({
      status: "downloading",
      message: `Downloading update… ${Math.round(p.percent)}%`,
      progress: p.percent,
    });
  });

  autoUpdater.on("update-downloaded", (info: UpdateInfo) => {
    setState({
      status: "downloaded",
      message: `Update ${info.version} ready — will install on quit (or click this notification)`,
      version: info.version,
      progress: 100,
    });

    // Quiet path: no blocking dialog. Install on quit; optional one-click restart via toast.
    if (readyNotifiedVersion !== info.version) {
      readyNotifiedVersion = info.version;
      notifyUser(
        "Update ready",
        `Clinical OS ${info.version} will install when you quit. Click to restart now.`,
        { onClick: () => installUpdateNow() }
      );
    }
  });

  autoUpdater.on("error", (err) => {
    setState({
      status: "error",
      message: err?.message || String(err),
    });
  });

  // Quiet check shortly after boot, then on an interval while the clinic day runs.
  bootTimer = setTimeout(() => {
    bootTimer = null;
    void checkForUpdates(false);
  }, BOOT_DELAY_MS);

  const every = pollIntervalMs();
  intervalHandle = setInterval(() => {
    void checkForUpdates(false);
  }, every);

  try {
    powerMonitor.on("resume", () => {
      if (resumeTimer) clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        void checkForUpdates(false);
      }, 5_000);
    });
  } catch {
    /* older Electron */
  }

  app.on("before-quit", () => {
    clearTimers();
  });
}

export async function checkForUpdates(interactive: boolean): Promise<UpdateState> {
  if (state.status === "disabled") {
    if (interactive) {
      const win = getWindow?.() || undefined;
      await dialog.showMessageBox(win as BrowserWindow, {
        type: "info",
        title: "Updates",
        message: "Auto-update is disabled in development builds.",
        detail:
          "Package a release (`npm run dist:win`), publish with scripts/publish-desktop-update.ps1, then install the .exe. Dev shells never auto-update.",
      });
    }
    return getUpdateState();
  }

  // Manual Help → Check for updates: if already downloaded, install now.
  if (interactive && state.status === "downloaded") {
    installUpdateNow();
    return getUpdateState();
  }

  if (!interactive) {
    if (!isOnline()) {
      if (!shouldPreserveStatusWhenOffline(state.status)) {
        setState({
          status: "idle",
          message: "Offline — will check for updates when back online",
        });
      }
      return getUpdateState();
    }
    if (shouldSkipQuietCheck(state.status, checkInFlight)) {
      return getUpdateState();
    }
  } else if (checkInFlight) {
    // Avoid overlapping autoUpdater.checkForUpdates() calls.
    const win = getWindow?.() || undefined;
    await dialog.showMessageBox(win as BrowserWindow, {
      type: "info",
      title: "Updates",
      message: "An update check is already running.",
      detail: state.message,
    });
    return getUpdateState();
  }

  checkInFlight = true;
  try {
    applyFeedUrl();
    setState({ status: "checking", message: "Checking for updates…" });
    const result = await autoUpdater.checkForUpdates();
    if (interactive && state.status === "not-available") {
      const win = getWindow?.() || undefined;
      await dialog.showMessageBox(win as BrowserWindow, {
        type: "info",
        title: "Updates",
        message: "You are on the latest version.",
        detail: `Feed: ${activeFeedUrl}`,
      });
    } else if (interactive && state.status === "downloaded") {
      installUpdateNow();
    } else if (
      interactive &&
      !result?.updateInfo &&
      state.status !== "available" &&
      state.status !== "downloading" &&
      state.status !== "downloaded"
    ) {
      // check resolved with no package and no definitive event — still tell the user.
      const win = getWindow?.() || undefined;
      await dialog.showMessageBox(win as BrowserWindow, {
        type: "info",
        title: "Updates",
        message: state.message || "Update check finished.",
        detail: `Feed: ${activeFeedUrl}`,
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    setState({ status: "error", message });
    if (interactive) {
      const win = getWindow?.() || undefined;
      await dialog.showMessageBox(win as BrowserWindow, {
        type: "error",
        title: "Update check failed",
        message,
        detail: feedHint(),
      });
    }
  } finally {
    checkInFlight = false;
  }
  return getUpdateState();
}

function feedHint() {
  const feed = activeFeedUrl || resolveUpdateFeedUrl();
  return `Feed: ${feed}\nPublish a build with scripts/publish-desktop-update.ps1 (API must serve /updates/desktop/latest.yml).`;
}
