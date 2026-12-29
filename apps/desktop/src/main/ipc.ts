import { BrowserWindow, dialog, ipcMain, shell, app } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { IpcChannels } from "../shared/channels";
import type {
  AppInfo,
  LocalOutboxItem,
  PrintOptions,
  SavePdfOptions,
  SavePdfResult,
  SyncStatus,
} from "../shared/types";
import {
  localDbDelete,
  localDbGet,
  localDbGetOutbox,
  localDbKeyFingerprint,
  localDbSet,
  localDbSetOutbox,
} from "./local-db";
import { ensureDataDirs, resolveUiRoot } from "./paths";
import { getSessionToken, setSessionToken } from "./session-token";
import { ensureLocalLlm, getLocalLlmStatus, localLlmAsk } from "./llm-local";
import { dictateOnceDesktop, localDictateStatus, stopDesktopDictate } from "./speech";
import { getLocalSttStatus } from "./speech-local";
import { checkForUpdates, getUpdateState } from "./updater";

/** Updated by renderer sync-engine via reportSyncStatus */
let syncStatus: SyncStatus = {
  state: "offline",
  pendingOps: 0,
  lastSyncedAt: null,
  message: "Waiting for sync engine…",
};

export function registerIpcHandlers(getWindow: () => BrowserWindow | null, entry: string): void {
  ipcMain.handle(IpcChannels.APP_INFO, async (): Promise<AppInfo> => ({
    name: "Clinical OS",
    version: app.getVersion(),
    platform: process.platform,
    isDesktop: true,
    electronVersion: process.versions.electron,
    entry,
  }));

  ipcMain.handle(IpcChannels.DATA_PATH, async () => ensureDataDirs().root);

  ipcMain.handle(IpcChannels.PRINT_ROOT, async () => resolveUiRoot("print"));

  ipcMain.handle(IpcChannels.READ_PRINT_ASSET, async (_event, relativePath: string) => {
    if (typeof relativePath !== "string" || !relativePath.trim()) {
      throw new Error("relativePath required");
    }
    const root = path.resolve(resolveUiRoot("print"));
    const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (normalized.includes("..") || path.isAbsolute(normalized)) {
      throw new Error("Invalid print asset path");
    }
    const full = path.resolve(root, normalized);
    if (!full.startsWith(root + path.sep) && full !== root) {
      throw new Error("Print asset path escapes templates root");
    }
    return fs.readFile(full, "utf8");
  });

  ipcMain.handle(IpcChannels.SYNC_STATUS, async (): Promise<SyncStatus> => syncStatus);

  ipcMain.handle(IpcChannels.REPORT_SYNC_STATUS, async (_event, next: SyncStatus) => {
    syncStatus = {
      state: next?.state || "offline",
      pendingOps: Number(next?.pendingOps) || 0,
      lastSyncedAt: next?.lastSyncedAt ?? null,
      message: next?.message,
    };
  });

  const windowForEvent = (event: Electron.IpcMainInvokeEvent): BrowserWindow | null =>
    BrowserWindow.fromWebContents(event.sender) ?? getWindow();

  ipcMain.handle(IpcChannels.PRINT, async (event, options?: PrintOptions): Promise<boolean> => {
    const win = windowForEvent(event);
    if (!win) return false;

    return new Promise((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), 120_000);
      win.webContents.print(
        {
          silent: options?.silent ?? false,
          printBackground: options?.printBackground ?? true,
          deviceName: options?.deviceName,
        },
        (success) => {
          clearTimeout(timer);
          finish(success);
        }
      );
    });
  });

  ipcMain.handle(IpcChannels.SAVE_PDF, async (event, options?: SavePdfOptions): Promise<SavePdfResult> => {
    const win = windowForEvent(event);
    if (!win) return { ok: false, error: "No window to save" };

    const rawName = String(options?.defaultFileName || "prescription.pdf");
    const safeName = rawName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 80);
    const fileName = safeName.toLowerCase().endsWith(".pdf") ? safeName : `${safeName}.pdf`;
    const pageSize = options?.pageSize === "A4" ? "A4" : "A5";

    const picked = await dialog.showSaveDialog(win, {
      title: "Save prescription PDF",
      defaultPath: path.join(app.getPath("downloads"), fileName),
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };

    try {
      const pdf = await win.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        pageSize,
        landscape: false,
      });
      await fs.writeFile(picked.filePath, pdf);
      return { ok: true, path: picked.filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "PDF save failed" };
    }
  });

  ipcMain.handle(IpcChannels.OPEN_EXTERNAL, async (_event, url: string) => {
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
      throw new Error("Only http(s) URLs are allowed");
    }
    await shell.openExternal(url);
  });

  ipcMain.handle(IpcChannels.LOCAL_DB_GET, async (_event, key: string) => {
    if (typeof key !== "string" || !key) throw new Error("key required");
    return localDbGet(key);
  });

  ipcMain.handle(IpcChannels.LOCAL_DB_SET, async (_event, key: string, value: string) => {
    if (typeof key !== "string" || !key) throw new Error("key required");
    if (typeof value !== "string") throw new Error("value must be string");
    localDbSet(key, value);
  });

  ipcMain.handle(IpcChannels.LOCAL_DB_DELETE, async (_event, key: string) => {
    if (typeof key !== "string" || !key) throw new Error("key required");
    localDbDelete(key);
  });

  ipcMain.handle(IpcChannels.LOCAL_DB_GET_OUTBOX, async () => localDbGetOutbox());

  ipcMain.handle(IpcChannels.LOCAL_DB_SET_OUTBOX, async (_event, items: LocalOutboxItem[]) => {
    if (!Array.isArray(items)) throw new Error("items must be an array");
    localDbSetOutbox(
      items.map((it) => ({
        id: String(it.id),
        payload: typeof it.payload === "string" ? it.payload : JSON.stringify(it.payload),
        createdAt: it.createdAt || new Date().toISOString(),
      }))
    );
  });

  ipcMain.handle(IpcChannels.LOCAL_DB_INFO, async () => {
    const { db } = ensureDataDirs();
    return {
      path: path.join(db, "ehr.sqlite.enc"),
      encrypted: true as const,
      keyFingerprint: localDbKeyFingerprint(),
    };
  });

  ipcMain.handle(IpcChannels.SESSION_TOKEN_GET, async (_event, name: string) => getSessionToken(name));
  ipcMain.handle(IpcChannels.SESSION_TOKEN_SET, async (_event, name: string, token: string | null) =>
    setSessionToken(name, token)
  );

  ipcMain.handle(IpcChannels.UPDATE_STATUS, async () => getUpdateState());
  ipcMain.handle(IpcChannels.UPDATE_CHECK, async () => checkForUpdates(true));

  ipcMain.handle(
    IpcChannels.DICTATE_ONCE,
    async (_event, opts?: { lang?: string; seconds?: number; mode?: string }) =>
      dictateOnceDesktop({
        lang: opts?.lang ? String(opts.lang) : undefined,
        seconds: opts?.seconds != null ? Number(opts.seconds) : 12,
        mode: opts?.mode ? String(opts.mode) : undefined,
      })
  );

  ipcMain.handle(IpcChannels.DICTATE_STOP, async () => {
    await stopDesktopDictate();
    return { ok: true };
  });

  ipcMain.handle(IpcChannels.DICTATE_STATUS, async () => localDictateStatus());

  ipcMain.handle(IpcChannels.LOCAL_AI_STATUS, async () => ({
    stt: getLocalSttStatus(),
    llm: getLocalLlmStatus(),
  }));

  ipcMain.handle(
    IpcChannels.LOCAL_LLM_ASK,
    async (
      _event,
      opts?: { system?: string; user?: string; temperature?: number; numPredict?: number }
    ) => {
      const user = String(opts?.user || "").trim();
      if (!user) {
        return { ok: false, text: "", error: "Empty prompt", engine: "ollama" };
      }
      // Lazy ensure so first Helper ask can finish model pull if boot still running.
      if (!getLocalLlmStatus().ready) void ensureLocalLlm();
      return localLlmAsk({
        system: opts?.system ? String(opts.system) : undefined,
        user,
        temperature: opts?.temperature,
        numPredict: opts?.numPredict,
      });
    }
  );
}

/** Allow main-process code to update sync indicator later */
export function setSyncStatus(next: SyncStatus): void {
  syncStatus = next;
}
