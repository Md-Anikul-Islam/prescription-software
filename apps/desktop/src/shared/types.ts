export type SyncState = "offline" | "syncing" | "online" | "error";

export interface AppInfo {
  name: string;
  version: string;
  platform: NodeJS.Platform;
  isDesktop: true;
  electronVersion: string;
  entry: string;
}

export interface SyncStatus {
  state: SyncState;
  pendingOps: number;
  lastSyncedAt: string | null;
  message?: string;
}

export interface PrintOptions {
  silent?: boolean;
  printBackground?: boolean;
  deviceName?: string;
}

export interface SavePdfOptions {
  defaultFileName?: string;
  pageSize?: "A4" | "A5";
}

export interface SavePdfResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  error?: string;
}

export interface LocalDbInfo {
  path: string;
  encrypted: true;
  keyFingerprint: string;
}

export interface LocalOutboxItem {
  id: string;
  payload: string;
  createdAt: string;
}

/** API exposed to the renderer via contextBridge */
export interface ClinicalOSDesktopApi {
  getAppInfo: () => Promise<AppInfo>;
  getDataPath: () => Promise<string>;
  getPrintRoot: () => Promise<string>;
  /** Read a file under the print templates root (relative path only). */
  readPrintAsset: (relativePath: string) => Promise<string>;
  getSyncStatus: () => Promise<SyncStatus>;
  reportSyncStatus: (status: SyncStatus) => Promise<void>;
  print: (options?: PrintOptions) => Promise<boolean>;
  /** Save the calling window as a PDF (patient desktop download). */
  savePdf: (options?: SavePdfOptions) => Promise<SavePdfResult>;
  openExternal: (url: string) => Promise<void>;
  /** Encrypted SQLite (AES-GCM at rest) under getDataPath()/db */
  localDbGet: (key: string) => Promise<string | null>;
  localDbSet: (key: string, value: string) => Promise<void>;
  localDbDelete: (key: string) => Promise<void>;
  localDbGetOutbox: () => Promise<LocalOutboxItem[]>;
  localDbSetOutbox: (items: LocalOutboxItem[]) => Promise<void>;
  localDbInfo: () => Promise<LocalDbInfo>;
  /** What keeps an app signed in, encrypted by the operating system. null = none / forget it. */
  sessionTokenGet: (app: string) => Promise<string | null>;
  sessionTokenSet: (app: string, token: string | null) => Promise<void>;
  getUpdateStatus: () => Promise<{
    status: string;
    message: string;
    version?: string;
    progress?: number;
  }>;
  checkForUpdates: () => Promise<{
    status: string;
    message: string;
    version?: string;
    progress?: number;
  }>;
  /**
   * Desktop dictation. Only medicine search (`mode: "drug"`, English) uses
   * Whisper + Ollama. Every other Mic uses the Chrome/Edge helper, then Windows
   * SAPI if no Chrome/Edge binary exists. Electron Web Speech errors with "network".
   */
  dictateOnce?: (opts?: { lang?: string; seconds?: number; mode?: string }) => Promise<{
    ok: boolean;
    transcript: string;
    error?: string;
    engine: string;
  }>;
  /** End local Whisper recording early (Mic click while listening). */
  dictateStop?: () => Promise<{ ok: boolean }>;
  /** Live local Whisper status (level / hearing / transcribing). */
  dictateStatus?: () => Promise<{
    ok: boolean;
    recording?: boolean;
    ready?: boolean;
    phase?: string;
    level?: number;
    speech?: boolean;
    elapsed_ms?: number;
    partial?: string;
  }>;
  /** Whisper + Ollama/Qwen readiness (desktop bootstrap). */
  localAiStatus?: () => Promise<{
    stt: {
      enabled: boolean;
      phase: string;
      ready: boolean;
      message: string;
      error?: string;
    };
    llm: {
      enabled: boolean;
      phase: string;
      model: string;
      ready: boolean;
      message: string;
      error?: string;
    };
  }>;
  /** Local Qwen (Ollama) assistant wording / support explain. */
  localLlmAsk?: (opts: {
    system?: string;
    user: string;
    temperature?: number;
    numPredict?: number;
  }) => Promise<{ ok: boolean; text: string; error?: string; engine: string }>;
}

declare global {
  interface Window {
    clinicalOSDesktop: ClinicalOSDesktopApi;
  }
}

export {};
