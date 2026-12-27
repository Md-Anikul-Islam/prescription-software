/** IPC channel names — keep main + preload in sync */
export const IpcChannels = {
  APP_INFO: "clinical-os:app-info",
  DATA_PATH: "clinical-os:data-path",
  PRINT: "clinical-os:print",
  SAVE_PDF: "clinical-os:save-pdf",
  PRINT_ROOT: "clinical-os:print-root",
  READ_PRINT_ASSET: "clinical-os:read-print-asset",
  SYNC_STATUS: "clinical-os:sync-status",
  REPORT_SYNC_STATUS: "clinical-os:report-sync-status",
  OPEN_EXTERNAL: "clinical-os:open-external",
  LOCAL_DB_GET: "clinical-os:local-db-get",
  LOCAL_DB_SET: "clinical-os:local-db-set",
  LOCAL_DB_DELETE: "clinical-os:local-db-delete",
  LOCAL_DB_GET_OUTBOX: "clinical-os:local-db-get-outbox",
  LOCAL_DB_SET_OUTBOX: "clinical-os:local-db-set-outbox",
  LOCAL_DB_INFO: "clinical-os:local-db-info",
  SESSION_TOKEN_GET: "clinical-os:session-token-get",
  SESSION_TOKEN_SET: "clinical-os:session-token-set",
  UPDATE_STATUS: "clinical-os:update-status",
  UPDATE_CHECK: "clinical-os:update-check",
  /** Desktop dictation: medicine search Whisper+Ollama; all other Mic Chrome/Edge. */
  DICTATE_ONCE: "clinical-os:dictate-once",
  /** End local Whisper recording early. */
  DICTATE_STOP: "clinical-os:dictate-stop",
  /** Live local STT level / phase while Mic is listening. */
  DICTATE_STATUS: "clinical-os:dictate-status",
  /** Combined local AI status (Whisper + Ollama/Qwen). */
  LOCAL_AI_STATUS: "clinical-os:local-ai-status",
  /** Local Ollama chat (assistant layer). */
  LOCAL_LLM_ASK: "clinical-os:local-llm-ask",
} as const;

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels];
