import { useMemo } from "react";
import * as api from "../../api/client";
import type { Patient, Prescription, QueueRow } from "../../api/types";
import { allowedContent, allowedLines, leftOutText, rxLimitProblem } from "../../catalog/blocklist";
import { deleteDraft, getDraft, putDraft } from "../../doctorData/drafts";
import { useAuth } from "../../lib/auth";
import { doctorDoesOwnIntake, refreshChamberDeskStatus } from "../../lib/chamberAssistantPref";
import { getDialog } from "../../lib/dialog";
import { useLocale } from "../../lib/i18n";
import { getOrgPublicCached, loadOrgPublic } from "../../lib/orgControls";
import { localRxForPatient, markLocalRxSuperseded, upsertLocalRx } from "../../lib/ehr";
import { useToast } from "../../lib/toast";
import { resolveDefaultProfile } from "../../print-profiles/api";
import { builtInConfig } from "../../print-profiles/defaults";
import { printWithProfile } from "../../print-profiles/print";
import type { PrintProfileConfig } from "../../print-profiles/types";
import { flush, isNetworkError, pendingPrescriptionSign } from "../../sync/engine";
import { countUses } from "../../doctorData/items";
import { notesInSection } from "../sections/shared/recentTerms";
import { newUses } from "../../doctorData/learn";
import { fitsOneChild } from "../sections/medicine/childDose";
import { rememberDose } from "../sections/medicine/model";
import { useEditor } from "../store/context";
import type { RxContentV2 } from "../content";
import type { SavedRx } from "../store/VisitStore";
import { blocking, rxAlerts, warnings } from "../safety/rxSafety";
import { enqueueQueueDone, finishOfflineSave } from "./offlineSign";
import { printData, signPayload } from "./output";
import type { Handoff } from "./handoff";
import { contentFromPast, startingVitals } from "./pastVisit";
import { forgetOpenVisit, readOpenVisit, rememberOpenVisit } from "./visitMemory";

/** Flush the outbox; if another flush is already running, wait for that one to finish. */
async function flushPendingSign(id: string) {
  const first = await flush();
  if (!pendingPrescriptionSign(id)) return;
  if (!first.deferred) return;
  for (let i = 0; i < 25 && pendingPrescriptionSign(id); i += 1) {
    await new Promise((r) => setTimeout(r, 200));
  }
  if (pendingPrescriptionSign(id)) await flush();
}

/** Server list plus any Rx signed on this computer that has not synced yet. */
function mergeLocalRx(patientId: string, list: Prescription[]) {
  const seen = new Set(list.map((r) => r.id));
  const extra = localRxForPatient(patientId).filter((r) => !seen.has(r.id) && r.status !== "superseded");
  return extra.length ? [...extra, ...list] : list;
}

function markQueueDoneLocal(visit: { queueRow: QueueRow | null }) {
  if (visit.queueRow) visit.queueRow = { ...visit.queueRow, status: "done" };
}

const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/** The chamber the doctor is working in. */
export function useChamber() {
  const { session } = useAuth();
  const id = session?.activeChamberId || session?.chambers[0]?.id || null;
  const chamber = session?.chambers.find((c) => c.id === id) ?? session?.chambers[0];
  return { chamberId: id, chamber, doctor: session?.doctor };
}

/** The print profile to use: the chamber's default, else the built-in layout on the chamber's paper (A4 or A5). */
export async function profileConfig(chamberId: string | null, paper?: string | null): Promise<PrintProfileConfig> {
  const p = await resolveDefaultProfile(chamberId).catch(() => null);
  return p?.config ?? builtInConfig(paper);
}

/**
 * Visit actions: select a patient, save (sign), print, send SMS, start over.
 * Each one checks what it needs and says what is missing in plain words.
 */
export function useVisitActions() {
  const { doc, ui, visit, doctorId } = useEditor();
  const { session } = useAuth();
  const { chamberId, chamber, doctor } = useChamber();
  const { toast } = useToast();
  const { locale } = useLocale();

  return useMemo(() => {
    let chartStart = 0;
    const loadPast = async (patientId: string) => {
      visit.setPastRx([], true);
      try {
        const list = await api.prescriptionsForPatient(patientId);
        if (visit.patient?.id === patientId) visit.setPastRx(mergeLocalRx(patientId, list));
      } catch {
        if (visit.patient?.id === patientId) visit.setPastRx(mergeLocalRx(patientId, []));
      }
    };

    const said = (text: string, dropped: string[]) => toast(dropped.length ? `${text}. ${leftOutText(dropped)}`.replace("..", ".") : text, dropped.length ? "err" : "ok");

    const copyPast = (past: RxContentV2, text: string) => {
      const { content, dropped } = allowedContent(past);
      said(text, dropped);
      const vitals = { ...doc.content.oe.vitals };
      doc.replace(content);
      for (const [k, v] of Object.entries(vitals)) if (v) doc.setVital(k as never, v);
    };

    const selectPatient = (p: Patient, queueRow: QueueRow | null = null) => {
      const prev = visit.patient;
      // Picking the same serial again must not wipe a just-saved Rx or drop previousId.
      if (prev?.id === p.id && !(visit.repeat?.patientId === p.id)) {
        if (queueRow) visit.queueRow = queueRow;
        if (chamberId) visit.chamberId = chamberId;
        visit.close();
        return;
      }
      // A new patient always starts a blank pad. Vitals from the previous
      // patient must not stay, even when nothing else was written.
      if (prev && prev.id !== p.id) {
        if (!visit.saved && doc.hasWriting) {
          void putDraft(doctorId, prev, doc.toContent());
          toast(`${prev.name}'s unsaved prescription is kept. Open ${prev.name} again to continue it.`, "ok");
        }
        doc.clear();
      } else if (visit.saved) {
        doc.clear();
      }
      visit.setPatient(p, queueRow, chamberId);
      rememberOpenVisit({ doctorId, chamberId, patientId: p.id });
      const copying = visit.repeat?.patientId === p.id;
      void getDraft(doctorId, p.id).then((d) => {
        if (visit.patient?.id !== p.id) return;
        // Chart Repeat already filled the pad: do not offer an older draft over it.
        if (copying) {
          visit.offerDraft(null);
          return;
        }
        visit.offerDraft(d && JSON.stringify(d.content) !== JSON.stringify(doc.toContent()) ? d : null);
      });
      for (const [k, v] of Object.entries(startingVitals(p, queueRow))) {
        if (!doc.content.oe.vitals[k as keyof typeof doc.content.oe.vitals]) doc.setVital(k as never, v);
      }
      const repeat = copying ? visit.repeat!.content : null;
      visit.startFrom(null);
      if (repeat) copyPast(repeat, "Prescription copied. Change what you need.");
      visit.close();
      void loadPast(p.id);
      // Opening a waiting patient brings them into the room: the queue shows them as "Now seeing"
      // and their appointment as "Room in". Whoever was in goes back to the front of the queue.
      if (queueRow && queueRow.status === "waiting" && chamberId) {
        void api.updateQueueStatus(queueRow.id, "current").catch(() => undefined);
      }
    };

    /** Header chamber changed: keep any unsaved writing, then drop the open visit. */
    const leaveOpenVisit = () => {
      if (!visit.patient) return;
      if (!visit.saved && doc.hasWriting) {
        void putDraft(doctorId, visit.patient, doc.toContent());
      }
      doc.clear();
      visit.setPatient(null);
      forgetOpenVisit(doctorId);
      ui.close();
    };

    const newPrescription = () => {
      if (visit.patient) void deleteDraft(doctorId, visit.patient.id);
      doc.clear();
      visit.setPatient(null);
      forgetOpenVisit(doctorId);
      visit.startFrom(null);
      ui.close();
      visit.open("patient");
    };

    const repeatLast = () => {
      const last = visit.lastVisit;
      if (!last) return;
      copyPast(contentFromPast(last), "Last visit copied. Change what you need.");
      visit.offerDraft(null);
    };

    /**
     * Opens a patient sent from their chart, by the same rules as the drawer:
     * today's serial when they have one, else fee and vitals first; with an
     * assistant at the desk the serial comes from the assistant.
     */
    const startFromChart = async ({ patient, repeat }: Handoff) => {
      const gen = ++chartStart;
      visit.startFrom(repeat ? { patientId: patient.id, content: repeat } : null);
      let queue: QueueRow[] = [];
      let queueFailed = false;
      const [queueResult] = await Promise.all([
        chamberId
          ? api.listQueue(chamberId).then(
              (rows) => ({ ok: true as const, rows }),
              () => ({ ok: false as const, rows: [] as QueueRow[] })
            )
          : Promise.resolve({ ok: true as const, rows: [] as QueueRow[] }),
        chamberId ? refreshChamberDeskStatus(chamberId) : null,
      ]);
      queue = queueResult.rows;
      queueFailed = !queueResult.ok;
      // StrictMode (and a second chart click) can start this twice; only the latest run may open the patient.
      if (gen !== chartStart) return;
      if (queueFailed) {
        visit.open("patient");
        toast("Could not load today’s serial. Try again.", "err");
        return;
      }
      const row = queue.find((r) => r.patientId === patient.id && r.status !== "done" && r.status !== "skipped");
      if (row) selectPatient(row.patient ?? patient, row);
      else if (chamberId && doctorDoesOwnIntake(chamberId)) visit.openIntake(patient);
      else {
        visit.open("patient");
        toast(`${patient.name} has no serial today. Ask the assistant for one, or mark the assistant absent.`, "err");
      }
    };

    /**
     * Coming back to the Rx editor should keep the patient who was open.
     * A finished serial still reopens, so the doctor can print again.
     */
    const resumeVisit = async () => {
      const remembered = readOpenVisit(doctorId, chamberId);
      if (!remembered) {
        visit.open("patient");
        return;
      }
      const gen = ++chartStart;
      let patient: Patient | null = null;
      try {
        patient = await api.getPatient(remembered.patientId);
      } catch {
        patient = null;
      }
      if (gen !== chartStart) return;
      if (!patient) {
        forgetOpenVisit(doctorId);
        visit.open("patient");
        return;
      }
      let row: QueueRow | null = null;
      if (chamberId) {
        try {
          const queue = await api.listQueue(chamberId);
          row =
            queue.find((r) => r.patientId === patient!.id && r.status !== "done" && r.status !== "skipped") ??
            queue.find((r) => r.patientId === patient!.id) ??
            null;
        } catch {
          row = null;
        }
      }
      if (gen !== chartStart) return;
      selectPatient(row?.patient ?? patient, row);
    };

    const isSavedNow = () => !!visit.saved && visit.saved.snapshot === JSON.stringify(doc.toContent());

    const save = async (): Promise<SavedRx | null> => {
      if (visit.busy) return null;
      if (!visit.patient) {
        toast("Select the patient first", "err");
        visit.open("patient");
        return null;
      }
      if (doc.isEmpty) {
        toast("The prescription is empty", "err");
        return null;
      }
      if (isSavedNow()) return visit.saved;
      // Checked here for online and offline saves alike. Covers a draft or open pad written before a block.
      const limitProblem = () => {
        const { dropped } = allowedLines(doc.content.rx);
        if (dropped.length) return `Blocked by the administrator: ${dropped.join(", ")}. Remove or replace to save.`;
        const features = getOrgPublicCached().features;
        const c = doc.content;
        if (features.eyeGlass === false && c.specialty?.["eye-glass"]) return "Eye glass is locked by the administrator. Remove it to save.";
        const dentalWriting =
          !!c.specialty?.["dental-chart"] ||
          [c.cc, c.oe.findings, c.dx, c.plan].some((rows) => rows?.some((row) => "teeth" in row && Array.isArray(row.teeth) && row.teeth.length));
        if (features.dentalChart === false && dentalWriting) return "Dental chart is locked by the administrator. Remove it to save.";
        if (features.dietChart === false && (c.diet?.length || c.specialty?.["diet-goals"])) return "Diet chart is locked by the administrator. Remove it to save.";
        if (features.physiotherapy === false && c.physio?.length) return "Physiotherapy is locked by the administrator. Remove it to save.";
        return rxLimitProblem(doc.content.rx);
      };
      visit.setBusy("save");
      try {
        if (limitProblem()) {
          // The limits may have been relaxed meanwhile.
          if (navigator.onLine !== false) await loadOrgPublic().catch(() => undefined);
          const problem = limitProblem();
          if (problem) {
            toast(problem, "err");
            ui.open("rx", "list");
            return null;
          }
        }
        const alerts = rxAlerts(visit.patient, doc.content);
        const stop = blocking(alerts);
        if (stop.length) {
          const { treatment } = stop[0];
          toast(`${stop[0].message}. Remove the medicine or give a reason in ${treatment ? "Oncology treatment" : "Rx"}.`, "err");
          if (treatment) ui.open("plan", "form:oncology-treatment", treatment.line);
          else ui.open("rx", "list");
          return null;
        }
        const warn = warnings(alerts);
        if (
          warn.length &&
          !(await getDialog().confirm(
            `Check before saving:\n\n${warn.map((w) => `• ${w.message}`).join("\n")}\n\nSave anyway?`,
            { title: "Check before saving", confirmText: "Save anyway" }
          ))
        ) {
          ui.open("rx", "list");
          return null;
        }
        const noDose = doc.content.rx.filter((l) => !l.dose.trim()).map((l) => l.brand);
        if (
          noDose.length &&
          !(await getDialog().confirm(`No dose for ${noDose.join(", ")}. Save anyway?`, {
            title: "Missing dose",
            confirmText: "Save anyway",
          }))
        ) {
          ui.open("rx", "list", doc.content.rx.findIndex((l) => !l.dose.trim()));
          return null;
        }
        if (!getOrgPublicCached().features.prescriptionSign) {
          toast("Saving prescriptions is locked by the administrator", "err");
          return null;
        }
        const content = doc.toContent();
        const signChamberId = visit.chamberId || chamberId;
        const previousId = visit.saved?.id;
        const previous = visit.saved ? (JSON.parse(visit.saved.snapshot) as typeof content) : undefined;
        // An earlier offline save must land first, or the server would keep two signed copies.
        if (previousId && pendingPrescriptionSign(previousId)) await flushPendingSign(previousId);
        const keepLocal = (saved: SavedRx) => {
          visit.setSaved(saved);
          void deleteDraft(doctorId, visit.patient!.id);
          content.rx.filter((l) => !fitsOneChild(visit.patient?.ageYears, l)).forEach(rememberDose);
          countUses(newUses(content, { previous, patient: visit.patient, knownNotes: notesInSection }));
          markQueueDoneLocal(visit);
          return saved;
        };
        const saveOffline = () => {
          const saved = finishOfflineSave({
            content,
            patient: visit.patient!,
            chamberId: signChamberId,
            queueRow: visit.queueRow,
            previousId,
          });
          keepLocal(saved);
          toast(
            `Saved on this computer. It will be sent when the connection returns. Verify code ${saved.verifyCode ?? "—"}.`,
            "ok"
          );
          void flush();
          return saved;
        };
        if (previousId && pendingPrescriptionSign(previousId)) return saveOffline();
        try {
          const rx = await api.signPrescription({
            ...signPayload(content, visit.patient.id, signChamberId),
            ...(previousId ? { previousId } : {}),
          });
          const saved: SavedRx = {
            id: rx.id,
            verifyCode: rx.verifyCode,
            shareToken: rx.shareToken,
            authoredOn: rx.authoredOn,
            snapshot: JSON.stringify(content),
          };
          keepLocal(saved);
          upsertLocalRx(rx);
          if (previousId) markLocalRxSuperseded(previousId);
          if (visit.queueRow) {
            try {
              await api.updateQueueStatus(visit.queueRow.id, "done");
            } catch (qErr) {
              if (isNetworkError(qErr)) enqueueQueueDone(visit.queueRow, visit.patient.id, signChamberId);
            }
          }
          const fu = rx.followUp;
          const fuText =
            fu?.status === "booked" && fu.date
              ? ` Follow-up booked for ${new Date(`${fu.date}T00:00:00`).toLocaleDateString([], { day: "numeric", month: "short" })}.`
              : fu?.status === "cancelled"
                ? " Follow-up cancelled."
                : "";
          toast(`Saved. Verify code ${rx.verifyCode ?? "—"}.${fuText}`, "ok");
          void flush();
          return saved;
        } catch (e) {
          if (!isNetworkError(e)) throw e;
          return saveOffline();
        }
      } catch (e) {
        toast(errText(e, "Could not save. Check the internet connection and try again."), "err");
        return null;
      } finally {
        visit.setBusy(null);
      }
    };

    const printChamberId = visit.chamberId || chamberId;
    const printChamber = session?.chambers.find((c) => c.id === printChamberId) ?? chamber;
    const sheet = (saved: SavedRx | null) =>
      printData({
        content: doc.toContent(),
        patient: visit.patient,
        doctor,
        chamber: printChamber,
        queueRow: visit.queueRow,
        saved,
        locale,
      });

    const print = async (saved: SavedRx | null) => {
      if (!getOrgPublicCached().features.print) {
        toast("Printing is locked by the administrator", "err");
        return;
      }
      try {
        await printWithProfile(await profileConfig(printChamberId, printChamber?.paperDefault), sheet(saved));
      } catch (e) {
        toast(errText(e, "Print failed"), "err");
      }
    };

    const saveAndPrint = async () => {
      const saved = await save();
      if (saved) {
        visit.close();
        await print(saved);
      }
    };

    const sendSms = async (phone: string) => {
      const to = phone.trim();
      if (!to) {
        toast("Enter the patient's mobile number", "err");
        return false;
      }
      if (!getOrgPublicCached().features.share) {
        toast("Sending is locked by the administrator", "err");
        return false;
      }
      const saved = await save();
      if (!saved) return false;
      visit.setBusy("sms");
      try {
        if (pendingPrescriptionSign(saved.id)) {
          await flush();
          if (pendingPrescriptionSign(saved.id)) {
            toast("Saved on this computer. Send the SMS after the connection returns.", "err");
            return false;
          }
        }
        await api.sharePrescription(saved.id, { channel: "sms", phone: to });
        toast(`SMS sent to ${to}`, "ok");
        return true;
      } catch (e) {
        toast(
          isNetworkError(e)
            ? "Saved. SMS needs the internet. Try again when the connection returns."
            : errText(e, "SMS could not be sent"),
          "err"
        );
        return false;
      } finally {
        visit.setBusy(null);
      }
    };

    /** Puts back the unsaved prescription found for this patient. */
    const restoreDraft = () => {
      const d = visit.draftOffer;
      if (!d) return;
      const { content, dropped } = allowedContent(d.content);
      doc.replace(content);
      visit.offerDraft(null);
      said("Unsaved prescription restored", dropped);
    };

    const discardDraft = () => {
      const d = visit.draftOffer;
      if (!d) return;
      void deleteDraft(doctorId, d.id);
      visit.offerDraft(null);
    };

    return { startFromChart, resumeVisit, leaveOpenVisit, selectPatient, newPrescription, repeatLast, save, print, saveAndPrint, sendSms, sheet, isSavedNow, restoreDraft, discardDraft };
  }, [doc, ui, visit, doctorId, chamberId, chamber, doctor, session, toast, locale]);
}
