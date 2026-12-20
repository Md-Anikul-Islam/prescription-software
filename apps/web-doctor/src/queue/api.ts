import { mapQueueRow, request } from "../api/client";
import type { BookedPatient, QueueBoard, QueueSetup, ScreenData, SetupResult, VisitType } from "./types";

type Raw = Record<string, unknown>;
const post = (body: unknown, method = "POST"): RequestInit => ({ method, body: JSON.stringify(body) });
const chamberQuery = (id: string) => `chamberId=${encodeURIComponent(id)}`;

export async function getBoard(chamberId: string): Promise<QueueBoard> {
  const b = await request<{ rows: Raw[]; booked: BookedPatient[]; setupVersion: string }>(`/queue/board?${chamberQuery(chamberId)}`);
  return { rows: b.rows.map(mapQueueRow), booked: b.booked, setupVersion: b.setupVersion };
}

export const callPatient = async (body: { chamberId: string; id?: string; visitType?: VisitType; currentId: string | null }) =>
  mapQueueRow(await request<Raw>("/queue/call", post(body)));

export const moveRow = (id: string, to: { beforeId?: string; afterId?: string; visitType?: VisitType }) =>
  request<Raw[]>(`/queue/${id}/move`, post(to));

export const patchRow = (id: string, body: { status?: string; visitType?: VisitType }) => request(`/queue/${id}`, post(body, "PATCH"));

export const addToQueue = async (chamberId: string, patientId: string, visitType?: VisitType) =>
  mapQueueRow(await request<Raw>("/queue", post({ chamberId, patientId, visitType })));

export const getSetup = (chamberId: string) => request<SetupResult>(`/queue/setup?${chamberQuery(chamberId)}`);
export const saveSetup = (chamberId: string, config: QueueSetup) => request<SetupResult>("/queue/setup", post({ chamberId, config }, "PUT"));
export const newScreenLink = (chamberId: string) => request<SetupResult>("/queue/setup/new-link", post({ chamberId }));

export const getScreen = (key: string) => request<ScreenData>(`/queue-screen/${encodeURIComponent(key)}`);
export const getScreenSetup = (key: string) =>
  request<{ chamberName: string; version: string; config: QueueSetup }>(`/queue-screen/${encodeURIComponent(key)}/setup`);
