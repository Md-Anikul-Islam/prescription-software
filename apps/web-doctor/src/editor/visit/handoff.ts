import type { Patient } from "../../api/types";
import type { RxContentV2 } from "../content";

/** "Write prescription" or "Repeat" pressed in a patient's chart or the queue, for the editor to pick up as it opens. */
export type Handoff = { patient: Patient; repeat: RxContentV2 | null };

let waiting: Handoff | null = null;
let clear = 0;

export function handOff(h: Handoff) {
  waiting = h;
}

/** Taken by one opening of the editor. Cleared a tick later: StrictMode reads initial state twice. */
export function takeHandoff(): Handoff | null {
  const h = waiting;
  if (h) {
    window.clearTimeout(clear);
    clear = window.setTimeout(() => {
      if (waiting === h) waiting = null;
    });
  }
  return h;
}
