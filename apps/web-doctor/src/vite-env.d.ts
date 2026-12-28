/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_PATIENT_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

type SyncState = "offline" | "syncing" | "online" | "error";

interface ClinicalOSDesktopApi {
  getAppInfo: () => Promise<{
    name: string;
    version: string;
    platform: string;
    isDesktop: true;
    electronVersion: string;
    entry: string;
  }>;
  getDataPath: () => Promise<string>;
  getPrintRoot: () => Promise<string>;
  readPrintAsset: (relativePath: string) => Promise<string>;
  getSyncStatus: () => Promise<{
    state: SyncState;
    pendingOps: number;
    lastSyncedAt: string | null;
    message?: string;
  }>;
  reportSyncStatus: (status: {
    state: SyncState;
    pendingOps: number;
    lastSyncedAt: string | null;
    message?: string;
  }) => Promise<void>;
  print: (options?: {
    silent?: boolean;
    printBackground?: boolean;
    deviceName?: string;
  }) => Promise<boolean>;
  openExternal: (url: string) => Promise<void>;
  localDbGet: (key: string) => Promise<string | null>;
  localDbSet: (key: string, value: string) => Promise<void>;
  localDbDelete: (key: string) => Promise<void>;
  localDbGetOutbox: () => Promise<
    Array<{ id: string; payload: string; createdAt: string }>
  >;
  localDbSetOutbox: (
    items: Array<{ id: string; payload: string; createdAt: string }>
  ) => Promise<void>;
  sessionTokenGet?: (app: string) => Promise<string | null>;
  sessionTokenSet?: (app: string, token: string | null) => Promise<void>;
  localDbInfo: () => Promise<{
    path: string;
    encrypted: true;
    keyFingerprint: string;
  }>;
  dictateOnce?: (opts?: { lang?: string; seconds?: number; mode?: string }) => Promise<{
    ok: boolean;
    transcript: string;
    error?: string;
    engine: string;
  }>;
  dictateStop?: () => Promise<{ ok: boolean }>;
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
  localLlmAsk?: (opts: {
    system?: string;
    user: string;
    temperature?: number;
    numPredict?: number;
  }) => Promise<{ ok: boolean; text: string; error?: string; engine: string }>;
}

interface Window {
  CLINICAL_OS_API_URL?: string;
  CLINICAL_OS_PATIENT_URL?: string;
  /** Local faster-whisper sidecar (same PC). Default http://127.0.0.1:8765 */
  CLINICAL_OS_STT_URL?: string;
  clinicalOSDesktop?: ClinicalOSDesktopApi;
}
