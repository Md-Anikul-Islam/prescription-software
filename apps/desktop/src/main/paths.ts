import { app } from "electron";
import fs from "node:fs";
import path from "node:path";

export type PanelKind = "admin" | "assistant" | "patient" | "pharmacy" | "store";

const PANEL_DEV_PORTS: Record<PanelKind, number> = {
  admin: 5173,
  assistant: 5174,
  patient: 5175,
  pharmacy: 5176,
  store: 5180,
};

/**
 * React/Vite doctor is the default Electron UI.
 * Set CLINICAL_OS_DOCTOR_UI=html|legacy to load the HTML prototype instead.
 */
export function useViteDoctorUi(): boolean {
  const v = String(process.env.CLINICAL_OS_DOCTOR_UI || "vite").toLowerCase();
  return v !== "html" && v !== "legacy";
}

export const DOCTOR_VITE_DEV_URL = "http://127.0.0.1:5177";


function repoRoot(): string {
  return path.resolve(__dirname, "..", "..", "..", "..");
}

/**
 * Resolve bundled / dev UI assets.
 * Dev: repo app-templates or apps/web-<panel>/dist
 * Packaged: process.resourcesPath + ui/<name>
 */
export function resolveUiRoot(kind: "doctor" | "print" | PanelKind): string {
  if (app.isPackaged) {
    const map: Record<string, string> = {
      doctor: useViteDoctorUi() ? "doctor" : "doctor-html",
      print: "print-templates",
      admin: "admin",
      assistant: "assistant",
      patient: "patient",
      pharmacy: "pharmacy",
      store: "store",
    };
    return path.join(process.resourcesPath, "ui", map[kind]);
  }

  const root = repoRoot();
  if (kind === "doctor") {
    if (useViteDoctorUi()) {
      return path.join(root, "apps", "web-doctor", "dist");
    }
    return path.join(root, "app-templates", "frontend", "clinical-os-doctor");
  }
  if (kind === "print") {
    return path.join(root, "templates");
  }
  return path.join(root, "apps", `web-${kind}`, "dist");
}

export function resolveDoctorPage(page = "workbench.html"): string {
  return path.join(resolveUiRoot("doctor"), page);
}

/** When set (client-demo live), always use Vite :5177 — never a leftover full `dist` build. */
export function preferViteDevUi(): boolean {
  return String(process.env.CLINICAL_OS_PREFER_VITE || "").trim() === "1";
}

/** Prefer built web-doctor dist; fall back to Vite dev URL when dist is missing. */
export function resolveDoctorLoadTarget(
  page = "login.html"
): { type: "file" | "url"; target: string } {
  if (useViteDoctorUi()) {
    if (preferViteDevUi()) {
      return { type: "url", target: DOCTOR_VITE_DEV_URL };
    }
    const index = path.join(resolveUiRoot("doctor"), "index.html");
    if (fs.existsSync(index)) {
      return { type: "file", target: index };
    }
    return { type: "url", target: DOCTOR_VITE_DEV_URL };
  }
  return { type: "file", target: resolveDoctorPage(page) };
}

export function resolvePanelIndex(kind: PanelKind): string {
  return path.join(resolveUiRoot(kind), "index.html");
}

export function panelDevUrl(kind: PanelKind): string {
  // Match Vite `server.host: 127.0.0.1` — localhost can resolve to ::1 on Windows.
  return `http://127.0.0.1:${PANEL_DEV_PORTS[kind]}`;
}

/** Prefer built dist; fall back to Vite dev server URL when dist is missing. */
export function resolvePanelLoadTarget(kind: PanelKind): { type: "file" | "url"; target: string } {
  if (preferViteDevUi()) {
    return { type: "url", target: panelDevUrl(kind) };
  }
  const file = resolvePanelIndex(kind);
  if (fs.existsSync(file)) {
    return { type: "file", target: file };
  }
  return { type: "url", target: panelDevUrl(kind) };
}

/** Local encrypted store / offline DB will live under userData */
export function ensureDataDirs(): { root: string; db: string; cache: string; outbox: string } {
  const root = path.join(app.getPath("userData"), "clinical-os");
  const db = path.join(root, "db");
  const cache = path.join(root, "cache");
  const outbox = path.join(root, "outbox");

  for (const dir of [root, db, cache, outbox]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  return { root, db, cache, outbox };
}
