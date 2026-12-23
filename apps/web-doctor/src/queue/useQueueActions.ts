import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { QueueRow } from "../api/types";
import { handOff } from "../editor/visit/handoff";
import { useToast } from "../lib/toast";
import * as queue from "./store";
import type { VisitType } from "./types";

export const typeLabel = (t?: VisitType) => (t === "followup" ? "Follow-up" : t === "report" ? "Report" : "New");
const nameOf = (r: QueueRow) => r.patient?.name ?? "Patient";

/** Queue buttons with their messages, for the header and the queue page. */
export function useQueueActions() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<string | void>) => {
    if (busy) return;
    setBusy(true);
    try {
      const said = await work();
      if (said) toast(said, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not change the queue", "err");
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    callNext: (visitType?: VisitType) =>
      run(async () => {
        const r = await queue.call({ visitType });
        return `Calling ${r.serial} · ${nameOf(r)}`;
      }),
    callRow: (row: QueueRow) =>
      run(async () => {
        await queue.call({ id: row.id });
        return row.status === "current" ? `Calling ${row.serial} again` : `Calling ${row.serial} · ${nameOf(row)}`;
      }),
    finish: (row: QueueRow) =>
      run(async () => {
        await queue.setStatus(row.id, "done");
        return `${nameOf(row)} finished`;
      }),
    skip: (row: QueueRow) =>
      run(async () => {
        await queue.setStatus(row.id, "skipped");
        return `${nameOf(row)} marked not here`;
      }),
    putBack: (row: QueueRow) =>
      run(async () => {
        await queue.setStatus(row.id, "waiting");
        return `${nameOf(row)} is next in line`;
      }),
    setType: (row: QueueRow, visitType: VisitType) => run(() => queue.setVisitType(row.id, visitType).then(() => undefined)),
    move: (id: string, to: { beforeId?: string; afterId?: string; visitType?: VisitType }) =>
      run(() => queue.move(id, to).then(() => undefined)),
    add: (patient: { id: string; name: string }, visitType?: VisitType) =>
      run(async () => {
        const r = await queue.add(patient.id, visitType);
        return `${patient.name} · serial ${r.serial}`;
      }),
    openRx: (row: QueueRow) => {
      if (!row.patient) return;
      handOff({ patient: row.patient, repeat: null });
      navigate("/rx-editor");
    },
  };
}

export type QueueActions = ReturnType<typeof useQueueActions>;
