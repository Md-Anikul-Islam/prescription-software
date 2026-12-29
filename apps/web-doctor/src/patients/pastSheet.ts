import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChartPrescription } from "../api/client";
import type { Chamber, DoctorProfile, Patient } from "../api/types";
import { profileConfig } from "../editor/visit/actions";
import { printData } from "../editor/visit/output";
import { contentAsWritten } from "../editor/visit/pastVisit";
import { useAuth } from "../lib/auth";
import { getOrgPublicCached } from "../lib/orgControls";
import { useToast } from "../lib/toast";
import { listProfiles } from "../print-profiles/api";
import { printWithProfile } from "../print-profiles/print";
import type { RenderOptions, SheetData } from "../print-profiles/render";
import type { PrintProfile, PrintProfileConfig } from "../print-profiles/types";
import { dayOf } from "./timeline";

/** A saved prescription as print data, as it was written. */
export function pastSheet(rx: ChartPrescription, patient: Patient, doctor: DoctorProfile | undefined, chamber: Chamber | undefined, locale: "en" | "bn"): SheetData {
  const d = printData({
    content: contentAsWritten(rx),
    patient,
    doctor,
    chamber,
    queueRow: null,
    saved: { id: rx.id, authoredOn: rx.authoredOn, verifyCode: rx.verifyCode, shareToken: rx.shareToken },
    today: dayOf(rx.authoredOn),
    locale,
  });
  // The pad rewrites old short forms ("SOS" as "Every 6 hours as needed"): print what was written.
  if (rx.content?.schemaVersion !== 2) d.medications.forEach((m, i) => (m.frequency = rx.lines[i]?.frequency ?? m.frequency));
  return d;
}

/** The chamber a paper belongs to: its own, else the one the doctor is in. */
export function useChamberOf() {
  const { session } = useAuth();
  return useCallback(
    (id: string | null | undefined): Chamber | undefined => {
      const list = session?.chambers ?? [];
      return list.find((c) => c.id === id) ?? list.find((c) => c.id === session?.activeChamberId) ?? list[0];
    },
    [session],
  );
}

/** The print profile to show and print papers with: each chamber's saved default, or one chosen for now. */
export function useProfileChoice() {
  const { session } = useAuth();
  const chambers = useMemo(() => session?.chambers ?? [], [session]);
  const [profiles, setProfiles] = useState<PrintProfile[]>([]);
  const [choice, setChoice] = useState("");
  useEffect(() => {
    let live = true;
    void Promise.all(chambers.map((c) => listProfiles(c.id).catch(() => []))).then((lists) => live && setProfiles(lists.flat()));
    return () => {
      live = false;
    };
  }, [chambers]);
  const chosen = profiles.find((p) => p.id === choice)?.config ?? null;
  const configFor = useCallback((chamber: Chamber | undefined) => (chosen ? Promise.resolve(chosen) : profileConfig(chamber?.id ?? null, chamber?.paperDefault)), [chosen]);
  return { profiles, chambers, choice, setChoice, configFor };
}
export type ProfileChoice = ReturnType<typeof useProfileChoice>;

/** The chosen config for a chamber, once it is loaded. */
export function useConfig(choice: ProfileChoice, chamber: Chamber | undefined): PrintProfileConfig | null {
  const [cfg, setCfg] = useState<PrintProfileConfig | null>(null);
  const { configFor } = choice;
  useEffect(() => {
    let live = true;
    void configFor(chamber).then((c) => live && setCfg(c));
    return () => {
      live = false;
    };
  }, [configFor, chamber]);
  return cfg;
}

/** Prints a sheet, or says why it cannot. */
export function usePrintSheet() {
  const { toast } = useToast();
  return useCallback(
    async (cfg: PrintProfileConfig, data: SheetData, opts?: RenderOptions) => {
      if (!getOrgPublicCached().features.print) return toast("Printing is locked by the administrator", "err");
      try {
        await printWithProfile(cfg, data, opts);
      } catch (e) {
        toast(e instanceof Error ? e.message : "Print failed", "err");
      }
    },
    [toast],
  );
}
