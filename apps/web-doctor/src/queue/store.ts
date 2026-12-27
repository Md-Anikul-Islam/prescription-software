import { useSyncExternalStore } from "react";
import type { QueueRow } from "../api/types";
import { onSignal, poll } from "../lib/realtime";
import { announce, announceText } from "./announce";
import * as api from "./api";
import { isFreshCall, movedOrder, publicName } from "./rules";
import type { PublicPatient, QueueBoard, QueueSetup, VisitType } from "./types";

/**
 * Today's queue for the active chamber, shared by the header and the queue
 * page. Reloads when the server says it changed (and now and then as a backup),
 * so calls and moves made by the assistant show here too, and reads calls
 * aloud on the doctor's computer.
 */

const EVERY = { live: 30_000, offline: 4000 };

type State = { chamberId: string | null; board: QueueBoard | null; error: string };

let state: State = { chamberId: null, board: null, error: "" };
let setup: { version: string; config: QueueSetup } | null = null;
/** When the newest call already handled was made; null until the first load. */
let heard: number | null = null;
/** The announcement already read (its start time); null until the first load. */
let heardPause: string | null = null;
/** Bumped by every change: an answer asked for before it is out of date. */
let edits = 0;
/** Loads can overlap: an answer older than the one shown is dropped. */
let asks = 0;
let shown = 0;
let pauseEnd = 0;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export const currentRow = (b: QueueBoard | null) => b?.rows.find((r) => r.status === "current") ?? null;
export const waitingRows = (b: QueueBoard | null) => b?.rows.filter((r) => r.status === "waiting") ?? [];

const toPublic = (r: QueueRow, names: QueueSetup["names"]): PublicPatient => ({
  serial: r.serial,
  name: publicName(r.patient?.name, names),
  nameBn: publicName(r.patient?.nameBn, names),
});

/** With several tabs open, only the first one to see a call reads it. */
function claim(call: string): boolean {
  try {
    if (localStorage.getItem("cos.queue.read") === call) return false;
    localStorage.setItem("cos.queue.read", call);
  } catch {
    /* private mode: read it anyway */
  }
  return true;
}

async function freshSetup(chamberId: string, version: string): Promise<QueueSetup> {
  if (!setup || setup.version !== version || !version) {
    const s = await api.getSetup(chamberId);
    setup = { version: s.version, config: s.config };
  }
  return setup.config;
}

async function hearCalls(chamberId: string, b: QueueBoard) {
  const now = currentRow(b);
  const at = now?.calledAt ? Date.parse(now.calledAt) : 0;
  const first = heard === null;
  if (at <= (heard ?? 0)) {
    heard ??= 0;
    return;
  }
  heard = at;
  if (first || !now || !isFreshCall(now.calledAt, b.serverTime) || !claim(`${now.id}:${now.callCount}`)) return;
  const s = await freshSetup(chamberId, b.setupVersion).catch(() => null);
  if (!s?.voice.on || s.voice.where === "screen") return;
  const next = waitingRows(b)[0];
  void announce(s.voice, s.lang, toPublic(now, s.names), next && toPublic(next, s.names));
}

/** Reads a new announcement aloud on the doctor's computer, as the voice setup allows. */
async function hearPause(chamberId: string, b: QueueBoard) {
  const p = b.pause;
  const first = heardPause === null;
  const key = p?.startedAt ?? "";
  if (key === heardPause) return;
  heardPause = key;
  if (first || !p?.speak || !isFreshCall(p.startedAt, b.serverTime) || !claim(`pause:${key}`)) return;
  const s = await freshSetup(chamberId, b.setupVersion).catch(() => null);
  if (!s?.voice.on || s.voice.where === "screen") return;
  void announceText(s.voice, s.lang, p.text, p.textBn);
}

export async function refreshQueue() {
  const { chamberId } = state;
  if (!chamberId) return;
  const asked = edits;
  const turn = ++asks;
  try {
    const board = await api.getBoard(chamberId);
    if (asked !== edits || chamberId !== state.chamberId || turn < shown) return;
    shown = turn;
    // Nothing is saved when a timed pause runs out, so no signal comes.
    window.clearTimeout(pauseEnd);
    const left = board.pause?.until ? Date.parse(board.pause.until) - Date.parse(board.serverTime ?? new Date().toISOString()) : 0;
    if (left > 0 && left < 86_400_000) pauseEnd = window.setTimeout(() => void refreshQueue(), left + 500);
    set({ board, error: "" });
    void hearCalls(chamberId, board);
    void hearPause(chamberId, board);
  } catch (e) {
    if (chamberId === state.chamberId) set({ error: e instanceof Error ? e.message : "Could not load the queue" });
  }
}

/** Follows a chamber's queue until the returned function is called. */
export function watchQueue(chamberId: string | null): () => void {
  if (chamberId !== state.chamberId) {
    heard = null;
    heardPause = null;
    setup = null;
    edits += 1;
    set({ chamberId, board: null, error: "" });
  }
  void refreshQueue();
  const stops = [poll(refreshQueue, EVERY), onSignal(["queue"], () => void refreshQueue())];
  return () => {
    stops.forEach((stop) => stop());
    window.clearTimeout(pauseEnd);
  };
}

/** Runs a change, then reloads, also after a failure so the page shows the truth. */
async function change<T>(run: () => Promise<T>): Promise<T> {
  edits += 1;
  try {
    return await run();
  } finally {
    edits += 1;
    await refreshQueue();
  }
}

/** Calls one patient, or the next waiting (of one type). Calls again when they are already in the room. */
export function call(opts: { id?: string; visitType?: VisitType } = {}): Promise<QueueRow> {
  const { chamberId, board } = state;
  if (!chamberId) return Promise.reject(new Error("Choose a chamber first"));
  return change(() => api.callPatient({ chamberId, ...opts, currentId: currentRow(board)?.id ?? null }));
}

export const setStatus = (id: string, status: "waiting" | "done" | "skipped") => change(() => api.patchRow(id, { status }));
export const setVisitType = (id: string, visitType: VisitType) => change(() => api.patchRow(id, { visitType }));

export function add(patientId: string, visitType?: VisitType): Promise<QueueRow> {
  const { chamberId } = state;
  if (!chamberId) return Promise.reject(new Error("Choose a chamber first"));
  return change(() => api.addToQueue(chamberId, patientId, visitType));
}

/** Shows the move at once, then saves it. */
export function move(id: string, to: { beforeId?: string; afterId?: string; visitType?: VisitType }) {
  const { board } = state;
  if (board) {
    const waiting = waitingRows(board);
    const byId = new Map(waiting.map((r) => [r.id, r]));
    const rows = movedOrder(waiting.map((r) => r.id), id, to).map((x) => {
      const r = byId.get(x)!;
      return x === id && to.visitType ? { ...r, visitType: to.visitType } : r;
    });
    set({ board: { ...board, rows: [...board.rows.filter((r) => r.status !== "waiting"), ...rows] } });
  }
  return change(() => api.moveRow(id, to));
}

/** Saves the order of today's list; booked patients in it get serials in that order. */
export function saveOrder(items: string[]) {
  const { chamberId } = state;
  if (!chamberId) return Promise.reject(new Error("Choose a chamber first"));
  return change(() => api.saveQueueOrder(chamberId, items));
}

/** Shows an announcement on the screen and pauses visits; `minutes` null = until resumed. */
export function pause(p: { text: string; textBn?: string; minutes: number | null; speak: boolean }) {
  const { chamberId } = state;
  if (!chamberId) return Promise.reject(new Error("Choose a chamber first"));
  return change(() => api.pauseQueue({ chamberId, ...p }));
}

export function resume() {
  const { chamberId } = state;
  if (!chamberId) return Promise.reject(new Error("Choose a chamber first"));
  return change(() => api.resumeQueue(chamberId));
}

export function useQueue(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
}
