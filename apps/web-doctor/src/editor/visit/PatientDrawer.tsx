import { observer } from "mobx-react-lite";
import { useEffect, useState, type FormEvent } from "react";
import * as api from "../../api/client";
import type { Patient, QueueRow } from "../../api/types";
import { filterFollowUpsDue, followUpLabel, type FollowUpRow } from "../../lib/followUps";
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

/**
 * Patient drawer: today's queue, search by name / phone, or register a new
 * patient. Picking one fills the header and starts their prescription.
 */
export const PatientDrawer = observer(function PatientDrawer() {
  const { visit } = useEditor();
  const open = visit.dialog === "patient" || visit.dialog === "patientNew";
  if (!open) return null;
  return <PatientDrawerOpen initialTab={visit.dialog === "patientNew" ? "new" : "find"} />;
});

const PatientDrawerOpen = observer(function PatientDrawerOpen({ initialTab }: { initialTab: Tab }) {
  const { visit } = useEditor();
  const [tab, setTab] = useState<Tab>(initialTab);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        visit.close();
      }
    };
    // Capture, so Esc closes the drawer and not the section panel under it.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [visit]);

  return (
    <div className="rxe-modal-root">
      <div className="rxe-backdrop" onClick={visit.close} />
      <div className="rxe-side-drawer" role="dialog" aria-modal="true" aria-labelledby="rxe-pd-title">
        <header className="rxe-side-drawer-head">
          <h2 id="rxe-pd-title">Patient</h2>
          <div className="rxe-panel-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "find"} className={tab === "find" ? "is-on" : ""} onClick={() => setTab("find")}>
              Find patient
            </button>
            <button type="button" role="tab" aria-selected={tab === "new"} className={tab === "new" ? "is-on" : ""} onClick={() => setTab("new")}>
              + New patient
            </button>
          </div>
          <button type="button" className="rxe-icon-btn" aria-label="Close" onClick={visit.close}>
            ×
          </button>
        </header>
        <div className="rxe-side-drawer-body">{tab === "find" ? <FindPatient onNew={() => setTab("new")} /> : <NewPatient />}</div>
      </div>
    </div>
  );
});

function FindPatient({ onNew }: { onNew: () => void }) {
  const { selectPatient } = useVisitActions();
  const { chamberId } = useChamber();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Patient[]>([]);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpRow[]>([]);

  useEffect(() => {
    if (!chamberId) return;
    api
      .listQueue(chamberId)
      .then((list) => setQueue(list.filter((r) => r.status !== "done" && r.status !== "skipped" && r.patient)))
      .catch(() => setQueue([]));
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

  useEffect(() => {
    let live = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      api
        .searchPatients(q.trim(), { page: 1, take: 20 })
        .then((res) => {
          if (!live) return;
          setRows(res.items);
          setPage(1);
          setPageCount(res.pageCount);
          setTotal(res.total);
          setError("");
        })
        .catch((e) => live && (setRows([]), setError(e instanceof Error ? e.message : "Search failed")))
        .finally(() => live && setLoading(false));
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);

  const more = () => {
    setLoading(true);
    api
      .searchPatients(q.trim(), { page: page + 1, take: 20 })
      .then((res) => {
        setRows((r) => [...r, ...res.items]);
        setPage(res.page);
        setPageCount(res.pageCount);
      })
      .finally(() => setLoading(false));
  };

  const query = q.trim().toLowerCase();
  const queueShown = queue.filter((r) => !query || `${r.patient?.name} ${r.patient?.phone}`.toLowerCase().includes(query));

  return (
    <div className="rxe-panel-stack">
      <input
        className="rxe-input rxe-input-lg"
        type="search"
        autoFocus
        value={q}
        placeholder="Search by name, mobile number or ID"
        aria-label="Search patient"
        onChange={(e) => setQ(e.target.value)}
      />

      {queueShown.length > 0 && (
        <section>
          <h3 className="rxe-list-title">Today’s serial</h3>
          <ul className="rxe-patient-list">
            {queueShown.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => selectPatient(r.patient!, r)}>
                  <span className="rxe-serial">{r.serial}</span>
                  <span className="rxe-patient-row-main">
                    <strong>{r.patient!.name}</strong>
                    <small className="rxe-muted">{[patientFacts(r.patient!), r.patient!.phone].filter(Boolean).join(" · ")}</small>
                  </span>
                  <span className={`rxe-status is-${r.status}`}>{r.status === "current" ? "With doctor" : "Waiting"}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {followUps.length > 0 && !query && (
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
                        if (p) selectPatient(p);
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
              <button type="button" onClick={() => selectPatient(p)}>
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
  const [addToQueue, setAddToQueue] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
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
      let p = await api.createPatient({ name, phone, ageYears: ageN, sex, chamberId: chamberId ?? undefined });
      const kg = Number(weight);
      if (weight.trim() && Number.isFinite(kg) && kg > 0) p = (await api.updatePatient(p.id, { weightKg: kg }).catch(() => null)) ?? p;
      let row: QueueRow | null = null;
      if (addToQueue && chamberId) row = await api.createQueueItem({ chamberId, patientId: p.id }).catch(() => null);
      toast(row ? `${p.name} added, serial ${row.serial}` : `${p.name} added`, "ok");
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
      {chamberId && (
        <label className="rxe-check">
          <input type="checkbox" checked={addToQueue} onChange={(e) => setAddToQueue(e.target.checked)} />
          Give a serial number for today
        </label>
      )}
      {error && <p className="rxe-error">{error}</p>}
      <button type="submit" className="rxe-btn is-primary rxe-btn-lg" disabled={busy}>
        {busy ? "Adding…" : "Add patient and start prescription"}
      </button>
    </form>
  );
}
