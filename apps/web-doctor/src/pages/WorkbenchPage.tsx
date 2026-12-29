import { onSignal, poll } from "../lib/realtime";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import * as api from "../api/client";
import type { MedicineHit, Patient, QueueRow, RxLineDraft } from "../api/types";
import { ChipHoverPop } from "../components/ChipHoverPop";
import { ClinicalToolsDock } from "../components/ClinicalToolsDock";
import { ConflictPanel } from "../components/ConflictPanel";
import { DictationMic } from "../components/DictationMic";
import { DoseScheduleStrip } from "../components/DoseScheduleStrip";
import { PharmaSpotlight } from "../components/PharmaSpotlight";
import { SectionTip } from "../components/SectionTip";
import { SoloPatientIntake } from "../components/SoloPatientIntake";
import { useAuth } from "../lib/auth";
import {
  doctorDoesOwnIntake,
  refreshChamberDeskStatus,
  subscribeChamberDesk,
} from "../lib/chamberAssistantPref";
import { cdssBlockingAlerts, evaluateCdss } from "../lib/cdss";
import {
  clearDoctorSignature,
  fileToSignatureDataUrl,
  isAyeshaRahmanDoctor,
  loadDoctorSignature,
  saveDoctorSignature,
  installSampleAyeshaRahmanSignature,
} from "../lib/doctorSignature";
import { localRxForPatient, upsertLocalPatient, upsertLocalRx } from "../lib/ehr";
import { openExternal } from "../lib/desktop";
import { filterFollowUpsDue, followUpLabel } from "../lib/followUps";
import {
  inferLabFlag,
  LAB_QUICK,
  suggestedConditionsFromLabs,
} from "../lib/labHints";
import * as metrics from "../lib/metrics";
import { printPad } from "../lib/padPrint";
import {
  computePedDose,
  isPediatricAge,
  PED_LIQUID_STRENGTHS,
} from "../lib/pedDose";
import {
  deletePersonalTemplate,
  loadPersonalTemplates,
  savePersonalTemplate,
  type PersonalTemplate,
} from "../lib/personalTemplates";
import {
  applyLastUsed,
  loadPrefs,
  rememberLastUsed,
  rememberPhrases,
  rememberRecent,
  toggleFavorite,
} from "../lib/prefs";
import { canonicalizeDose, defaultDoseForForm } from "../lib/doseSchedule";
import {
  FREQ_OPTIONS,
  formatDurationDays,
  formatFrequency,
  normalizeFrequency,
} from "../lib/frequency";
import {
  ADVICE_PAIRS,
  DAY_CHIPS,
  FOLLOWUP_CHIPS,
  INSTR_CHIPS,
  RX_TEMPLATES,
  addDaysIso,
  templateById,
  type RxTemplate,
} from "../lib/rxTemplates";
import { getOrgPublicCached, loadOrgPublic, subscribeOrgPublic } from "../lib/orgControls";
import { flagLabel, useLocale, useT } from "../lib/i18n";
import { useToast } from "../lib/toast";
import { loadVisitFlowPrefs, saveVisitFlowPrefs } from "../lib/visitFlow";
import { buildWhatsAppShareUrl } from "../lib/whatsappShare";
import {
  enqueue,
  flush,
  getStatus,
  isAuthError,
  isNetworkError,
  listConflicts,
} from "../sync/engine";

const ALLERGY_QUICK = ["NKDA", "Penicillin", "Sulfa", "NSAID", "Aspirin"] as const;
const CONDITION_QUICK = ["Pregnancy", "Lactation", "CKD", "Hepatic impairment"] as const;

function newLine(hit?: MedicineHit): RxLineDraft {
  const form = hit?.form || "";
  let line: RxLineDraft = {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    medicineId: hit?.medicineId,
    brand: hit?.brand || "",
    generic: hit?.generic || "",
    strength: hit?.strength || "",
    form,
    dose: defaultDoseForForm(form),
    frequency: "Once daily",
    durationDays: 5,
    instruction: "After food",
    instructionBn: "খাবারের পরে",
  };
  if (hit?.medicineId) line = applyLastUsed(hit.medicineId, line, form);
  line = {
    ...line,
    frequency: normalizeFrequency(line.frequency),
    dose: canonicalizeDose(line.dose, form),
  };
  return line;
}

function isTypingTarget(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName || "";
  if (/INPUT|TEXTAREA|SELECT/.test(tag)) return true;
  return !!el.isContentEditable;
}

/** Alt+M while focused → click the Mic in the same .field */
function dictationHotkey(e: KeyboardEvent<HTMLElement>) {
  if (!(e.altKey && (e.key === "m" || e.key === "M"))) return;
  const mic = e.currentTarget.closest(".field")?.querySelector<HTMLButtonElement>(".voice-mic");
  if (!mic || mic.disabled) return;
  e.preventDefault();
  mic.click();
}

export function WorkbenchPage() {
  const { session, refresh, setChamber } = useAuth();
  const { toast } = useToast();
  const { locale, setLocale } = useLocale();
  const tr = useT();
  const chamberId = session?.activeChamberId || "";
  const chamber = session?.chambers.find((c) => c.id === chamberId) || session?.chambers[0];

  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [selected, setSelected] = useState<QueueRow | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [complaint, setComplaint] = useState("");
  const [clinicalHistory, setClinicalHistory] = useState("");
  const [onExamination, setOnExamination] = useState("");
  const [investigations, setInvestigations] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [advice, setAdvice] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [quickFillOpen, setQuickFillOpen] = useState(false);
  const [lines, setLines] = useState<RxLineDraft[]>([]);
  const [drugQ, setDrugQ] = useState("");
  const [drugBusy, setDrugBusy] = useState(false);
  const [drugLimit, setDrugLimit] = useState(12);
  const [hits, setHits] = useState<MedicineHit[]>([]);
  const [signing, setSigning] = useState(false);
  const [lastShare, setLastShare] = useState<{ url: string; code?: string; id?: string } | null>(
    null
  );
  const [paper, setPaper] = useState<"a5" | "a4">("a5");
  const [helpOpen, setHelpOpen] = useState(false);
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [clinicalToolsOpen, setClinicalToolsOpen] = useState(false);
  const [forceCdss, setForceCdss] = useState(false);
  const [prefsTick, setPrefsTick] = useState(0);
  const [orgTick, setOrgTick] = useState(0);
  const [history, setHistory] = useState<ReturnType<typeof localRxForPatient>>([]);
  const [labs, setLabs] = useState<api.LabObservation[]>([]);
  const [labName, setLabName] = useState("");
  const [labValue, setLabValue] = useState("");
  const [labUnit, setLabUnit] = useState("");
  const [labBusy, setLabBusy] = useState(false);
  const [assistantPrefTick, setAssistantPrefTick] = useState(0);
  const [patientSectionOpen, setPatientSectionOpen] = useState(false);
  const [visitPrefs, setVisitPrefs] = useState(() => loadVisitFlowPrefs());
  const [signature, setSignature] = useState(() => loadDoctorSignature());
  const [personalTpls, setPersonalTpls] = useState<PersonalTemplate[]>(() =>
    loadPersonalTemplates()
  );
  const [followUps, setFollowUps] = useState<ReturnType<typeof filterFollowUpsDue>>([]);
  const [pedMgPerKg, setPedMgPerKg] = useState("15");
  const [pedLiquid, setPedLiquid] = useState("");
  const [pedHint, setPedHint] = useState("");
  const [otherChamberHits, setOtherChamberHits] = useState<Array<{ id: string; name: string; count: number }>>(
    []
  );
  const [customAllergy, setCustomAllergy] = useState("");
  const [customFlag, setCustomFlag] = useState("");
  const sigInputRef = useRef<HTMLInputElement | null>(null);
  const selectGenRef = useRef(0);
  const selectedRef = useRef(selected);
  const queueRef = useRef(queue);
  const alertsLenRef = useRef(0);
  const onSignRef = useRef<(opts?: { forceCdss?: boolean }) => Promise<void>>(async () => undefined);
  const applyTemplateRef = useRef<(id: string) => Promise<void>>(async () => undefined);
  const selectRowRef = useRef<(row: QueueRow, idxDelta?: number) => Promise<void>>(async () => undefined);

  const cdssAll = useMemo(
    () => evaluateCdss(patient, lines, { labs }),
    [patient, lines, labs]
  );
  const alerts = useMemo(
    () => cdssBlockingAlerts(patient, lines, { labs }),
    [patient, lines, labs]
  );
  const labFlagSuggestions = useMemo(() => {
    if (!patient) return [] as string[];
    const suggested = suggestedConditionsFromLabs(labs);
    const have = new Set((patient.conditions || []).map((c) => c.toLowerCase()));
    return suggested.filter((s) => !have.has(s.toLowerCase()));
  }, [patient, labs]);
  const prefs = useMemo(() => loadPrefs(), [prefsTick]);
  const chamberSoloIntake = useMemo(
    () => doctorDoesOwnIntake(chamberId),
    [chamberId, assistantPrefTick]
  );

  useEffect(() => {
    // Always keep Patient collapsed after a patient is on the pad.
    if (patient) setPatientSectionOpen(false);
  }, [patient?.id]);

  useEffect(() => {
    // New chamber → stay collapsed (doctor expands only when needed).
    setPatientSectionOpen(false);
  }, [chamberId]);

  const refreshQueue = useCallback(
    async (opts?: { quiet?: boolean }): Promise<QueueRow[]> => {
      if (!chamberId) {
        setQueue([]);
        setOtherChamberHits([]);
        return [];
      }
      try {
        const rows = await api.listQueue(chamberId);
        setQueue(rows);
        // If this chamber is empty, find which assigned chamber holds today's queue.
        if (!rows.length && session?.chambers?.length) {
          const others = session.chambers.filter((c) => c.id !== chamberId);
          const hits: Array<{ id: string; name: string; count: number }> = [];
          for (const c of others) {
            try {
              const q = await api.listQueue(c.id);
              if (q.length) hits.push({ id: c.id, name: c.name, count: q.length });
            } catch {
              /* ignore */
            }
          }
          setOtherChamberHits(hits);
          if (!opts?.quiet && hits.length) {
            toast(
              `Today’s queue is on ${hits.map((h) => `${h.name} (${h.count})`).join(", ")} — switch chamber to match Assistant`,
              "ok"
            );
          }
        } else {
          setOtherChamberHits([]);
        }
        return rows;
      } catch (ex) {
        // Background poll must stay silent — otherwise a transient proxy/cache glitch
        // (or API restart) paints a red toast every 20s forever.
        if (!opts?.quiet) {
          toast(ex instanceof Error ? ex.message : "Queue load failed", "err");
        }
        return [];
      }
    },
    [chamberId, toast, session?.chambers]
  );

  useEffect(() => {
    void refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    if (!chamberId) return;
    void refreshChamberDeskStatus(chamberId).then(() => setAssistantPrefTick((n) => n + 1));
  }, [chamberId]);

  useEffect(() => subscribeChamberDesk(() => setAssistantPrefTick((n) => n + 1)), []);

  // Quiet queue + desk-status refresh (assistant creates should appear quickly).
  useEffect(() => {
    if (!chamberId) return;
    const tick = () => {
      void refreshQueue({ quiet: true });
      void refreshChamberDeskStatus(chamberId);
    };
    const stops = [poll(tick, { live: 30_000, offline: 8_000 }), onSignal(["queue"], tick)];
    const onFocus = () => tick();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      stops.forEach((stop) => stop());
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [chamberId, refreshQueue]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const rows = await api.listMyPrescriptions(80);
        if (!cancelled) setFollowUps(filterFollowUpsDue(rows));
      } catch (ex) {
        if (!cancelled) {
          setFollowUps([]);
          toast(ex instanceof Error ? ex.message : "Follow-up list failed", "err");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chamberId, lastShare?.id, toast]);

  useEffect(() => {
    void loadOrgPublic().then(() => setOrgTick((n) => n + 1));
    return subscribeOrgPublic(() => setOrgTick((n) => n + 1));
  }, []);

  useEffect(() => {
    if (chamber?.paperDefault === "a4" || chamber?.paperDefault === "a5") {
      setPaper(chamber.paperDefault);
    }
  }, [chamber?.paperDefault]);

  // Demo seed doctor: always keep Ayesha's sample handwritten mark ready for pad print.
  useEffect(() => {
    const name = session?.doctor?.name;
    if (!isAyeshaRahmanDoctor(name)) return;
    setSignature(installSampleAyeshaRahmanSignature());
  }, [session?.doctor?.name]);

  useEffect(() => {
    setDrugLimit(12);
  }, [drugQ]);

  useEffect(() => {
    if (!drugQ.trim()) {
      setHits([]);
      setDrugBusy(false);
      return;
    }
    if (!getOrgPublicCached().features.medicineSearch) {
      setHits([]);
      setDrugBusy(false);
      return;
    }
    let cancelled = false;
    setDrugBusy(true);
    const t = window.setTimeout(() => {
      api
        .searchMedicines(drugQ.trim(), drugLimit)
        .then((rows) => {
          if (cancelled) return;
          setHits(rows);
        })
        .catch((err) => {
          if (cancelled) return;
          setHits([]);
          const msg = err instanceof Error ? err.message : "Medicine search failed";
          toast(
            /locked by Super Admin/i.test(msg)
              ? "Medicine search is locked by Super Admin"
              : msg,
            "err"
          );
        })
        .finally(() => {
          if (!cancelled) setDrugBusy(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [drugQ, drugLimit, toast]);

  async function applyAllergies(next: string[]) {
    if (!patient) return;
    const cleaned = next.map((a) => a.trim()).filter(Boolean);
    const unique = [...new Set(cleaned)];
    try {
      const updated = await api.updatePatient(patient.id, { allergies: unique });
      if (updated) {
        setPatient(updated);
        upsertLocalPatient(updated);
        toast(
          unique.length === 0
            ? "Allergies cleared"
            : unique.includes("NKDA")
              ? "Marked NKDA"
              : `Allergies: ${unique.join(", ")}`,
          "ok"
        );
      }
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not save allergies", "err");
    }
  }

  function toggleAllergyChip(label: string) {
    if (!patient) return;
    const cur = [...(patient.allergies || [])];
    if (label === "NKDA") {
      void applyAllergies(["NKDA"]);
      return;
    }
    const withoutNkda = cur.filter((a) => a.toUpperCase() !== "NKDA");
    const idx = withoutNkda.findIndex((a) => a.toLowerCase() === label.toLowerCase());
    if (idx >= 0) withoutNkda.splice(idx, 1);
    else withoutNkda.push(label);
    void applyAllergies(withoutNkda);
  }

  async function applyConditions(next: string[]) {
    if (!patient) return;
    const cleaned = next.map((a) => a.trim()).filter(Boolean);
    const unique = [...new Set(cleaned)];
    try {
      const updated = await api.updatePatient(patient.id, { conditions: unique });
      if (updated) {
        setPatient(updated);
        upsertLocalPatient(updated);
        toast(unique.length ? `Flags: ${unique.join(", ")}` : "Clinical flags cleared", "ok");
      }
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not save flags", "err");
    }
  }

  function toggleConditionChip(label: string) {
    if (!patient) return;
    const cur = [...(patient.conditions || [])];
    const idx = cur.findIndex((a) => a.toLowerCase() === label.toLowerCase());
    if (idx >= 0) cur.splice(idx, 1);
    else cur.push(label);
    void applyConditions(cur);
  }

  function addCustomAllergy() {
    if (!patient) return;
    const label = customAllergy.trim();
    if (!label) {
      toast("Type a rare allergy name first", "err");
      return;
    }
    if (label.toUpperCase() === "NKDA") {
      void applyAllergies(["NKDA"]);
      setCustomAllergy("");
      return;
    }
    const cur = (patient.allergies || []).filter((a) => a.toUpperCase() !== "NKDA");
    if (cur.some((a) => a.toLowerCase() === label.toLowerCase())) {
      toast("Allergy already on chart", "info");
      setCustomAllergy("");
      return;
    }
    void applyAllergies([...cur, label]);
    setCustomAllergy("");
  }

  function addCustomFlag() {
    if (!patient) return;
    const label = customFlag.trim();
    if (!label) {
      toast("Type a flag name first", "err");
      return;
    }
    const cur = [...(patient.conditions || [])];
    if (cur.some((a) => a.toLowerCase() === label.toLowerCase())) {
      toast("Flag already on chart", "info");
      setCustomFlag("");
      return;
    }
    void applyConditions([...cur, label]);
    setCustomFlag("");
  }

  async function refreshLabs(patientId: string) {
    try {
      setLabs(await api.listPatientLabs(patientId));
    } catch {
      setLabs([]);
    }
  }

  async function addLabRow() {
    if (!patient) return;
    const name = labName.trim();
    const value = labValue.trim();
    const unit = labUnit.trim();
    if (!name || !value) {
      toast("Lab name and value required", "err");
      return;
    }
    const flag = inferLabFlag(name, value, unit || undefined) || undefined;
    setLabBusy(true);
    try {
      const row = await api.createPatientLab(patient.id, {
        name,
        value,
        unit: unit || undefined,
        flag,
      });
      setLabs((prev) => [row, ...prev]);
      setLabName("");
      setLabValue("");
      setLabUnit("");
      toast(
        flag ? `Lab attached · flag ${flag}` : "Lab result attached",
        "ok"
      );
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Lab save failed", "err");
    } finally {
      setLabBusy(false);
    }
  }

  async function applySuggestedLabFlag(label: string) {
    if (!patient) return;
    const next = [...(patient.conditions || [])];
    if (!next.some((c) => c.toLowerCase() === label.toLowerCase())) next.push(label);
    await applyConditions(next);
  }

  async function afterSignShareAndNext(share: {
    url: string;
    code?: string;
    id?: string;
    patientPhone?: string | null;
    patientName?: string | null;
  }) {
    const prefsFlow = loadVisitFlowPrefs();
    if (prefsFlow.autoWhatsApp && share.url && getOrgPublicCached().features.share && getOrgPublicCached().features.whatsapp !== false) {
      const hasPhone = !!String(share.patientPhone || "").trim();
      if (hasPhone) {
        const wa = buildWhatsAppShareUrl({
          phone: share.patientPhone,
          shareUrl: share.url,
          verifyCode: share.code,
          patientName: share.patientName,
        });
        if (wa) void openExternal(wa);
      } else if (prefsFlow.whatsAppWithoutPhone) {
        // Explicit opt-in: open draft WA without a prefilled number.
        const wa = buildWhatsAppShareUrl({
          phone: null,
          shareUrl: share.url,
          verifyCode: share.code,
          patientName: share.patientName,
        });
        if (wa) void openExternal(wa);
      }
      // else: no phone → skip WhatsApp / link forward (print + share URL on pad remain)
    }
    if (!prefsFlow.autoNextPatient || !chamberId) return;
    const rows = await refreshQueue();
    const doneId = selected?.id;
    const waiting = rows.filter((r) => {
      const st = String(r.status).toLowerCase();
      return st === "waiting" || st === "called";
    });
    const next =
      waiting.find((r) => r.id !== doneId) ||
      waiting[0] ||
      null;
    if (next) {
      toast(`Next · ${next.patient?.name || "patient"} #${next.serial}`, "ok");
      await selectRow(next);
    }
  }

  async function selectRow(row: QueueRow, idxDelta = 0) {
    const list = queue.length ? queue : [row];
    let target = row;
    if (idxDelta !== 0) {
      const i = list.findIndex((q) => q.id === (selected?.id || row.id));
      const next = list[i + idxDelta];
      if (!next) return;
      target = next;
    }
    const gen = ++selectGenRef.current;
    setSelected(target);
    setPatient(null);
    setLabs([]);
    setLastShare(null);
    setForceCdss(false);
    setComplaint("");
    setClinicalHistory("");
    setOnExamination("");
    setInvestigations("");
    setDiagnosis("");
    setAdvice("");
    setFollowUp("");
    setLines([]);
    setDrugQ("");
    setHits([]);
    try {
      // Always fetch full patient chart — queue payload can be thin / stale for allergies.
      let p: Patient | null = null;
      try {
        p = await api.getPatient(target.patientId);
      } catch (ex) {
        if (gen !== selectGenRef.current) return;
        if (isAuthError(ex)) {
          toast(ex instanceof Error ? ex.message : "Session expired", "err");
          return;
        }
        // Network-only fallback to thin queue embed (no chronicMeds).
        if (isNetworkError(ex) && target.patient) {
          p = target.patient;
          toast("Offline — using queue chart (allergies may be incomplete)", "err");
        } else {
          toast(ex instanceof Error ? ex.message : "Patient load failed", "err");
          return;
        }
      }
      if (gen !== selectGenRef.current) return;
      setPatient(p);
      if (p) {
        upsertLocalPatient(p);
        metrics.startVisit(p.id);
        setHistory(localRxForPatient(p.id));
        void refreshLabs(p.id);
        try {
          const remote = await api.prescriptionsForPatient(p.id);
          if (gen !== selectGenRef.current) return;
          setHistory(remote);
        } catch {
          /* keep local */
        }
      }
      // Promote waiting/called into consult; leave current/done alone.
      const st = String(target.status).toLowerCase();
      if (st === "waiting" || st === "called") {
        await api.updateQueueStatus(target.id, "current");
        if (gen !== selectGenRef.current) return;
        await refreshQueue();
      }
    } catch (ex) {
      if (gen !== selectGenRef.current) return;
      toast(ex instanceof Error ? ex.message : "Patient load failed", "err");
    }
  }

  function addHit(hit: MedicineHit) {
    if (!patient) {
      toast("Select a patient from today’s queue first, then add medicines", "err");
      return;
    }
    const maxLines = getOrgPublicCached().maxRxLines;
    if (lines.length >= maxLines) {
      toast(`Super Admin limit: max ${maxLines} medicine lines per Rx`, "err");
      return;
    }
    rememberRecent(hit.medicineId);
    setLines((prev) => [...prev, newLine(hit)]);
    setDrugQ("");
    setHits([]);
    setPrefsTick((n) => n + 1);
    metrics.track("drug_add", { medicineId: hit.medicineId });
  }

  function resolveTemplate(id: string): RxTemplate | PersonalTemplate | null {
    return templateById(id) || personalTpls.find((t) => t.id === id) || null;
  }

  async function applyTemplate(id: string) {
    const tpl = resolveTemplate(id);
    if (!tpl) return;
    if (!patient) {
      toast("Select a patient from today’s queue first, then apply a template", "err");
      return;
    }
    setComplaint(tpl.chiefComplaint);
    setDiagnosis(tpl.diagnosis);
    // Single patient-advice field (lifestyle). Medicine instructions stay on Rx lines.
    setAdvice(
      locale === "bn"
        ? tpl.adviceBn || tpl.advice
        : tpl.advice || tpl.adviceBn
    );
    setFollowUp(tpl.followUpDays ? addDaysIso(tpl.followUpDays) : "");
    const added: RxLineDraft[] = [];
    const missing: string[] = [];
    for (const m of tpl.meds) {
      try {
        const found = await api.searchMedicines(m.query, 3);
        const hit = found[0];
        if (hit) {
          const base = newLine(hit);
          added.push({
            ...base,
            dose: canonicalizeDose(m.dose || base.dose, hit.form),
            frequency: normalizeFrequency(m.frequency),
            durationDays: m.durationDays,
            instruction: m.instruction,
            instructionBn: m.instructionBn || "",
          });
        } else {
          missing.push(m.query);
        }
      } catch (err) {
        missing.push(m.query);
        toast(err instanceof Error ? err.message : "Medicine search failed", "err");
      }
    }
    // Always replace lines so a failed catalog search cannot leave leftover meds.
    setLines(added);
    metrics.track("template_apply", { templateId: id, added: added.length });
    if (missing.length && !added.length) {
      toast(
        `Template medicines not in catalog (${missing.join(", ")}). Re-seed DGDA drugs or search manually.`,
        "err"
      );
    } else if (missing.length) {
      toast(`Template applied · missing: ${missing.join(", ")}`, "info");
    } else {
      toast(`Template: ${tpl.label}`, "ok");
    }
  }

  function onSavePersonalTemplate() {
    if (!lines.length) {
      toast("Add medicines before saving a personal template", "err");
      return;
    }
    const label = window.prompt("Name this template (saved on this PC)", diagnosis || complaint || "My Rx");
    if (label == null) return;
    let days: number | null = null;
    if (followUp && /^\d{4}-\d{2}-\d{2}$/.test(followUp)) {
      const target = new Date(`${followUp}T00:00:00`);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      days = Math.max(0, Math.round((target.getTime() - today.getTime()) / 86_400_000));
    }
    const tpl = savePersonalTemplate({
      label,
      chiefComplaint: complaint,
      diagnosis,
      advice,
      adviceBn: "",
      followUpDays: Number.isFinite(days as number) ? days : null,
      lines,
    });
    setPersonalTpls(loadPersonalTemplates());
    toast(`Saved template · ${tpl.label}`, "ok");
  }

  async function onSignatureFile(file: File | null) {
    if (!file) return;
    try {
      const dataUrl = await fileToSignatureDataUrl(file);
      const saved = saveDoctorSignature(dataUrl, session?.doctor?.name);
      setSignature(saved);
      toast("Signature saved — it will print on the pad", "ok");
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Signature upload failed", "err");
    }
  }

  function applyPedDoseToFirstLine() {
    if (!patient?.weightKg) {
      toast("Add patient weight (kg) first", "err");
      return;
    }
    const mg = Number(pedMgPerKg);
    const liquid = pedLiquid ? Number(pedLiquid) : null;
    const result = computePedDose({
      weightKg: patient.weightKg,
      mgPerKg: mg,
      liquidMgPer5ml: liquid,
    });
    if (!result) {
      toast("Check mg/kg (and weight)", "err");
      return;
    }
    setPedHint(result.detail);
    if (!lines.length) {
      toast(`Suggested: ${result.doseText} — add a medicine, then Apply again`, "info");
      return;
    }
    setLines((prev) =>
      prev.map((l, i) => (i === 0 ? { ...l, dose: result.doseText } : l))
    );
    toast(`Dose set on first line · ${result.doseText}`, "ok");
  }

  async function printSigned(rxMeta: {
    id: string;
    authoredOn?: string;
    shareToken?: string;
    verifyCode?: string;
  }) {
    if (!patient) return;
    if (!getOrgPublicCached().features.print) {
      toast("Pad print is locked by Super Admin", "err");
      return;
    }
    try {
      await printPad({
        patient: patient as unknown as Record<string, unknown>,
        meds: lines as unknown as Array<Record<string, unknown>>,
        diagnosis,
        advice,
        adviceBn: "",
        complaint,
        clinicalHistory,
        onExamination,
        investigations,
        labs,
        followUp,
        chamber: chamber as unknown as Record<string, unknown>,
        doctor: session?.doctor as unknown as Record<string, unknown>,
        queueRow: selected as unknown as Record<string, unknown>,
        rxMeta,
        paper,
        locale,
      });
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Print failed", "err");
    }
  }

  async function onSign(opts?: { forceCdss?: boolean }) {
    if (!getOrgPublicCached().features.prescriptionSign) {
      toast("Prescription signing is locked by Super Admin", "err");
      return;
    }
    if (!patient || !chamberId) {
      toast("Select a queue patient first", "err");
      return;
    }
    if (!lines.length) {
      toast("Add at least one medicine", "err");
      return;
    }
    if (alerts.length && !(opts?.forceCdss || forceCdss)) {
      toast("CDSS alerts present — confirm override or fix lines", "err");
      return;
    }
    setSigning(true);
    rememberPhrases(complaint, diagnosis);
    lines.forEach((l) => {
      if (l.medicineId) rememberLastUsed(l.medicineId, l);
    });
    setPrefsTick((n) => n + 1);

    const linePayload = lines.map((l) => ({
      medicineId: l.medicineId,
      brand: l.brand,
      generic: l.generic,
      strength: l.strength,
      dose: l.dose,
      frequency: formatFrequency(l.frequency, locale),
      duration: formatDurationDays(l.durationDays, locale),
      instructions: locale === "bn" ? l.instructionBn || l.instruction : l.instruction,
      instructionsBn: l.instructionBn || undefined,
    }));

    try {
      const rx = await api.signPrescription({
        patientId: patient.id,
        chamberId,
        chiefComplaint: complaint,
        diagnosis,
        advice,
        adviceBn: "",
        followUpDate: followUp || undefined,
        lines: linePayload,
      });
      if (selected) {
        try {
          await api.updateQueueStatus(selected.id, "done");
        } catch (qErr) {
          if (isNetworkError(qErr)) {
            enqueue("queue.upsert", {
              id: selected.id,
              chamberId: selected.chamberId || chamberId,
              patientId: patient.id,
              serial: selected.serial,
              status: "done",
              feeBdt: selected.feeBdt,
            });
          }
        }
      }
      upsertLocalRx(rx);
      const url = rx.shareToken ? api.patientShareUrl(rx.shareToken) : "";
      const sharePayload = {
        url,
        code: rx.verifyCode,
        id: rx.id,
        patientPhone: patient.phone,
        patientName: patient.name,
      };
      setLastShare({ url, code: rx.verifyCode, id: rx.id });
      toast(`Signed · verify ${rx.verifyCode || "—"}`, "ok");
      metrics.endVisit({ rxId: rx.id, mode: "api" });
      await printSigned({
        id: rx.id,
        authoredOn: rx.authoredOn,
        shareToken: rx.shareToken,
        verifyCode: rx.verifyCode,
      });
      void flush();
      await afterSignShareAndNext(sharePayload);
    } catch (ex) {
      if (!isNetworkError(ex)) {
        toast(ex instanceof Error ? ex.message : "Sign failed", "err");
        return;
      }
      const rxId = crypto.randomUUID();
      const shareToken = crypto.randomUUID().replace(/-/g, "");
      const verifyCode = (`V${Date.now().toString(36)}${Math.random().toString(36)}`)
        .slice(0, 8)
        .toUpperCase();
      const now = new Date().toISOString();
      // Do not patient.upsert on offline Rx sign — a full replace with thin/empty
      // allergies can wipe the server chart. Queue patients already exist server-side.
      enqueue("prescription.sign", {
        id: rxId,
        patientId: patient.id,
        chamberId,
        chiefComplaint: complaint,
        diagnosis,
        advice,
        adviceBn: "",
        followUpDate: followUp || undefined,
        signedAt: now,
        shareToken,
        verifyCode,
        lines: linePayload,
        updatedAt: now,
      });
      if (selected) {
        enqueue("queue.upsert", {
          id: selected.id,
          chamberId: selected.chamberId || chamberId,
          patientId: patient.id,
          serial: selected.serial,
          status: "done",
          feeBdt: selected.feeBdt,
          updatedAt: now,
        });
      }
      upsertLocalRx({
        id: rxId,
        patientId: patient.id,
        chamberId,
        status: "signed",
        chiefComplaint: complaint,
        diagnosis,
        advice,
        adviceBn: "",
        followUpDate: followUp,
        authoredOn: now,
        shareToken,
        verifyCode,
        lines: api.storedLines(linePayload),
        medications: lines.map((l) => ({
          drugId: l.medicineId || l.key,
          medicineId: l.medicineId,
          brand: l.brand,
          generic: l.generic,
          strength: l.strength,
          dose: l.dose,
          frequency: formatFrequency(l.frequency, locale),
          durationDays: l.durationDays,
          instruction: l.instruction,
          instructionBn: l.instructionBn || "",
        })),
      });
      const offlineUrl = api.patientShareUrl(shareToken);
      setLastShare({ url: offlineUrl, code: verifyCode, id: rxId });
      toast("Server unreachable — signed into sync outbox", "err");
      metrics.endVisit({ rxId, mode: "offline" });
      await printSigned({ id: rxId, authoredOn: now, shareToken, verifyCode });
      void flush();
      await afterSignShareAndNext({
        url: offlineUrl,
        code: verifyCode,
        id: rxId,
        patientPhone: patient.phone,
        patientName: patient.name,
      });
    } finally {
      setSigning(false);
    }
  }

  selectedRef.current = selected;
  queueRef.current = queue;
  alertsLenRef.current = alerts.length;
  onSignRef.current = onSign;
  applyTemplateRef.current = applyTemplate;
  selectRowRef.current = selectRow;

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void onSignRef.current();
        return;
      }
      if (isTypingTarget(e.target)) {
        metrics.noteKeystroke();
        return;
      }
      if (e.key === "?" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setHelpOpen(true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("drug-search")?.focus();
      }
      if (e.key === "n" || e.key === "j") {
        e.preventDefault();
        const cur = selectedRef.current;
        const q = queueRef.current;
        if (cur) void selectRowRef.current(cur, 1);
        else if (q[0]) void selectRowRef.current(q[0]);
      }
      if (e.key === "p" || e.key === "k") {
        e.preventDefault();
        const cur = selectedRef.current;
        if (cur) void selectRowRef.current(cur, -1);
      }
      if (/^[1-9]$/.test(e.key)) {
        const tpl = RX_TEMPLATES[Number(e.key) - 1];
        if (tpl) {
          e.preventDefault();
          void applyTemplateRef.current(tpl.id);
        }
      }
      if (e.key === "y" || e.key === "Y") {
        if (alertsLenRef.current) {
          e.preventDefault();
          setForceCdss(true);
          void onSignRef.current({ forceCdss: true });
        }
      }
      if (e.key === "Escape") {
        setHelpOpen(false);
        setConflictsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const conflictCount = listConflicts().filter(
    (c) => c.resolution === "server_wins" || c.resolution === "dead_letter"
  ).length;

  return (
    <div className="workbench">
      <aside className="panel panel-queue">
        <div className="panel-head">
          <h2 style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            {tr("todaysQueue")} <SectionTip tipId="queue" locale={locale} />
          </h2>
          <button className="btn btn-secondary btn-sm" type="button" onClick={() => void refreshQueue()}>
            {tr("refresh")}
          </button>
        </div>
        <div className="panel-body">
          {!chamberId ? (
            <p className="muted empty-hint">{tr("noChamber")}</p>
          ) : queue.length === 0 ? (
            <div className="empty-hint">
              <p className="muted" style={{ margin: 0 }}>
                {chamberSoloIntake ? tr("emptyQueueSolo") : tr("emptyQueue")}
                {chamber ? (
                  <>
                    {" "}
                    {tr("active")}: <strong>{chamber.name}</strong>
                  </>
                ) : null}
              </p>
              {otherChamberHits.length ? (
                <div className="queue-other-chamber" style={{ marginTop: 10 }}>
                  <p style={{ margin: "0 0 8px", fontWeight: 600, color: "var(--brand)" }}>
                    Today’s patients are on another chamber — match Assistant:
                  </p>
                  <div className="actions-row" style={{ flexWrap: "wrap", gap: 6 }}>
                    {otherChamberHits.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setChamber(h.id);
                          toast(`Chamber · ${h.name}`, "ok");
                        }}
                      >
                        {h.name} · {h.count}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <ul className="queue-list">
              {queue.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className={`queue-item ${selected?.id === row.id ? "active" : ""}`}
                    onClick={() => void selectRow(row)}
                  >
                    <div>
                      <span className="serial">#{row.serial}</span> · {row.status}
                    </div>
                    <strong>{row.patient?.name || tr("patient")}</strong>
                    <div className="muted small">{row.checkedInAt}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {followUps.length ? (
            <div className="followup-due" style={{ marginTop: 12 }}>
              <div className="chip-row">
                <span className="chip-label">
                  {tr("followUps")} <SectionTip tipId="followUp" locale={locale} />
                </span>
                <span className="muted small">{tr("dueUpcoming")}</span>
              </div>
              <ul className="muted small" style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {followUps.slice(0, 8).map((fu) => (
                  <li key={fu.id}>
                    <strong>{fu.patientName}</strong> · {fu.followUpDate} ·{" "}
                    {followUpLabel(fu.daysUntil)}
                    {fu.diagnosis ? ` · ${fu.diagnosis}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        <div className="panel-brand">
          <PharmaSpotlight key={orgTick} variant="workbench" />
        </div>
        <div className="panel-foot">
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setHelpOpen(true)}>
            {tr("shortcuts")}
          </button>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setConflictsOpen(true)}>
            {tr("conflicts")} ({conflictCount || getStatus().lastConflicts})
          </button>
        </div>
      </aside>

      <section className="panel panel-rx">
        <div className="panel-head">
          <h2>{tr("prescription")}</h2>
          <div className="panel-head-tools">
            <span className="clinical-tools-launch">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                title={tr("clinicalToolsTitle")}
                onClick={() => setClinicalToolsOpen(true)}
              >
                {tr("clinicalTools")}
              </button>
              <SectionTip tipId="clinicalTools" locale={locale} />
            </span>
            <label className="field field-inline">
              <span>
                {tr("pad")} <SectionTip tipId="pad" locale={locale} />
              </span>
              <select
                value={paper}
                onChange={(e) => {
                  const next = e.target.value === "a4" ? "a4" : "a5";
                  setPaper(next);
                  const ch = chamber;
                  if (!ch?.id) return;
                  void api
                    .updateChamber(ch.id, { name: ch.name, paperDefault: next })
                    .then(() => refresh())
                    .then(() => toast(`Paper size · ${next.toUpperCase()} for ${ch.name}`, "ok"))
                    .catch((ex) =>
                      toast(ex instanceof Error ? ex.message : "Could not save paper size", "err")
                    );
                }}
              >
                <option value="a5">A5</option>
                <option value="a4">A4</option>
              </select>
            </label>
            <label className="field field-inline">
              <span>
                {tr("language")} <SectionTip tipId="language" locale={locale} />
              </span>
              <select
                value={locale}
                onChange={(e) => setLocale(e.target.value as "en" | "bn")}
              >
                <option value="en">{tr("langEn")}</option>
                <option value="bn">{tr("langBn")}</option>
              </select>
            </label>
            <div className="sig-upload" title="Handwritten signature for printed pad">
              <SectionTip tipId="signature" locale={locale} />
              <input
                ref={sigInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  e.target.value = "";
                  void onSignatureFile(f);
                }}
              />
              {signature?.dataUrl ? (
                <img className="sig-thumb" src={signature.dataUrl} alt="Your signature" />
              ) : null}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => sigInputRef.current?.click()}
              >
                {signature ? tr("changeSign") : tr("uploadSign")}
              </button>
              {signature ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    clearDoctorSignature();
                    setSignature(null);
                    toast("Signature cleared", "ok");
                  }}
                >
                  {tr("clear")}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <details
          className="patient-section"
          open={patientSectionOpen}
          onToggle={(e) => setPatientSectionOpen((e.target as HTMLDetailsElement).open)}
        >
          <summary className="patient-section-summary">
            <span className="patient-section-summary-label">
              {tr("patient")} <SectionTip tipId="patient" locale={locale} />
            </span>
            {patient ? (
              <span className="patient-section-summary-meta">
                <strong>{patient.name}</strong>
                <span className="muted">
                  {patient.ageYears != null ? `${patient.ageYears}y` : "—"} · {patient.sex || "—"}
                  {patient.weightKg != null ? ` · ${patient.weightKg} kg` : ""}
                  {patient.phone ? ` · ${patient.phone}` : ""}
                </span>
              </span>
            ) : (
              <span className="muted patient-section-summary-meta">{tr("patientSectionHint")}</span>
            )}
          </summary>
          <div className="patient-section-body">
            <SoloPatientIntake
              chamberId={chamberId}
              locale={locale}
              compact
              onModeChange={() => setAssistantPrefTick((n) => n + 1)}
              onQueued={(row) => {
                void (async () => {
                  await refreshQueue();
                  await selectRow(row);
                })();
              }}
            />
            {patient ? (
              <div className="patient-chip patient-chip-compact">
                <strong>{patient.name}</strong>
                <span>
                  {patient.ageYears != null ? `${patient.ageYears}y` : "—"} · {patient.sex || "—"}
                  {patient.weightKg != null ? ` · ${patient.weightKg} kg` : ""}
                </span>
                <span>{patient.phone || tr("noPhone")}</span>
                {patient.allergies?.length ? (
                  <span className="error">
                    {tr("allergies")}: {patient.allergies.join(", ")}
                  </span>
                ) : (
                  <span className="muted">{tr("noAllergies")}</span>
                )}
              </div>
            ) : (
              <p className="muted empty-hint" style={{ margin: "6px 0 0" }}>
                {tr("selectPatient")}
              </p>
            )}
          </div>
        </details>

        {patient && isPediatricAge(patient.ageYears) ? (
          <div className="ped-dose-row" style={{ marginTop: 8, marginBottom: 10 }}>
            <div className="chip-row">
              <span className="chip-label">
                {tr("pedDose")} <SectionTip tipId="pedDose" locale={locale} />
              </span>
              <span className="muted small">
                {patient.weightKg != null
                  ? `${tr("pedDoseHintKg")} · ${patient.weightKg} kg`
                  : tr("pedDoseNeedWeight")}
              </span>
            </div>
            <div className="actions-row">
              <input
                className="header-select"
                style={{ width: 72 }}
                value={pedMgPerKg}
                onChange={(e) => setPedMgPerKg(e.target.value)}
                aria-label="mg per kg"
                title="mg/kg"
                placeholder="mg/kg"
              />
              <select
                className="header-select"
                style={{ minWidth: 160 }}
                value={pedLiquid}
                onChange={(e) => setPedLiquid(e.target.value)}
                aria-label="Liquid strength"
              >
                <option value="">{tr("tabletMgOnly")}</option>
                {PED_LIQUID_STRENGTHS.map((s) => (
                  <option key={s.label} value={String(s.mgPer5ml)}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={patient.weightKg == null}
                onClick={() => applyPedDoseToFirstLine()}
              >
                {tr("apply1stLine")}
              </button>
            </div>
            {pedHint ? <p className="muted small" style={{ margin: "4px 0 0" }}>{pedHint}</p> : null}
          </div>
        ) : null}

        {patient ? (
          <div className="chip-row section-toolbar" style={{ marginBottom: 10 }}>
            <span className="chip-label">
              {tr("allergies")} <SectionTip tipId="allergies" locale={locale} />
            </span>
            <div className="seg-group" role="group" aria-label="Quick allergies">
              {ALLERGY_QUICK.map((label) => {
                const active =
                  label === "NKDA"
                    ? (patient.allergies || []).some((a) => a.toUpperCase() === "NKDA")
                    : (patient.allergies || []).some(
                        (a) => a.toLowerCase() === label.toLowerCase()
                      );
                const chip = (
                  <button
                    type="button"
                    className={`chip ${active ? "active" : ""}`}
                    title={
                      label === "NKDA"
                        ? tr("nkdaExpand")
                        : "Doctor-only — assistants cannot edit allergies"
                    }
                    aria-label={label === "NKDA" ? tr("nkdaExpand") : label}
                    onClick={() => toggleAllergyChip(label)}
                  >
                    {label}
                  </button>
                );
                if (label === "NKDA") {
                  return (
                    <ChipHoverPop
                      key={label}
                      label={tr("nkdaAbbrev")}
                      expand={tr("nkdaExpand")}
                    >
                      {chip}
                    </ChipHoverPop>
                  );
                }
                return (
                  <button
                    key={label}
                    type="button"
                    className={`chip ${active ? "active" : ""}`}
                    title="Doctor-only — assistants cannot edit allergies"
                    onClick={() => toggleAllergyChip(label)}
                  >
                    {label}
                  </button>
                );
              })}
              {(patient.allergies || []).length ? (
                <button
                  type="button"
                  className="chip"
                  title="Clear allergy list"
                  onClick={() => void applyAllergies([])}
                >
                  {tr("clear")}
                </button>
              ) : null}
            </div>
            <input
              className="chip-inline-input"
              placeholder={tr("rareAllergyPh")}
              value={customAllergy}
              onChange={(e) => setCustomAllergy(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomAllergy();
                }
              }}
              aria-label="Add custom allergy"
            />
            <button type="button" className="chip" onClick={() => addCustomAllergy()}>
              {tr("addAllergy")}
            </button>
            {(patient.allergies || []).filter((a) => a.toUpperCase() !== "NKDA").length ? (
              <div className="chip-row" style={{ width: "100%", marginTop: 2 }}>
                <span className="chip-label">{tr("onChart")}</span>
                <div className="seg-group" role="group" aria-label="Saved allergies">
                  {(patient.allergies || [])
                    .filter((a) => a.toUpperCase() !== "NKDA")
                    .map((a) => (
                      <button
                        key={a}
                        type="button"
                        className="chip active"
                        title="Click to remove"
                        onClick={() =>
                          void applyAllergies(
                            (patient.allergies || []).filter((x) => x.toLowerCase() !== a.toLowerCase())
                          )
                        }
                      >
                        {a} ×
                      </button>
                    ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {patient ? (
          <div className="chip-row section-toolbar" style={{ marginBottom: 10 }}>
            <span className="chip-label">
              {tr("flags")} <SectionTip tipId="flags" locale={locale} />
            </span>
            <div className="seg-group" role="group" aria-label="Clinical flags for CDSS">
              {CONDITION_QUICK.map((label) => {
                const active = (patient.conditions || []).some(
                  (a) => a.toLowerCase() === label.toLowerCase()
                );
                return (
                  <button
                    key={label}
                    type="button"
                    className={`chip ${active ? "active" : ""}`}
                    title="Doctor-only clinical flags (pregnancy / renal / hepatic)"
                    onClick={() => toggleConditionChip(label)}
                  >
                    {flagLabel(locale, label)}
                  </button>
                );
              })}
            </div>
            <input
              className="chip-inline-input"
              placeholder={tr("customFlagPh")}
              value={customFlag}
              onChange={(e) => setCustomFlag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomFlag();
                }
              }}
              aria-label="Add custom clinical flag"
            />
            <button type="button" className="chip" onClick={() => addCustomFlag()}>
              {tr("addFlag")}
            </button>
            {(patient.conditions || []).length ? (
              <div className="chip-row" style={{ width: "100%" }}>
                <span className="chip-label">{tr("onChart")}</span>
                <div className="seg-group" role="group" aria-label="Saved clinical flags">
                  {(patient.conditions || []).map((a) => (
                    <button
                      key={a}
                      type="button"
                      className="chip active"
                      title="Click to remove"
                      onClick={() => toggleConditionChip(a)}
                    >
                      {flagLabel(locale, a)} ×
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {patient?.chronicMeds?.length ? (
          <div className="chip-row section-toolbar" style={{ marginBottom: 10 }}>
            <span className="chip-label">
              {tr("chronic")} <SectionTip tipId="chronic" locale={locale} />
            </span>
            <div className="seg-group" role="group" aria-label="Chronic medicines">
              {patient.chronicMeds.map((line) => (
                <button
                  key={line}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setDrugQ(line.split(" ")[0] || line);
                    metrics.track("chronic_add", { line });
                  }}
                >
                  {line}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <details
          className="quick-fill"
          open={quickFillOpen}
          onToggle={(e) => setQuickFillOpen((e.target as HTMLDetailsElement).open)}
        >
          <summary className="quick-fill-summary">
            {tr("visitPresets")}
            <SectionTip tipId="visitPresets" locale={locale} />
            <span className="muted small">{tr("visitPresetsHint")}</span>
          </summary>
          <div className="quick-fill-body">
            <div className="quick-fill-presets" role="group" aria-label="Visit presets">
              {RX_TEMPLATES.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  className="chip"
                  title={`Key ${i + 1}`}
                  onClick={() => void applyTemplate(t.id)}
                >
                  <span className="mono">{i + 1}</span> {t.label}
                </button>
              ))}
              {personalTpls.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="chip"
                  title="Personal preset (this PC) — right-click to delete"
                  onClick={() => void applyTemplate(t.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (!window.confirm(`Delete preset “${t.label}”?`)) return;
                    setPersonalTpls(deletePersonalTemplate(t.id));
                    toast("Preset deleted", "ok");
                  }}
                >
                  ★ {t.label}
                </button>
              ))}
            </div>
            <div className="quick-fill-save">
              <button
                type="button"
                className="chip"
                title="Save current complaint/diagnosis/meds as a personal preset"
                onClick={() => onSavePersonalTemplate()}
              >
                {tr("saveMine")}
              </button>
            </div>
          </div>
        </details>

        <div className="rx-compose">
          <div className="rx-compose-clinical">
            <label className="field">
              <div className="field-head">
                <span>
                  {tr("chiefComplaint")} <SectionTip tipId="complaint" locale={locale} />
                </span>
                <DictationMic
                  value={complaint}
                  onTranscript={setComplaint}
                  label="Dictate complaint"
                  sttMode="chrome"
                  preferLang={locale === "bn" ? "bn-BD" : "en-US"}
                />
              </div>
              <input
                value={complaint}
                list="complaint-suggest"
                onChange={(e) => setComplaint(e.target.value)}
                onKeyDown={dictationHotkey}
              />
              <datalist id="complaint-suggest">
                {prefs.complaints.slice(0, 8).map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="field">
              <div className="field-head">
                <span>
                  {tr("history")} <SectionTip tipId="history" locale={locale} />
                </span>
                <DictationMic
                  value={clinicalHistory}
                  onTranscript={setClinicalHistory}
                  label="Dictate history"
                  sttMode="chrome"
                  preferLang={locale === "bn" ? "bn-BD" : "en-US"}
                />
              </div>
              <textarea
                rows={2}
                value={clinicalHistory}
                onChange={(e) => setClinicalHistory(e.target.value)}
                onKeyDown={dictationHotkey}
                placeholder={tr("historyPh")}
              />
            </label>
            <label className="field">
              <div className="field-head">
                <span>
                  {tr("onExamination")} <SectionTip tipId="onExam" locale={locale} />
                </span>
                <DictationMic
                  value={onExamination}
                  onTranscript={setOnExamination}
                  label="Dictate examination"
                  sttMode="chrome"
                  preferLang={locale === "bn" ? "bn-BD" : "en-US"}
                />
              </div>
              <textarea
                rows={2}
                value={onExamination}
                onChange={(e) => setOnExamination(e.target.value)}
                onKeyDown={dictationHotkey}
                placeholder={tr("onExamPh")}
              />
            </label>
            <label className="field">
              <div className="field-head">
                <span>
                  {tr("diagnosis")} <SectionTip tipId="diagnosis" locale={locale} />
                </span>
                <DictationMic
                  value={diagnosis}
                  onTranscript={setDiagnosis}
                  label="Dictate diagnosis"
                  sttMode="chrome"
                  preferLang={locale === "bn" ? "bn-BD" : "en-US"}
                />
              </div>
              <input
                value={diagnosis}
                list="dx-suggest"
                onChange={(e) => setDiagnosis(e.target.value)}
                onKeyDown={dictationHotkey}
              />
              <datalist id="dx-suggest">
                {prefs.diagnoses.slice(0, 8).map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="field">
              <div className="field-head">
                <span>
                  {tr("investigation")} <SectionTip tipId="investigation" locale={locale} />
                </span>
              </div>
              <div className="seg-group" role="group" aria-label="Quick investigations" style={{ marginBottom: 6 }}>
                {["CBC", "RBS", "HbA1c", "Creatinine", "ECG", "CXR", "USG", "Urine R/E", "LFT", "Lipid"].map(
                  (inv) => (
                    <button
                      key={inv}
                      type="button"
                      className="chip chip-sm"
                      title={`Add ${inv} to investigations`}
                      onClick={() => {
                        setInvestigations((prev) => {
                          const p = (prev || "").trim();
                          if (!p) return inv;
                          if (p.toLowerCase().split(/[\n,;]+/).some((x) => x.trim().toLowerCase() === inv.toLowerCase()))
                            return p;
                          return `${p}, ${inv}`;
                        });
                      }}
                    >
                      {inv}
                    </button>
                  )
                )}
              </div>
              <textarea
                rows={2}
                value={investigations}
                onChange={(e) => setInvestigations(e.target.value)}
                placeholder={tr("investigationPh")}
              />
            </label>

            {patient ? (
              <div className="clinical-labs">
                <div className="chip-row">
                  <span className="chip-label">
                    {tr("labs")} <SectionTip tipId="labs" locale={locale} />
                  </span>
                  <span className="muted small">
                    {labs.length
                      ? `${labs.length} ${tr("labsFeed")}`
                      : tr("labsNone")}
                  </span>
                </div>
                {labFlagSuggestions.length ? (
                  <div className="chip-row" style={{ marginBottom: 6 }}>
                    <span className="chip-label">{tr("fromLabs")}</span>
                    <div className="seg-group" role="group" aria-label="Suggested clinical flags">
                      {labFlagSuggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          className="chip"
                          title="Apply suggested Flags from abnormal labs"
                          onClick={() => void applySuggestedLabFlag(s)}
                        >
                          + {s}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {labs.length ? (
                  <ul className="muted small" style={{ margin: "4px 0 8px", paddingLeft: 18 }}>
                    {labs.slice(0, 8).map((lab) => (
                      <li key={lab.id}>
                        <strong>{lab.name}</strong>: {lab.value}
                        {lab.unit ? ` ${lab.unit}` : ""}
                        {lab.flag ? ` · ${lab.flag}` : ""}
                        <span className="muted"> · {String(lab.observedAt).slice(0, 10)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="chip-row" style={{ marginBottom: 6 }}>
                  <span className="chip-label">{tr("quick")}</span>
                  <div className="seg-group" role="group" aria-label="Common lab tests">
                    {LAB_QUICK.map((q) => (
                      <button
                        key={q.name}
                        type="button"
                        className="chip chip-sm"
                        title={`${q.name} (${q.unit}) — fills name/unit; enter value then Attach`}
                        onClick={() => {
                          setLabName(q.name);
                          setLabUnit(q.unit);
                        }}
                      >
                        {q.name}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="chip-row lab-attach-row">
                  <input
                    className="chip-inline-input"
                    style={{ minWidth: "7.5rem", flexBasis: "8.5rem" }}
                    placeholder={tr("testName")}
                    value={labName}
                    onChange={(e) => setLabName(e.target.value)}
                    aria-label="Lab test name"
                  />
                  <input
                    className="chip-inline-input"
                    style={{ minWidth: "4.5rem", maxWidth: "6.5rem", flexBasis: "5.5rem" }}
                    placeholder={tr("value")}
                    value={labValue}
                    onChange={(e) => setLabValue(e.target.value)}
                    aria-label="Lab value"
                  />
                  <input
                    className="chip-inline-input"
                    style={{ minWidth: "3.5rem", maxWidth: "5.5rem", flexBasis: "4.5rem" }}
                    placeholder={tr("unit")}
                    value={labUnit}
                    onChange={(e) => setLabUnit(e.target.value)}
                    aria-label="Lab unit"
                  />
                  <button
                    className="chip"
                    type="button"
                    disabled={labBusy}
                    onClick={() => void addLabRow()}
                  >
                    {labBusy ? tr("saving") : tr("attachLab")}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="rx-compose-rx">
          <div>
            <label className="field">
              <div className="field-head">
                <span>
                  {tr("addMedicine")} <SectionTip tipId="medicine" locale={locale} />
                </span>
                <DictationMic
                  value={drugQ}
                  onTranscript={setDrugQ}
                  label="Dictate medicine search"
                  sttMode="drug"
                  preferLang="en-US"
                />
              </div>
              <input
                id="drug-search"
                value={drugQ}
                onChange={(e) => setDrugQ(e.target.value)}
                onKeyDown={dictationHotkey}
                disabled={!getOrgPublicCached().features.medicineSearch}
                placeholder={
                  !getOrgPublicCached().features.medicineSearch
                    ? tr("medSearchLocked")
                    : patient
                      ? tr("medSearchPh")
                      : tr("medSearchNoPatient")
                }
              />
            </label>
            {!getOrgPublicCached().features.medicineSearch && (
              <p className="muted small" style={{ margin: "4px 0 0" }}>
                {tr("medSearchLockedNote")}
              </p>
            )}
            {!patient && getOrgPublicCached().features.medicineSearch && (
              <p className="muted small" style={{ margin: "4px 0 0" }}>
                {tr("pickPatientNote")}
              </p>
            )}
            {drugQ.trim() && drugBusy && (
              <p className="muted small" style={{ margin: "4px 0 0" }}>
                {tr("searching")}
              </p>
            )}
            {drugQ.trim() &&
              !drugBusy &&
              hits.length === 0 &&
              getOrgPublicCached().features.medicineSearch && (
              <p className="muted small" style={{ margin: "4px 0 0" }}>
                {tr("noMatches")} (“{drugQ.trim()}”)
              </p>
            )}
            {hits.length > 0 && (
              <>
                <ul className="search-results">
                  {hits.map((h) => {
                    const fav = prefs.favorites.includes(h.medicineId);
                    return (
                      <li key={h.medicineId} className="search-hit">
                        <button type="button" className="search-hit-main" onClick={() => addHit(h)}>
                          <strong>{h.brand}</strong>
                          <span className="search-hit-meta">
                            {h.generic} {h.strength}
                            {h.form ? ` · ${h.form}` : ""}
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`search-hit-fav ${fav ? "is-fav" : ""}`}
                          title={fav ? "Remove favorite" : "Save favorite"}
                          aria-pressed={fav}
                          aria-label={fav ? "Remove favorite" : "Save favorite"}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            toggleFavorite(h.medicineId);
                            setPrefsTick((n) => n + 1);
                          }}
                        >
                          {fav ? "★" : "☆"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {hits.length >= drugLimit && drugLimit < 48 ? (
                  <button
                    type="button"
                    className="secondary search-more"
                    disabled={drugBusy}
                    onClick={() => setDrugLimit((n) => Math.min(48, n + 12))}
                  >
                    {tr("showMore")}
                  </button>
                ) : null}
              </>
            )}
          </div>

          <div className="rx-lines">
            {lines.length ? (
              <div className="chip-row" style={{ marginBottom: 2 }}>
                <span className="chip-label">
                  {tr("rxLines")} <SectionTip tipId="rxLines" locale={locale} />
                </span>
              </div>
            ) : null}
            {lines.map((line) => (
              <div className="rx-line" key={line.key}>
                <div>
                  <strong>{line.brand}</strong>
                  <div className="muted small">
                    {line.generic} {line.strength}
                  </div>
                </div>
                <div className="field rx-dose" style={{ margin: 0 }}>
                  <DictationMic
                    mode="text"
                    value={line.dose}
                    onTranscript={(next) =>
                      setLines((prev) =>
                        prev.map((l) => (l.key === line.key ? { ...l, dose: next } : l))
                      )
                    }
                    label="Dictate dose"
                    sttMode="chrome"
                  />
                  <input
                    aria-label="Dose"
                    value={line.dose}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) => (l.key === line.key ? { ...l, dose: e.target.value } : l))
                      )
                    }
                    onBlur={() =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, dose: canonicalizeDose(l.dose, l.form) }
                            : l
                        )
                      )
                    }
                    onKeyDown={dictationHotkey}
                  />
                </div>
                <select
                  className="rx-ctrl rx-freq-select"
                  aria-label="How often"
                  value={normalizeFrequency(line.frequency)}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l) =>
                        l.key === line.key
                          ? { ...l, frequency: normalizeFrequency(e.target.value) }
                          : l
                      )
                    )
                  }
                >
                  {FREQ_OPTIONS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {formatFrequency(f.value, locale)}
                    </option>
                  ))}
                  {!FREQ_OPTIONS.some((f) => f.value === normalizeFrequency(line.frequency)) &&
                  line.frequency ? (
                    <option value={normalizeFrequency(line.frequency)}>
                      {formatFrequency(line.frequency, locale)}
                    </option>
                  ) : null}
                </select>
                <input
                  className="rx-ctrl rx-days"
                  type="number"
                  min={1}
                  aria-label="Days"
                  title={formatDurationDays(line.durationDays, locale)}
                  value={line.durationDays}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l) =>
                        l.key === line.key
                          ? { ...l, durationDays: Number(e.target.value) || 1 }
                          : l
                      )
                    )
                  }
                />
                <button
                  className="btn btn-ghost rx-remove"
                  type="button"
                  onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                >
                  {tr("remove")}
                </button>
                <div className="rx-line-dose-sched">
                  <DoseScheduleStrip
                    value={line.dose}
                    locale={locale}
                    form={line.form}
                    onChange={(next) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, dose: canonicalizeDose(next, l.form) }
                            : l
                        )
                      )
                    }
                  />
                </div>
                <div className="chip-row rx-line-chips">
                  <div className="seg-group freq-seg seg-nowrap" role="group" aria-label="How often">
                    {FREQ_OPTIONS.slice(0, 4).map((f) => {
                      const active = normalizeFrequency(line.frequency) === f.value;
                      const label = formatFrequency(f.value, locale);
                      return (
                        <button
                          key={f.value}
                          type="button"
                          className={`chip chip-sm chip-freq ${active ? "active" : ""}`}
                          title={label}
                          onClick={() =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key ? { ...l, frequency: f.value } : l
                              )
                            )
                          }
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="seg-group seg-nowrap" role="group" aria-label="How many days">
                    {DAY_CHIPS.map((d) => {
                      const label = formatDurationDays(d, locale);
                      return (
                        <button
                          key={d}
                          type="button"
                          className={`chip chip-sm ${line.durationDays === d ? "active" : ""}`}
                          title={label}
                          onClick={() =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key ? { ...l, durationDays: d } : l
                              )
                            )
                          }
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="chip-row rx-line-instr">
                  <span className="chip-label">{tr("instr")}</span>
                  <div className="seg-group seg-nowrap" role="group" aria-label="Instructions">
                    {INSTR_CHIPS.map((c) => {
                      const label = locale === "bn" ? c.bn : c.en;
                      const active =
                        line.instruction === c.en ||
                        line.instructionBn === c.bn ||
                        (locale === "bn" ? line.instruction === c.bn : false);
                      return (
                        <button
                          key={c.en}
                          type="button"
                          className={`chip chip-sm ${active ? "active" : ""}`}
                          title={`${c.en} / ${c.bn}`}
                          onClick={() =>
                            setLines((prev) =>
                              prev.map((l) =>
                                l.key === line.key
                                  ? { ...l, instruction: c.en, instructionBn: c.bn }
                                  : l
                              )
                            )
                          }
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {cdssAll.length ? (
            <div className="banner" role="alert">
              <strong>CDSS</strong>
              <div>
                {cdssAll.map((a) => (
                  <div
                    key={a.id}
                    style={{
                      fontWeight: a.severity === "high" ? 600 : undefined,
                      opacity: a.severity === "info" ? 0.92 : 1,
                    }}
                  >
                    {a.message}
                  </div>
                ))}
              </div>
              {alerts.length ? (
                <label className="small">
                  <input
                    type="checkbox"
                    checked={forceCdss}
                    onChange={(e) => setForceCdss(e.target.checked)}
                  />{" "}
                  {tr("overrideCdss")}
                </label>
              ) : null}
            </div>
          ) : null}

          <div className="chip-row section-toolbar">
            <span className="chip-label">
              {tr("advice")} <SectionTip tipId="advice" locale={locale} />
            </span>
            <div className="seg-group" role="group" aria-label="Advice templates">
              {ADVICE_PAIRS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="chip"
                  onClick={() => setAdvice(locale === "bn" ? p.bn : p.en)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            <div className="field-head">
              <span>{tr("advice")}</span>
              <DictationMic
                value={advice}
                onTranscript={setAdvice}
                label="Dictate advice"
                sttMode="chrome"
                preferLang={locale === "bn" ? "bn-BD" : "en-US"}
              />
            </div>
            <textarea
              rows={2}
              value={advice}
              onChange={(e) => setAdvice(e.target.value)}
              onKeyDown={dictationHotkey}
              placeholder={
                locale === "bn"
                  ? "বিশ্রাম, খাদ্য, হাঁটা ইত্যাদি — ওষুধের নির্দেশনা Instr. চিপে"
                  : "Rest, diet, walk… — medicine instructions stay on each Rx line (Instr.)"
              }
            />
          </label>
          <div className="chip-row section-toolbar">
            <span className="chip-label">
              {tr("followUp")} <SectionTip tipId="followUp" locale={locale} />
            </span>
            <div className="seg-group" role="group" aria-label="Follow-up shortcuts">
              {FOLLOWUP_CHIPS.map((c) => (
                <button
                  key={String(c.days)}
                  type="button"
                  className="chip"
                  onClick={() => setFollowUp(c.days == null ? "" : addDaysIso(c.days))}
                >
                  {c.days == null ? tr("clear") : c.label}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            <span>{tr("followUpDate")}</span>
            <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          </label>

          <div className="chip-row" style={{ marginBottom: 8 }}>
            <span className="chip-label">{tr("afterSign")}</span>
            <div className="seg-group" role="group" aria-label="Visit flow after sign">
              <button
                type="button"
                className={`chip ${visitPrefs.autoWhatsApp ? "active" : ""}`}
                title="Open WhatsApp with Rx link after Sign+print"
                onClick={() =>
                  setVisitPrefs(saveVisitFlowPrefs({ autoWhatsApp: !visitPrefs.autoWhatsApp }))
                }
              >
                {tr("whatsApp")}
              </button>
              <button
                type="button"
                className={`chip ${visitPrefs.autoNextPatient ? "active" : ""}`}
                title="Open next waiting patient after Sign+print"
                onClick={() =>
                  setVisitPrefs(
                    saveVisitFlowPrefs({ autoNextPatient: !visitPrefs.autoNextPatient })
                  )
                }
              >
                {tr("nextPatient")}
              </button>
            </div>
          </div>
          <div className="actions-row">
            <SectionTip tipId="sign" locale={locale} />
            <button
              className="btn"
              type="button"
              disabled={
                !patient || signing || !getOrgPublicCached().features.prescriptionSign
              }
              title={
                !getOrgPublicCached().features.prescriptionSign
                  ? "Signing locked by Super Admin"
                  : !patient
                    ? "Select a patient from today’s queue first"
                    : signing
                      ? tr("signing")
                      : "Sign prescription and print pad"
              }
              onClick={() => void onSign()}
            >
              {signing ? tr("signing") : tr("signPrint")}
            </button>
            {lastShare?.url && getOrgPublicCached().features.share ? (
              <button
                className="btn btn-secondary"
                type="button"
                title={
                  String(patient?.phone || "").trim()
                    ? "Send SMS share + open link"
                    : "No patient phone — open link only (SMS not sent)"
                }
                onClick={() => {
                  const phone = String(patient?.phone || "").trim();
                  if (lastShare.id && phone) {
                    void api
                      .sharePrescription(lastShare.id, {
                        channel: "sms",
                        phone,
                      })
                      .then(() => toast("Share requested", "ok"))
                      .catch((ex) =>
                        toast(ex instanceof Error ? ex.message : "Share failed", "err")
                      );
                  } else if (!phone) {
                    toast("No patient phone — SMS not sent (link opened for you)", "ok");
                  }
                  void openExternal(lastShare.url);
                }}
              >
                {tr("shareOpenLink")}
              </button>
            ) : null}
            {lastShare?.url && getOrgPublicCached().features.share && getOrgPublicCached().features.whatsapp !== false ? (
              <button
                className="btn btn-secondary"
                type="button"
                title="Open WhatsApp with prescription link"
                onClick={() => {
                  window.dispatchEvent(new Event("cos:stop-dictation"));
                  const phone = String(patient?.phone || "").trim();
                  if (!phone && !loadVisitFlowPrefs().whatsAppWithoutPhone) {
                    toast("No patient phone — WhatsApp not opened", "err");
                    return;
                  }
                  const wa = buildWhatsAppShareUrl({
                    phone: phone || null,
                    shareUrl: lastShare.url,
                    verifyCode: lastShare.code,
                    patientName: patient?.name,
                  });
                  if (!wa) {
                    toast("Could not build WhatsApp link", "err");
                    return;
                  }
                  if (lastShare.id && phone) {
                    void api
                      .sharePrescription(lastShare.id, {
                        channel: "whatsapp",
                        phone,
                      })
                      .catch(() => undefined);
                  }
                  void openExternal(wa);
                  toast(phone ? "WhatsApp opened" : "WhatsApp opened (pick contact)", "ok");
                }}
              >
                {tr("whatsApp")}
              </button>
            ) : null}
            {lastShare?.url && !getOrgPublicCached().features.share ? (
              <span className="muted small">{tr("shareLocked")}</span>
            ) : null}
            {lastShare?.id ? (
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() =>
                  void printSigned({
                    id: lastShare.id!,
                    shareToken: lastShare.url.split("token=")[1],
                    verifyCode: lastShare.code,
                  })
                }
              >
                {tr("rePrint")}
              </button>
            ) : null}
          </div>

          {lastShare ? (
            <p className="muted small">
              {tr("verify")} <kbd>{lastShare.code || "—"}</kbd>
              {lastShare.url ? (
                <>
                  {" "}
                  · <a href={lastShare.url}>{lastShare.url}</a>
                </>
              ) : null}
            </p>
          ) : null}

          {history.length ? (
            <div className="visit-timeline">
              <h3 style={{ fontSize: "0.95rem", display: "inline-flex", alignItems: "center", gap: 6 }}>
                {tr("visitTimeline")} <SectionTip tipId="timeline" locale={locale} />
              </h3>
              <ol className="timeline-list muted small">
                {history.slice(0, 8).map((rx) => (
                  <li key={rx.id} className="timeline-item">
                    <div>
                      <strong>{String(rx.authoredOn).slice(0, 10)}</strong>
                      {" · "}
                      {rx.diagnosis || rx.chiefComplaint || "—"}
                      {rx.followUpDate ? ` · FU ${String(rx.followUpDate).slice(0, 10)}` : ""}
                      {" · "}
                      {(rx.medications || []).length}{" "}
                      {(rx.medications || []).length === 1 ? tr("med") : tr("meds")}
                      {rx.verifyCode ? ` · ${rx.verifyCode}` : ""}
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setComplaint(rx.chiefComplaint || "");
                        setClinicalHistory(
                          String((rx as { clinicalHistory?: string }).clinicalHistory || "")
                        );
                        setOnExamination(
                          String((rx as { onExamination?: string }).onExamination || "")
                        );
                        const inv = (rx as { investigations?: string | string[] }).investigations;
                        setInvestigations(
                          Array.isArray(inv) ? inv.join(", ") : String(inv || "")
                        );
                        setDiagnosis(rx.diagnosis || "");
                        setAdvice(rx.advice || rx.adviceBn || "");
                        if (rx.followUpDate) setFollowUp(String(rx.followUpDate).slice(0, 10));
                        setLines(
                          (rx.medications || []).map((m) => {
                            const formGuess = /mg\s*\/\s*ml|\/\s*ml/i.test(m.strength || "")
                              ? "Syrup"
                              : /inj/i.test(m.brand || "")
                                ? "Injection"
                                : "Tablet";
                            return {
                              key: `${m.drugId}-${Math.random().toString(16).slice(2)}`,
                              medicineId: m.medicineId,
                              brand: m.brand,
                              generic: m.generic,
                              strength: m.strength,
                              form: formGuess,
                              dose: canonicalizeDose(m.dose || "1", formGuess),
                              frequency: normalizeFrequency(m.frequency),
                              durationDays: m.durationDays,
                              instruction: m.instruction || "",
                              instructionBn: m.instructionBn || "",
                            };
                          })
                        );
                        metrics.track("rerx", { rxId: rx.id });
                        toast("Re-Rx loaded — review then Sign + print", "ok");
                      }}
                    >
                      {tr("reRx")}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}

          <pre className="metrics-pre muted small">{metrics.report()}</pre>
          </div>
        </div>
      </section>

      {helpOpen ? (
        <div className="wb-overlay" role="dialog" aria-modal="true">
          <div className="wb-overlay-card">
            <div className="actions-row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>{tr("keyboardShortcuts")}</h2>
              <button className="btn btn-ghost" type="button" onClick={() => setHelpOpen(false)}>
                {tr("close")}
              </button>
            </div>
            <table className="table">
              <tbody>
                <tr>
                  <td>
                    <kbd>N</kbd>/<kbd>J</kbd>
                  </td>
                  <td>{tr("shortcutNext")}</td>
                </tr>
                <tr>
                  <td>
                    <kbd>P</kbd>/<kbd>K</kbd>
                  </td>
                  <td>{tr("shortcutPrev")}</td>
                </tr>
                <tr>
                  <td>
                    <kbd>1</kbd>–<kbd>6</kbd>
                  </td>
                  <td>{tr("shortcutPreset")}</td>
                </tr>
                <tr>
                  <td>
                    <kbd>Ctrl</kbd>+<kbd>K</kbd>
                  </td>
                  <td>{tr("shortcutDrug")}</td>
                </tr>
                <tr>
                  <td>
                    <kbd>Y</kbd>
                  </td>
                  <td>{tr("shortcutCdss")}</td>
                </tr>
                <tr>
                  <td>
                    <kbd>Ctrl</kbd>+<kbd>Enter</kbd>
                  </td>
                  <td>{tr("shortcutSign")}</td>
                </tr>
                <tr>
                  <td>
                    <kbd>?</kbd>
                  </td>
                  <td>{tr("shortcutHelp")}</td>
                </tr>
                <tr>
                  <td>{tr("clinicalTools")}</td>
                  <td>{tr("shortcutTools")}</td>
                </tr>
              </tbody>
            </table>
            <p className="muted small">{tr("visitFlowPc")}</p>
            <label className="field field-check">
              <span>{tr("afterSign")}</span>
              <span className="field-check-control">
                <input
                  type="checkbox"
                  checked={visitPrefs.autoWhatsApp}
                  onChange={(e) =>
                    setVisitPrefs(saveVisitFlowPrefs({ autoWhatsApp: e.target.checked }))
                  }
                />
                <span className="field-check-caption">{tr("openWaAfterSign")}</span>
              </span>
            </label>
            <label className="field field-check">
              <span>{tr("afterSign")}</span>
              <span className="field-check-control">
                <input
                  type="checkbox"
                  checked={visitPrefs.autoNextPatient}
                  onChange={(e) =>
                    setVisitPrefs(saveVisitFlowPrefs({ autoNextPatient: e.target.checked }))
                  }
                />
                <span className="field-check-caption">{tr("openNextAfterSign")}</span>
              </span>
            </label>
            <label className="field field-check">
              <span>{tr("whatsApp")}</span>
              <span className="field-check-control">
                <input
                  type="checkbox"
                  checked={visitPrefs.whatsAppWithoutPhone}
                  onChange={(e) =>
                    setVisitPrefs(
                      saveVisitFlowPrefs({ whatsAppWithoutPhone: e.target.checked })
                    )
                  }
                />
                <span className="field-check-caption">{tr("waWithoutPhone")}</span>
              </span>
            </label>
            <p className="muted small">{tr("helpBlurb")}</p>
            <p className="muted small">{tr("phaseDMetrics")}</p>
            <pre className="metrics-pre">{metrics.report()}</pre>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                metrics.resetMetrics();
                toast("Metrics reset", "ok");
              }}
            >
              {tr("resetMetrics")}
            </button>
          </div>
        </div>
      ) : null}

      <ClinicalToolsDock
        open={clinicalToolsOpen}
        onClose={() => setClinicalToolsOpen(false)}
        patient={patient}
        locale={locale}
        chart={{
          complaint,
          history: clinicalHistory,
          onExamination,
          diagnosis,
          investigations,
          advice,
        }}
        onApplyChart={(next) => {
          if (next.complaint != null) setComplaint(next.complaint);
          if (next.history != null) setClinicalHistory(next.history);
          if (next.onExamination != null) setOnExamination(next.onExamination);
          if (next.diagnosis != null) setDiagnosis(next.diagnosis);
          if (next.investigations != null) setInvestigations(next.investigations);
          if (next.advice != null) setAdvice(next.advice);
          metrics.track("clinical_tools_apply", {});
        }}
        onToast={(msg, kind) => toast(msg, kind || "ok")}
      />

      <ConflictPanel open={conflictsOpen} onClose={() => setConflictsOpen(false)} />
    </div>
  );
}
