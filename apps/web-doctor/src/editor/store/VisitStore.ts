import { makeAutoObservable } from "mobx";
import type { Patient, Prescription, QueueRow } from "../../api/types";
import type { Draft } from "../../doctorData/drafts";
import type { RxContentV2 } from "../content";
import type { GroupContent, GroupSection } from "../../groups/apply";

/** What the group and template builder opens with. */
export type BuilderInit = {
  section: GroupSection;
  /** Set when editing one of the doctor's own groups. */
  id?: string;
  name?: string;
  content?: GroupContent;
};

export type SavedRx = {
  id: string;
  verifyCode?: string;
  shareToken?: string;
  authoredOn: string;
  /** JSON of the content that was saved, to tell when the doctor edits after saving. */
  snapshot: string;
};

export type VisitDialog = "patient" | "patientNew" | "preview" | "sms" | "builder" | null;

/**
 * The visit around the prescription: who the patient is, their past
 * prescriptions, what was saved, and which dialog is open. API calls live in
 * the components (`editor/visit/actions.ts`); this holds their results.
 */
export class VisitStore {
  patient: Patient | null = null;
  queueRow: QueueRow | null = null;
  /** Chamber the open visit was started in; header switches must not retarget the sign. */
  chamberId: string | null = null;
  pastRx: Prescription[] = [];
  pastRxLoading = false;
  saved: SavedRx | null = null;
  dialog: VisitDialog = null;
  busy: "save" | "sms" | null = null;
  /** An unsaved prescription found for this patient, offered for restore. */
  draftOffer: Draft | null = null;
  /** True from picking a patient until their draft has been looked up: autosave waits. */
  draftChecking = false;
  /** Chosen in the patient's chart: the drawer opens at this patient's fee and vitals. */
  intake: Patient | null = null;
  /** A past prescription to copy once its patient is selected. */
  repeat: { patientId: string; content: RxContentV2 } | null = null;
  /** The group or template being built or edited (dialog "builder"). */
  builder: BuilderInit | null = null;

  constructor() {
    makeAutoObservable(this, {}, { autoBind: true });
  }

  setPatient(patient: Patient | null, queueRow: QueueRow | null = null, chamberId: string | null = null) {
    this.patient = patient;
    this.queueRow = queueRow;
    this.chamberId = patient ? chamberId : null;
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

  /** Opens the builder for a new group or template, or to edit one. */
  openBuilder(init: BuilderInit) {
    this.builder = init;
    this.dialog = "builder";
  }

  /** A patient sent from their chart, with the prescription to repeat if one was chosen. */
  startFrom(repeat: VisitStore["repeat"]) {
    this.repeat = repeat;
  }

  openIntake(patient: Patient) {
    this.intake = patient;
    this.dialog = "patient";
  }

  close() {
    this.dialog = null;
    this.intake = null;
    this.builder = null;
  }

  setBusy(busy: VisitStore["busy"]) {
    this.busy = busy;
  }

  get lastVisit(): Prescription | null {
    return this.pastRx[0] ?? null;
  }
}
