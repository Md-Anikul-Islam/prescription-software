import { onSignal, poll } from "../../lib/realtime";
import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState, type FormEvent } from "react";
import * as api from "../../api/client";
import type { Patient, QueueRow } from "../../api/types";
import {
  doctorDoesOwnIntake,
  loadAssistantPresentToday,
  loadChamberAssistants,
  loadChamberHasAssistant,
  refreshChamberDeskStatus,
  setAssistantPresentToday,
  subscribeChamberDesk,
  type ChamberAssistantMode,
  type ChamberDeskAssistant,
} from "../../lib/chamberAssistantPref";
import { filterFollowUpsDue, followUpLabel, type FollowUpRow } from "../../lib/followUps";
import { getOrgPublicCached } from "../../lib/orgControls";
import { useToast } from "../../lib/toast";
import { useEditor } from "../store/context";
import { useChamber, useVisitActions } from "./actions";
import { patientFacts, shortDate } from "./pastVisit";

type Tab = "find" | "new";

const SEXES = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
];

type VitalsForm = { bp: string; pulse: string; tempC: string; spo2: string };

const emptyVitals = (): VitalsForm => ({ bp: "", pulse: "", tempC: "", spo2: "" });

/** Patient drawer: name the assigned assistant(s) on web and desktop. */
function assignedAssistantCopy(assistants: ChamberDeskAssistant[]): string {
  const names = assistants.map((a) => a.fullName.trim()).filter(Boolean);
  if (!names.length) return "Assigned to this chamber";
  if (names.length === 1) return `${names[0]} is assigned to this chamber.`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are assigned to this chamber.`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]} are assigned to this chamber.`;
}

function vitalsJson(v: VitalsForm): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  if (v.bp.trim()) out.bp = v.bp.trim();
  if (v.pulse.trim()) out.pulse = Number(v.pulse) || v.pulse.trim();
  if (v.tempC.trim()) out.tempC = Number(v.tempC) || v.tempC.trim();
  if (v.spo2.trim()) out.spo2 = Number(v.spo2) || v.spo2.trim();
  return Object.keys(out).length ? out : undefined;
}

/**
 * Patient drawer: today's queue, search, or register.
 * Full intake (new/find + serial + fee + vitals) only when this chamber has no
 * assistant, or the assistant is marked not present today. Otherwise the doctor
 * only opens waiting serials to prescribe — no serial slip / call-next flow.
 */
export const PatientDrawer = observer(function PatientDrawer() {
  const { visit } = useEditor();
  const open = visit.dialog === "patient" || visit.dialog === "patientNew";
  if (!open) return null;
  return <PatientDrawerOpen initialTab={visit.dialog === "patientNew" ? "new" : "find"} />;
});

const PatientDrawerOpen = observer(function PatientDrawerOpen({ initialTab }: { initialTab: Tab }) {
  const { visit } = useEditor();
  const { chamberId } = useChamber();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [prefTick, setPrefTick] = useState(0);
  const mode = chamberId ? loadChamberHasAssistant(chamberId) : ("unset" as ChamberAssistantMode);
  const present = chamberId ? loadAssistantPresentToday(chamberId) : null;
  const solo = chamberId ? doctorDoesOwnIntake(chamberId) : false;

  useEffect(() => subscribeChamberDesk(() => setPrefTick((n) => n + 1)), []);

  useEffect(() => {
    if (!chamberId) return;
    void refreshChamberDeskStatus(chamberId).then(() => setPrefTick((n) => n + 1));
  }, [chamberId]);

  useEffect(() => {
    if (!solo && tab === "new") setTab("find");
  }, [solo, tab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        visit.close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [visit]);

  const bump = () => setPrefTick((n) => n + 1);

  return (
    <div className="rxe-modal-root">
      <div className="rxe-backdrop" onClick={visit.close} />
      <div className="rxe-side-drawer" role="dialog" aria-modal="true" aria-labelledby="rxe-pd-title">
        <header className="rxe-side-drawer-head">
          <h2 id="rxe-pd-title">Patient</h2>
          <div className="rxe-panel-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "find"} className={tab === "find" ? "is-on" : ""} onClick={() => setTab("find")}>
              {solo ? "Find / start visit" : "Today’s serial"}
            </button>
            {solo && (
              <button type="button" role="tab" aria-selected={tab === "new"} className={tab === "new" ? "is-on" : ""} onClick={() => setTab("new")}>
                + New patient
              </button>
            )}
          </div>
          <button type="button" className="rxe-icon-btn" aria-label="Close" onClick={visit.close}>
            ×
          </button>
        </header>
        <div className="rxe-side-drawer-body">
          <ChamberIntakePrefs
            key={`${chamberId}-${prefTick}`}
            chamberId={chamberId}
            mode={mode}
            present={present}
            solo={solo}
            onChange={bump}
          />
          {tab === "find" ? <FindPatient solo={solo} onNew={() => setTab("new")} /> : solo ? <NewPatient /> : null}
        </div>
      </div>
    </div>
  );
});

function ChamberIntakePrefs({
  chamberId,
  mode,
  present,
  solo,
  onChange,
}: {
  chamberId: string | null;
  mode: ChamberAssistantMode;
  present: boolean | null;
  solo: boolean;
  onChange: () => void;
}) {
  if (!chamberId) {
    return <p className="rxe-muted rxe-intake-banner">Pick a chamber in the header first.</p>;
  }

  return (
    <div className="rxe-intake-prefs">
      <div className="rxe-field">
        <span>Assistant for this chamber</span>
        <p className="rxe-muted" style={{ margin: "4px 0 0" }}>
          {mode === "unset"
            ? "Loading desk status…"
            : mode === "yes"
              ? assignedAssistantCopy(loadChamberAssistants(chamberId))
              : "No assistant assigned — you can register / search"}
        </p>
      </div>
      {mode === "yes" && (
        <div className="rxe-field">
          <span>Assistant today (doctor marks this)</span>
          <div className="rxe-chips">
            <button
              type="button"
              className={`rxe-chip${present !== false ? " is-on" : ""}`}
              aria-pressed={present !== false}
              onClick={() => {
                if (getOrgPublicCached().features.assistantPresence === false) return;
                void setAssistantPresentToday(chamberId, true).then(() => onChange());
              }}
            >
              Present
            </button>
            <button
              type="button"
              className={`rxe-chip${present === false ? " is-on" : ""}`}
              aria-pressed={present === false}
              onClick={() => {
                if (getOrgPublicCached().features.assistantPresence === false) return;
                void setAssistantPresentToday(chamberId, false).then(() => onChange());
              }}
            >
              Absent today
            </button>
          </div>
        </div>
      )}
      <p className="rxe-muted rxe-intake-banner">
        {solo
          ? "Solo intake: register or find a patient, set fee and vitals, then prescribe."
          : "Assistant is present — pick a waiting serial. Mark Absent today to unlock register / search / +add."}
      </p>
    </div>
  );
}

function FeeVitalsFields({
  fee,
  setFee,
  vitals,
  setVitals,
}: {
  fee: string;
  setFee: (v: string) => void;
  vitals: VitalsForm;
  setVitals: (v: VitalsForm) => void;
}) {
  return (
    <>
      <label className="rxe-field">
        <span>Fee (BDT)</span>
        <input className="rxe-input" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="e.g. 800" />
      </label>
      <div className="rxe-field-row rxe-vitals-row">
        <label className="rxe-field">
          <span>BP</span>
          <input className="rxe-input" value={vitals.bp} onChange={(e) => setVitals({ ...vitals, bp: e.target.value })} placeholder="120/80" />
        </label>
        <label className="rxe-field">
          <span>Pulse</span>
          <input className="rxe-input" inputMode="numeric" value={vitals.pulse} onChange={(e) => setVitals({ ...vitals, pulse: e.target.value })} />
        </label>
        <label className="rxe-field">
          <span>Temp °C</span>
          <input className="rxe-input" inputMode="decimal" value={vitals.tempC} onChange={(e) => setVitals({ ...vitals, tempC: e.target.value })} />
        </label>
        <label className="rxe-field">
          <span>SpO₂</span>
          <input className="rxe-input" inputMode="numeric" value={vitals.spo2} onChange={(e) => setVitals({ ...vitals, spo2: e.target.value })} />
        </label>
      </div>
    </>
  );
}

function FindPatient({ solo, onNew }: { solo: boolean; onNew: () => void }) {
  const { selectPatient } = useVisitActions();
  const { chamberId } = useChamber();
  const { toast } = useToast();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Patient[]>([]);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpRow[]>([]);
  const { visit } = useEditor();
  const [pending, setPending] = useState<Patient | null>(visit.intake);
  const [fee, setFee] = useState("");
  const [vitals, setVitals] = useState<VitalsForm>(emptyVitals);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!chamberId) return;
    let live = true;
    const pull = () => {
      api
        .listQueue(chamberId)
        .then((list) => {
          if (!live) return;
          setQueue(list.filter((r) => r.status !== "done" && r.status !== "skipped" && r.patient));
        })
        .catch(() => {
          if (live) setQueue([]);
        });
    };
    pull();
    const stops = [poll(pull, { live: 30_000, offline: 8_000 }), onSignal(["queue"], pull)];
    const onFocus = () => pull();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      live = false;
      stops.forEach((stop) => stop());
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [chamberId]);

  useEffect(() => {
    let live = true;
    api
      .listMyPrescriptions(80)
      .then((list) => {
        if (live) setFollowUps(filterFollowUpsDue(list));
      })
      .catch(() => {
        if (live) setFollowUps([]);
      });
    return () => {
      live = false;
    };
  }, [chamberId]);

  const searchSeq = useRef(0);

  useEffect(() => {
    if (!solo) {
      setRows([]);
      setLoading(false);
      setError("");
      return;
    }
    const seq = ++searchSeq.current;
    let live = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      api
        .searchPatients(q.trim(), { page: 1, take: 20 })
        .then((res) => {
          if (!live || seq !== searchSeq.current) return;
          setRows(res.items);
          setPage(1);
          setPageCount(res.pageCount);
          setTotal(res.total);
          setError("");
        })
        .catch((e) => live && seq === searchSeq.current && (setRows([]), setError(e instanceof Error ? e.message : "Search failed")))
        .finally(() => live && seq === searchSeq.current && setLoading(false));
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, solo]);

  const more = () => {
    const seq = searchSeq.current;
    const query = q.trim();
    setLoading(true);
    api
      .searchPatients(query, { page: page + 1, take: 20 })
      .then((res) => {
        if (seq !== searchSeq.current) return;
        setRows((r) => [...r, ...res.items]);
        setPage(res.page);
        setPageCount(res.pageCount);
      })
      .finally(() => {
        if (seq === searchSeq.current) setLoading(false);
      });
  };

  const startSoloVisit = async (p: Patient) => {
    if (!chamberId) {
      toast("Pick a chamber first", "err");
      return;
    }
    if (getOrgPublicCached().features.queue === false) {
      toast("Queue intake locked by Super Admin", "err");
      return;
    }
    setBusy(true);
    try {
      const feeN = fee.trim() ? Number(fee) : undefined;
      const row = await api.createQueueItem({
        chamberId,
        patientId: p.id,
        feeBdt: feeN != null && Number.isFinite(feeN) ? feeN : undefined,
        vitalsJson: vitalsJson(vitals),
      });
      toast(`${p.name} · serial ${row.serial}`, "ok");
      selectPatient(p, row);
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not start visit", "err");
    } finally {
      setBusy(false);
    }
  };

  const query = q.trim().toLowerCase();
  const queueShown = queue.filter((r) => !query || `${r.patient?.name} ${r.patient?.phone}`.toLowerCase().includes(query));

  if (pending && solo) {
    return (
      <div className="rxe-panel-stack rxe-form">
        <button type="button" className="rxe-btn rxe-back" onClick={() => setPending(null)}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 3.5 5.5 8l4.5 4.5" />
          </svg>
          Back
        </button>
        <h3 className="rxe-list-title">Start visit · {pending.name}</h3>
        <p className="rxe-muted">{[patientFacts(pending), pending.phone].filter(Boolean).join(" · ")}</p>
        <FeeVitalsFields fee={fee} setFee={setFee} vitals={vitals} setVitals={setVitals} />
        <button type="button" className="rxe-btn is-primary rxe-btn-lg" disabled={busy} onClick={() => void startSoloVisit(pending)}>
          {busy ? "Starting…" : "Save fee / vitals and prescribe"}
        </button>
      </div>
    );
  }

  return (
    <div className="rxe-panel-stack">
      {solo && (
        <input
          className="rxe-input rxe-input-lg"
          type="search"
          autoFocus
          value={q}
          placeholder="Search by name, mobile number or ID"
          aria-label="Search patient"
          onChange={(e) => setQ(e.target.value)}
        />
      )}

      {queueShown.length > 0 && (
        <section>
          <h3 className="rxe-list-title">{solo ? "Seen / started today" : "Waiting for you"}</h3>
          <ul className="rxe-patient-list">
            {queueShown.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => selectPatient(r.patient!, r)}>
                  <span className="rxe-serial">{r.serial}</span>
                  <span className="rxe-patient-row-main">
                    <strong>{r.patient!.name}</strong>
                    <small className="rxe-muted">{[patientFacts(r.patient!), r.patient!.phone].filter(Boolean).join(" · ")}</small>
                  </span>
                  {!solo && (
                    <span className={`rxe-status is-${r.status}`}>{r.status === "current" ? "Now seeing" : "Waiting"}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!solo && queueShown.length === 0 && (
        <div className="rxe-empty-box">
          <p>No waiting patients yet. Ask the assistant to assign a serial, or mark Assistant not present today if you need to do intake yourself.</p>
        </div>
      )}

      {solo && followUps.length > 0 && !query && (
        <section>
          <h3 className="rxe-list-title">Follow-ups due</h3>
          <ul className="rxe-patient-list">
            {followUps.map((fu) => (
              <li key={fu.id}>
                <button
                  type="button"
                  onClick={() => {
                    void api
                      .getPatient(fu.patientId)
                      .then((p) => {
                        if (p) {
                          setFee("");
                          setVitals(emptyVitals());
                          setPending(p);
                        }
                      })
                      .catch(() => undefined);
                  }}
                >
                  <span className="rxe-avatar" aria-hidden="true">
                    {fu.patientName.trim().charAt(0).toUpperCase() || "?"}
                  </span>
                  <span className="rxe-patient-row-main">
                    <strong>{fu.patientName}</strong>
                    <small className="rxe-muted">
                      {fu.followUpDate} · {followUpLabel(fu.daysUntil)}
                      {fu.diagnosis ? ` · ${fu.diagnosis.split("\n")[0]}` : ""}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {solo && (
        <section>
          <h3 className="rxe-list-title">
            {query ? "Matching patients" : "All patients"}
            {total > 0 && <span className="rxe-muted"> · {total}</span>}
          </h3>
          {error && <p className="rxe-error">{error}</p>}
          {!loading && !error && rows.length === 0 && (
            <div className="rxe-empty-box">
              <p>No patient found{query ? ` for “${q.trim()}”` : ""}.</p>
              <button type="button" className="rxe-btn is-primary" onClick={onNew}>
                + Add as a new patient
              </button>
            </div>
          )}
          <ul className="rxe-patient-list">
            {rows.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    const onQueue = queue.find((r) => r.patientId === p.id || r.patient?.id === p.id);
                    if (onQueue?.patient) {
                      selectPatient(onQueue.patient, onQueue);
                      return;
                    }
                    setFee("");
                    setVitals(emptyVitals());
                    setPending(p);
                  }}
                >
                  <span className="rxe-avatar" aria-hidden="true">
                    {p.name.trim().charAt(0).toUpperCase() || "?"}
                  </span>
                  <span className="rxe-patient-row-main">
                    <strong>{p.name}</strong>
                    <small className="rxe-muted">{[patientFacts(p), p.phone].filter(Boolean).join(" · ")}</small>
                  </span>
                  {p.lastVisit && <small className="rxe-muted">Last {shortDate(p.lastVisit)}</small>}
                </button>
              </li>
            ))}
          </ul>
          {loading && <p className="rxe-muted">Loading…</p>}
          {!loading && page < pageCount && (
            <button type="button" className="rxe-btn rxe-patient-more" onClick={more}>
              Show more
            </button>
          )}
        </section>
      )}
    </div>
  );
}

function NewPatient() {
  const { selectPatient } = useVisitActions();
  const { chamberId } = useChamber();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState("");
  const [weight, setWeight] = useState("");
  const [fee, setFee] = useState("");
  const [vitals, setVitals] = useState<VitalsForm>(emptyVitals);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!chamberId) {
      setError("Pick a chamber in the header first.");
      return;
    }
    const features = getOrgPublicCached().features;
    if (features.patientRegister === false) {
      setError("Patient registration locked by Super Admin.");
      return;
    }
    if (features.queue === false) {
      setError("Queue intake locked by Super Admin.");
      return;
    }
    if (!name.trim()) {
      setError("Write the patient's name.");
      return;
    }
    const ageN = age.trim() ? Number(age) : undefined;
    if (ageN != null && (!Number.isFinite(ageN) || ageN < 0 || ageN > 130)) {
      setError("Age should be a number of years.");
      return;
    }
    if (phone.trim() && !/^\+?[0-9 -]{6,16}$/.test(phone.trim())) {
      setError("Mobile number should be digits only, e.g. 01711000000.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let p = await api.createPatient({ name, phone, ageYears: ageN, sex, chamberId });
      const kg = Number(weight);
      if (weight.trim() && Number.isFinite(kg) && kg > 0) p = (await api.updatePatient(p.id, { weightKg: kg }).catch(() => null)) ?? p;
      const feeN = fee.trim() ? Number(fee) : undefined;
      const row = await api.createQueueItem({
        chamberId,
        patientId: p.id,
        feeBdt: feeN != null && Number.isFinite(feeN) ? feeN : undefined,
        vitalsJson: vitalsJson(vitals),
      });
      toast(`${p.name} · serial ${row.serial}`, "ok");
      selectPatient(p, row);
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : "Could not add the patient");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="rxe-panel-stack rxe-form" onSubmit={submit}>
      <label className="rxe-field">
        <span>Name *</span>
        <input className="rxe-input rxe-input-lg" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
      </label>
      <label className="rxe-field">
        <span>Mobile</span>
        <input className="rxe-input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX (for SMS)" />
      </label>
      <div className="rxe-field-row">
        <label className="rxe-field">
          <span>Age (years)</span>
          <input className="rxe-input" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} />
        </label>
        <label className="rxe-field">
          <span>Weight (kg)</span>
          <input className="rxe-input" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
        </label>
      </div>
      <div className="rxe-field">
        <span>Sex</span>
        <div className="rxe-chips">
          {SEXES.map((s) => (
            <button key={s.value} type="button" className={`rxe-chip${sex === s.value ? " is-on" : ""}`} aria-pressed={sex === s.value} onClick={() => setSex(sex === s.value ? "" : s.value)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <FeeVitalsFields fee={fee} setFee={setFee} vitals={vitals} setVitals={setVitals} />
      <p className="rxe-muted">Today’s serial is assigned automatically. No serial slip — you go straight to the prescription.</p>
      {error && <p className="rxe-error">{error}</p>}
      <button type="submit" className="rxe-btn is-primary rxe-btn-lg" disabled={busy}>
        {busy ? "Adding…" : "Add patient and start prescription"}
      </button>
    </form>
  );
}
