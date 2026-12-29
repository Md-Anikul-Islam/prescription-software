/** Per-doctor prescription pad layout (Page Setting) — PadLayoutV1 */

import { apiBase, authFetch, getToken } from "../api/client";

export type PadBindPath =
  | "prescriber.name"
  | "prescriber.qualification"
  | "prescriber.bmdc"
  | "prescriber.phone"
  | "chamber.name"
  | "chamber.address"
  | "chamber.phone"
  | "chamber.hours"
  | "rx.verifyCode"
  | "rx.id"
  | "signature"
  | "qr";

export type PadSlot = {
  id: string;
  column: 0 | 1 | 2;
  kind: "bound" | "custom";
  bind?: PadBindPath;
  text?: string;
  visible: boolean;
};

export type PadBlockId =
  | "chiefComplaint"
  | "history"
  | "onExamination"
  | "diagnosis"
  | "investigation"
  | "advice"
  | "followUp";

export type PadLayoutV1 = {
  version: 1;
  header: { columns: 2 | 3; slots: PadSlot[] };
  patientStrip: {
    fields: {
      name: boolean;
      id: boolean;
      age: boolean;
      sex: boolean;
      weight: boolean;
      date: boolean;
    };
  };
  body: {
    leftRatio: number;
    leftBlocks: PadBlockId[];
    rightBlocks: PadBlockId[];
  };
  footer: { columns: 2 | 3; slots: PadSlot[] };
};

export const ALL_BLOCKS: PadBlockId[] = [
  "chiefComplaint",
  "history",
  "onExamination",
  "diagnosis",
  "investigation",
  "advice",
  "followUp",
];

export const BLOCK_LABELS: Record<PadBlockId, string> = {
  chiefComplaint: "Chief complaint",
  history: "History",
  onExamination: "On examination",
  diagnosis: "Diagnosis",
  investigation: "Investigation",
  advice: "Advice",
  followUp: "Follow-up",
};

export const BIND_LABELS: Record<PadBindPath, string> = {
  "prescriber.name": "Doctor name",
  "prescriber.qualification": "Qualification",
  "prescriber.bmdc": "BMDC",
  "prescriber.phone": "Doctor phone",
  "chamber.name": "Chamber name",
  "chamber.address": "Chamber address",
  "chamber.phone": "Chamber phone",
  "chamber.hours": "Visiting hours",
  "rx.verifyCode": "Verify code",
  "rx.id": "Rx id",
  signature: "Signature",
  qr: "QR code",
};

const KEY = "cos.doctor.padLayout.v1";

export function defaultPadLayout(): PadLayoutV1 {
  return {
    version: 1,
    header: {
      columns: 2,
      slots: [
        { id: "h-name", column: 0, kind: "bound", bind: "prescriber.name", visible: true },
        {
          id: "h-qual",
          column: 0,
          kind: "bound",
          bind: "prescriber.qualification",
          visible: true,
        },
        { id: "h-bmdc", column: 0, kind: "bound", bind: "prescriber.bmdc", visible: true },
        { id: "h-phone", column: 0, kind: "bound", bind: "prescriber.phone", visible: true },
        { id: "h-chamber", column: 1, kind: "bound", bind: "chamber.name", visible: true },
        { id: "h-addr", column: 1, kind: "bound", bind: "chamber.address", visible: true },
        { id: "h-verify", column: 1, kind: "bound", bind: "rx.verifyCode", visible: true },
      ],
    },
    patientStrip: {
      fields: { name: true, id: true, age: true, sex: true, weight: true, date: true },
    },
    body: {
      leftRatio: 0.34,
      leftBlocks: [
        "chiefComplaint",
        "history",
        "onExamination",
        "diagnosis",
        "investigation",
      ],
      rightBlocks: ["advice", "followUp"],
    },
    footer: {
      columns: 2,
      slots: [
        { id: "f-chamber", column: 0, kind: "bound", bind: "chamber.name", visible: true },
        { id: "f-addr", column: 0, kind: "bound", bind: "chamber.address", visible: true },
        { id: "f-phone", column: 0, kind: "bound", bind: "chamber.phone", visible: true },
        { id: "f-hours", column: 0, kind: "bound", bind: "chamber.hours", visible: true },
        { id: "f-rxid", column: 0, kind: "bound", bind: "rx.id", visible: true },
        { id: "f-qr", column: 0, kind: "bound", bind: "qr", visible: true },
        { id: "f-sig", column: 1, kind: "bound", bind: "signature", visible: true },
      ],
    },
  };
}

function clampRatio(n: number) {
  if (!Number.isFinite(n)) return 0.34;
  return Math.min(0.45, Math.max(0.25, n));
}

function asColumns(n: unknown): 2 | 3 {
  return Number(n) === 3 ? 3 : 2;
}

/**
 * Footer column convention:
 * - 2 cols → chamber (+ QR) | signature
 * - 3 cols → chamber | QR (middle) | signature
 */
export function arrangeFooterSlotsForColumns(slots: PadSlot[], columns: 2 | 3): PadSlot[] {
  const max = (columns - 1) as 0 | 1 | 2;
  return slots.map((s) => {
    if (s.bind === "qr") {
      return { ...s, column: columns === 3 ? 1 : 0 };
    }
    if (s.bind === "signature") {
      return { ...s, column: columns === 3 ? 2 : 1 };
    }
    // Keep other slots in left column when enabling 3-col (unless already on signature col).
    let col = s.column;
    if (columns === 3 && col === 1) col = 0;
    if (columns === 2 && col > 1) col = 0;
    return { ...s, column: Math.min(max, Math.max(0, col)) as 0 | 1 | 2 };
  });
}

function normalizeSlots(raw: unknown, fallback: PadSlot[]): PadSlot[] {
  if (!Array.isArray(raw) || !raw.length) return fallback.map((s) => ({ ...s }));
  return raw
    .map((item, i) => {
      const s = item as Partial<PadSlot>;
      const column = (Number(s.column) === 2 ? 2 : Number(s.column) === 1 ? 1 : 0) as 0 | 1 | 2;
      const kind = s.kind === "custom" ? "custom" : "bound";
      return {
        id: String(s.id || `slot-${i}-${Date.now().toString(36)}`),
        column,
        kind,
        bind: kind === "bound" ? (s.bind as PadBindPath | undefined) : undefined,
        text: kind === "custom" ? String(s.text || "") : undefined,
        visible: s.visible !== false,
      } satisfies PadSlot;
    })
    .filter((s) => (s.kind === "bound" ? !!s.bind : true));
}

function normalizeBlocks(raw: unknown, fallback: PadBlockId[]): PadBlockId[] {
  if (!Array.isArray(raw)) return [...fallback];
  const out: PadBlockId[] = [];
  for (const item of raw) {
    const id = String(item) as PadBlockId;
    if (ALL_BLOCKS.includes(id) && !out.includes(id)) out.push(id);
  }
  return out.length ? out : [...fallback];
}

export function normalizePadLayout(raw: unknown): PadLayoutV1 {
  const d = defaultPadLayout();
  if (!raw || typeof raw !== "object") return d;
  const o = raw as Partial<PadLayoutV1>;
  const left = normalizeBlocks(o.body?.leftBlocks, d.body.leftBlocks);
  let right = normalizeBlocks(o.body?.rightBlocks, d.body.rightBlocks);
  // Ensure every block appears exactly once across columns.
  const used = new Set([...left, ...right]);
  for (const b of ALL_BLOCKS) {
    if (!used.has(b)) right.push(b);
  }
  right = right.filter((b) => !left.includes(b));
  const fields = o.patientStrip?.fields || d.patientStrip.fields;
  return {
    version: 1,
    header: {
      columns: asColumns(o.header?.columns),
      slots: normalizeSlots(o.header?.slots, d.header.slots),
    },
    patientStrip: {
      fields: {
        name: fields.name !== false,
        id: fields.id !== false,
        age: fields.age !== false,
        sex: fields.sex !== false,
        weight: fields.weight !== false,
        date: fields.date !== false,
      },
    },
    body: {
      leftRatio: clampRatio(Number(o.body?.leftRatio ?? d.body.leftRatio)),
      leftBlocks: left,
      rightBlocks: right,
    },
    footer: {
      columns: asColumns(o.footer?.columns),
      slots: normalizeSlots(o.footer?.slots, d.footer.slots),
    },
  };
}

export function loadPadLayoutLocal(): PadLayoutV1 {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultPadLayout();
    return normalizePadLayout(JSON.parse(raw));
  } catch {
    return defaultPadLayout();
  }
}

export function savePadLayoutLocal(layout: PadLayoutV1) {
  const next = normalizePadLayout(layout);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(`${apiBase()}${path}`, {
    cache: "no-store",
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...((init?.headers as Record<string, string>) || {}),
    },
  });
  if (!res.ok) throw new Error(`pad-layout ${res.status}`);
  return res.json() as Promise<T>;
}

export async function pushPadLayoutToServer(layout: PadLayoutV1) {
  if (!getToken()) return;
  const next = normalizePadLayout(layout);
  await requestJson("/doctors/me/pad-layout", {
    method: "PUT",
    body: JSON.stringify({ padLayout: next }),
  });
}

const PENDING_KEY = KEY + ".pending";
let localRevision = 0;

export async function hydratePadLayoutFromServer(): Promise<PadLayoutV1> {
  const local = loadPadLayoutLocal();
  if (!getToken()) return local;
  const revision = localRevision;
  try {
    // A layout saved while offline is sent before reading the server copy.
    if (localStorage.getItem(PENDING_KEY) === "1") {
      await pushPadLayoutToServer(local);
      if (revision === localRevision) localStorage.removeItem(PENDING_KEY);
      return loadPadLayoutLocal();
    }
    const res = await requestJson<{ padLayout: unknown }>("/doctors/me/pad-layout");
    if (revision !== localRevision) return loadPadLayoutLocal();
    if (res.padLayout == null) return local;
    const next = normalizePadLayout(res.padLayout);
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  } catch {
    return loadPadLayoutLocal();
  }
}

export async function savePadLayout(layout: PadLayoutV1): Promise<PadLayoutV1> {
  const next = savePadLayoutLocal(layout);
  const revision = ++localRevision;
  try {
    localStorage.setItem(PENDING_KEY, "1");
  } catch {
    /* storage full */
  }
  try {
    await pushPadLayoutToServer(next);
    if (revision === localRevision && getToken()) localStorage.removeItem(PENDING_KEY);
  } catch {
    /* offline — local cache kept */
  }
  return next;
}

export function newSlotId() {
  return `slot-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`;
}
