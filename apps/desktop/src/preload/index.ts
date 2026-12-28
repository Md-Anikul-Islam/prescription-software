import { contextBridge, ipcRenderer } from "electron";
import { IpcChannels } from "../shared/channels";
import type { ClinicalOSDesktopApi, PrintOptions, SavePdfOptions } from "../shared/types";

const api: ClinicalOSDesktopApi = {
  getAppInfo: () => ipcRenderer.invoke(IpcChannels.APP_INFO),
  getDataPath: () => ipcRenderer.invoke(IpcChannels.DATA_PATH),
  getPrintRoot: () => ipcRenderer.invoke(IpcChannels.PRINT_ROOT),
  readPrintAsset: (relativePath: string) =>
    ipcRenderer.invoke(IpcChannels.READ_PRINT_ASSET, relativePath),
  getSyncStatus: () => ipcRenderer.invoke(IpcChannels.SYNC_STATUS),
  reportSyncStatus: (status) => ipcRenderer.invoke(IpcChannels.REPORT_SYNC_STATUS, status),
  print: (options?: PrintOptions) => ipcRenderer.invoke(IpcChannels.PRINT, options),
  savePdf: (options?: SavePdfOptions) => ipcRenderer.invoke(IpcChannels.SAVE_PDF, options),
  openExternal: (url: string) => ipcRenderer.invoke(IpcChannels.OPEN_EXTERNAL, url),
  localDbGet: (key: string) => ipcRenderer.invoke(IpcChannels.LOCAL_DB_GET, key),
  localDbSet: (key: string, value: string) =>
    ipcRenderer.invoke(IpcChannels.LOCAL_DB_SET, key, value),
  localDbDelete: (key: string) => ipcRenderer.invoke(IpcChannels.LOCAL_DB_DELETE, key),
  localDbGetOutbox: () => ipcRenderer.invoke(IpcChannels.LOCAL_DB_GET_OUTBOX),
  localDbSetOutbox: (items) => ipcRenderer.invoke(IpcChannels.LOCAL_DB_SET_OUTBOX, items),
  localDbInfo: () => ipcRenderer.invoke(IpcChannels.LOCAL_DB_INFO),
  sessionTokenGet: (app) => ipcRenderer.invoke(IpcChannels.SESSION_TOKEN_GET, app),
  sessionTokenSet: (app, token) => ipcRenderer.invoke(IpcChannels.SESSION_TOKEN_SET, app, token),
  getUpdateStatus: () => ipcRenderer.invoke(IpcChannels.UPDATE_STATUS),
  checkForUpdates: () => ipcRenderer.invoke(IpcChannels.UPDATE_CHECK),
  dictateOnce: (opts) => ipcRenderer.invoke(IpcChannels.DICTATE_ONCE, opts),
  dictateStop: () => ipcRenderer.invoke(IpcChannels.DICTATE_STOP),
  dictateStatus: () => ipcRenderer.invoke(IpcChannels.DICTATE_STATUS),
  localAiStatus: () => ipcRenderer.invoke(IpcChannels.LOCAL_AI_STATUS),
  localLlmAsk: (opts) => ipcRenderer.invoke(IpcChannels.LOCAL_LLM_ASK, opts),
};

contextBridge.exposeInMainWorld("clinicalOSDesktop", api);
