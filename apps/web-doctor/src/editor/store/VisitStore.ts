import { makeAutoObservable } from "mobx";
import type { Patient, Prescription, QueueRow } from "../../api/types";
import type { Draft } from "../../doctorData/drafts";

export type SavedRx = {
  id: string;
  verifyCode?: string;
  shareToken?: string;
  authoredOn: string;
  /** JSON of the content that was saved, to tell when the doctor edits after saving. */
  snapshot: string;
};

export type VisitDialog = "patient" | "patientNew" | "preview" | "sms" | "saveTemplate" | "templates" | null;

/**
 * The visit around the prescription: who the patient is, their past
 * prescriptions, what was saved, and which dialog is open. API calls live in
 * the components (`editor/visit/actions.ts`); this holds their results.
 */
export class VisitStore {
  patient: Patient | null = null;
  queueRow: QueueRow | null = null;
  pastRx: Prescription[] = [];
  pastRxLoading = false;
  saved: SavedRx | null = null;
  dialog: VisitDialog = null;
  busy: "save" | "sms" | null = null;
  /** An unsaved prescription found for this patient, offered for restore. */
  draftOffer: Draft | null = null;
  /** True from picking a patient until their draft has been looked up: autosave waits. */
  draftChecking = false;

  constructor() {
    makeAutoObservable(this, {}, { autoBind: true });
  }

  setPatient(patient: Patient | null, queueRow: QueueRow | null = null) {
    this.patient = patient;
    this.queueRow = queueRow;
    this.pastRx = [];
    this.saved = null;
    this.draftOffer = null;
    this.draftChecking = !!patient;
  }

  offerDraft(draft: Draft | null) {
    this.draftOffer = draft;
    this.draftChecking = false;
  }

  updatePatient(patient: Patient) {
    if (this.patient?.id === patient.id) this.patient = patient;
  }

  setPastRx(list: Prescription[], loading = false) {
    this.pastRx = list;
    this.pastRxLoading = loading;
  }

  setSaved(saved: SavedRx | null) {
    this.saved = saved;
  }

  open(dialog: VisitDialog) {
    this.dialog = dialog;
  }

  close() {
    this.dialog = null;
  }

  setBusy(busy: VisitStore["busy"]) {
    this.busy = busy;
  }

  get lastVisit(): Prescription | null {
    return this.pastRx[0] ?? null;
  }
}
