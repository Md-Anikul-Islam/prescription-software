import { request as doctorRequest } from "../api/client";
import { adminHost } from "./host";
import { normalizeConfig } from "./defaults";
import { pickDefault } from "./pick";
import type { PrintProfile, PrintProfileConfig } from "./types";

const request = <T = unknown>(path: string, options?: RequestInit): Promise<T> =>
  (adminHost()?.request ?? doctorRequest)<T>(path, options);

type Raw = Omit<PrintProfile, "config"> & { config: unknown };

const normalize = (p: Raw): PrintProfile => ({ ...p, config: normalizeConfig(p.config) });

/** Default profile per chamber, cached so printing works offline. */
const CACHE_PREFIX = "cos.printProfile.default.";

function cacheDefault(chamberId: string, profile: PrintProfile | null) {
  // The offline copy belongs to the doctor on this computer.
  if (adminHost()) return;
  try {
    if (profile) localStorage.setItem(CACHE_PREFIX + chamberId, JSON.stringify(profile));
    else localStorage.removeItem(CACHE_PREFIX + chamberId);
  } catch {
    /* storage full: print falls back to the server or the classic pad */
  }
}

function refreshCache(chamberId: string, list: PrintProfile[]) {
  cacheDefault(chamberId, pickDefault(list));
}

/** The doctor's profiles for a chamber, and the shared one an admin set there (`doctorId` null). */
export async function listProfiles(chamberId: string): Promise<PrintProfile[]> {
  const rows = await request<Raw[]>(`/print-profiles?chamberId=${encodeURIComponent(chamberId)}`);
  const list = rows.map(normalize);
  refreshCache(chamberId, list);
  return list;
}

export async function getProfile(id: string): Promise<PrintProfile> {
  return normalize(await request<Raw>(`/print-profiles/${encodeURIComponent(id)}`));
}

export async function createProfile(input: {
  chamberId: string;
  name: string;
  config: PrintProfileConfig;
  isDefault?: boolean;
}): Promise<PrintProfile> {
  const p = normalize(await request<Raw>("/print-profiles", { method: "POST", body: JSON.stringify(input) }));
  await listProfiles(p.chamberId).catch(() => undefined);
  return p;
}

export async function updateProfile(id: string, patch: { name?: string; config?: PrintProfileConfig }): Promise<PrintProfile> {
  const p = normalize(
    await request<Raw>(`/print-profiles/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  );
  if (p.isDefault) cacheDefault(p.chamberId, p);
  return p;
}

export async function setDefaultProfile(p: PrintProfile): Promise<void> {
  await request(`/print-profiles/${encodeURIComponent(p.id)}/default`, { method: "POST" });
  await listProfiles(p.chamberId).catch(() => undefined);
}

export async function deleteProfile(p: PrintProfile): Promise<void> {
  await request(`/print-profiles/${encodeURIComponent(p.id)}`, { method: "DELETE" });
  await listProfiles(p.chamberId).catch(() => cacheDefault(p.chamberId, null));
}

/**
 * The profile to print with for a chamber: the server's default when reachable
 * (within 1.5 s), otherwise the cached one. Null means "use the built-in layout".
 */
export async function resolveDefaultProfile(chamberId: string | null | undefined): Promise<PrintProfile | null> {
  if (!chamberId) return null;
  try {
    const list = await Promise.race([
      listProfiles(chamberId),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500)),
    ]);
    return pickDefault(list);
  } catch {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + chamberId);
      return raw ? normalize(JSON.parse(raw) as Raw) : null;
    } catch {
      return null;
    }
  }
}
