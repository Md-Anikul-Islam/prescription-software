import { mapQueueRow, request } from "../api/client";
import { DEFAULT_THEME } from "./themes";
import type { BookedPatient, QueueBoard, QueuePause, QueueSetup, ScreenData, SetupResult, VisitType } from "./types";

type Raw = Record<string, unknown>;
const post = (body: unknown, method = "POST"): RequestInit => ({ method, body: JSON.stringify(body) });
const chamberQuery = (id: string) => `chamberId=${encodeURIComponent(id)}`;

export async function getBoard(chamberId: string): Promise<QueueBoard> {
  const b = await request<{ rows: Raw[]; booked: BookedPatient[]; setupVersion: string; serverTime?: string; pause?: QueuePause | null }>(`/queue/board?${chamberQuery(chamberId)}`);
  return { rows: b.rows.map(mapQueueRow), booked: b.booked, setupVersion: b.setupVersion, serverTime: b.serverTime, pause: b.pause ?? null };
}

export const callPatient = async (body: { chamberId: string; id?: string; visitType?: VisitType; currentId: string | null }) =>
  mapQueueRow(await request<Raw>("/queue/call", post(body)));

export const moveRow = (id: string, to: { beforeId?: string; afterId?: string; visitType?: VisitType }) =>
  request<Raw[]>(`/queue/${id}/move`, post(to));

export const patchRow = (id: string, body: { status?: string; visitType?: VisitType }) => request(`/queue/${id}`, post(body, "PATCH"));

export const addToQueue = async (chamberId: string, patientId: string, visitType?: VisitType) =>
  mapQueueRow(await request<Raw>("/queue", post({ chamberId, patientId, visitType })));

export const pauseQueue = (body: { chamberId: string; text: string; textBn?: string; minutes: number | null; speak: boolean }) =>
  request<QueuePause>("/queue/pause", post(body));
export const resumeQueue = (chamberId: string) => request<null>("/queue/resume", post({ chamberId }));

/** Fills fields an older API (or an old saved setup) leaves out, so pages never read undefined. */
export function withDefaults(c: Partial<QueueSetup>): QueueSetup {
  const full = c as QueueSetup;
  return {
    ...full,
    layout: c.layout ?? (c.slides?.length ? "slides" : "doctor-left"),
    brand: c.brand ?? "Clinical OS",
    sponsor: { logo: "", text: "", ...c.sponsor },
    doctor: { photo: "", name: "", degrees: "", specialty: "", info: "", ...c.doctor },
    theme: { ...DEFAULT_THEME, ...c.theme },
    slides: c.slides ?? [],
  };
}
const fixSetup = <T extends { config: QueueSetup }>(r: T): T => ({ ...r, config: withDefaults(r.config) });

/** Saves today's list order; "q:<id>" a waiting serial, "a:<id>" a booked appointment (it gets a serial). */
export const saveQueueOrder = (chamberId: string, items: string[]) => request<unknown>("/queue/order", post({ chamberId, items }));

export const getSetup = async (chamberId: string) => fixSetup(await request<SetupResult>(`/queue/setup?${chamberQuery(chamberId)}`));
export const saveSetup = async (chamberId: string, config: QueueSetup) =>
  fixSetup(await request<SetupResult>("/queue/setup", post({ chamberId, config }, "PUT")));
export const newScreenLink = async (chamberId: string) => fixSetup(await request<SetupResult>("/queue/setup/new-link", post({ chamberId })));

/** The waiting-room screen's address for this app. */
export const screenUrl = (screenKey: string) => `${window.location.href.split("#")[0]}#/screen/${screenKey}`;

/** Opens the live waiting-room screen in a new tab. The tab opens at once so the browser does not block it. */
export async function openLiveScreen(chamberId: string, screenKey?: string) {
  const tab = window.open("", "_blank");
  try {
    const url = screenUrl(screenKey ?? (await getSetup(chamberId)).screenKey);
    if (!tab) return void window.open(url, "_blank", "noopener");
    tab.opener = null;
    tab.location.href = url;
  } catch (e) {
    tab?.close();
    throw e;
  }
}

export const getScreen = (key: string) => request<ScreenData>(`/queue-screen/${encodeURIComponent(key)}`);
export const getScreenSetup = async (key: string) =>
  fixSetup(await request<{ chamberName: string; version: string; config: QueueSetup }>(`/queue-screen/${encodeURIComponent(key)}/setup`));
