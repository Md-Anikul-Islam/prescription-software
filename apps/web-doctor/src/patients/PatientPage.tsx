import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { getPatientChart, type ChartPrescription, type PatientChart } from "../api/client";
import { getDraft, type Draft } from "../doctorData/drafts";
import { contentFromPast, patientFacts, shortDate } from "../editor/visit/pastVisit";
import { handOff } from "../editor/visit/handoff";
import { useAuth } from "../lib/auth";
import { daysUntilFollowUp, followUpLabel } from "../lib/followUps";
import { PastRxDialog } from "./PastRxDialog";
import { PatientEditDialog } from "./PatientEditDialog";
import { dayOf, followUpState, labRows, lastVitals, nextFollowUp, timeline, vitalRows, type Entry, type Filter, type LabRow } from "./timeline";
import "./patients.css";

/** One patient: who they are on the left, everything that happened on the right, newest first. */
export function PatientPage() {
  const { id = "" } = useParams();
  // A new patient id starts a fresh page: no old chart, filter or dialog is kept.
  return <Chart key={id} id={id} />;
}

function Chart({ id }: { id: string }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const doctorId = session?.doctor?.id || "anon";
  const [chart, setChart] = useState<PatientChart | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [viewing, setViewing] = useState<ChartPrescription | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(() => {
    setError("");
    getPatientChart(id)
      .then(setChart)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load this patient"));
  }, [id]);

  useEffect(() => {
    load();
    void getDraft(doctorId, id).then(setDraft);
  }, [load, doctorId, id]);

  const days = useMemo(() => (chart ? timeline(chart, filter) : []), [chart, filter]);
  const labCount = useMemo(() => (chart ? labRows(chart).length : 0), [chart]);

  if (!chart) {
    return (
      <div className="pt">
        <BackLink />
        {error ? (
          <p className="pt-error" role="alert">
            {error}{" "}
            <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
              Try again
            </button>
          </p>
        ) : (
          <p className="pt-muted">Loading…</p>
        )}
      </div>
    );
  }

  const p = chart.patient;
  const write = (repeat: ChartPrescription | null) => {
    if (repeat && draft) {
      const keep = window.confirm(
        "An unsaved prescription for this patient is kept on this computer. Repeat will replace it. Continue?"
      );
      if (!keep) return;
    }
    handOff({ patient: p, repeat: repeat ? contentFromPast(repeat) : null });
    navigate("/rx-editor");
  };

  const tabs: Array<[Filter, string, number | null]> = [
    ["all", "All", null],
    ["rx", "Prescriptions", chart.prescriptions.length],
    ["labs", "Lab results", labCount],
    ["visit", "Visits", chart.visits.length],
  ];

  return (
    <div className="pt">
      <BackLink />
      <header className="pt-card pt-banner">
        <span className="pt-avatar" aria-hidden="true">
          {p.name.trim().charAt(0).toUpperCase() || "?"}
        </span>
        <div className="pt-banner-main">
          <h1>{p.name}</h1>
          <p>
            {[patientFacts(p), p.phone].filter(Boolean).join(" · ") || "No age, sex or mobile recorded"}{" "}
            {p.chamberId && <span className="chamber-tag">{session?.chambers.find((c) => c.id === p.chamberId)?.name ?? "Another chamber"}</span>}
          </p>
          {(p.referredBy?.length ?? 0) > 0 && <p className="pt-ref">Referred by {p.referredBy!.join(", ")}</p>}
          {p.allergies.length > 0 && <span className="pt-allergy">Allergic to {p.allergies.join(", ")}</span>}
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>
          Edit
        </button>
        <button type="button" className="btn" onClick={() => write(null)}>
          Write prescription
        </button>
      </header>

      {draft && (
        <p className="pt-draft">
          An unsaved prescription from {shortDate(draft.savedAt)} is kept on this computer.
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => write(null)}>
            Open it
          </button>
        </p>
      )}

      <div className="pt-cols">
        <Details chart={chart} />
        <section className="pt-card pt-history" aria-label="History">
          <div className="pt-tabs" role="group" aria-label="Show">
            {tabs.map(([key, label, n]) => (
              <button key={key} type="button" aria-pressed={filter === key} className={filter === key ? "is-on" : ""} onClick={() => setFilter(key)}>
                {label}
                {n != null && <span>{n}</span>}
              </button>
            ))}
          </div>
          {days.length === 0 && <p className="pt-empty">Nothing recorded yet.</p>}
          {days.map(({ day, entries }) => (
            <section key={day} className="pt-day">
              <h2>{shortDate(`${day}T00:00:00`)}</h2>
              {entries.map((e) => (
                <EntryCard key={e.id} entry={e} doctorId={doctorId} onView={setViewing} onRepeat={write} />
              ))}
            </section>
          ))}
        </section>
      </div>

      {viewing && <PastRxDialog rx={viewing} patient={p} onClose={() => setViewing(null)} />}
      {editing && (
        <PatientEditDialog
          patient={p}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function BackLink() {
  const navigate = useNavigate();
  const fromList = (useLocation().state as { fromList?: boolean } | null)?.fromList;
  return (
    <Link
      to="/patients"
      className="pt-back"
      onClick={(e) => {
        // Going back keeps the list's search.
        if (fromList && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
          navigate(-1);
        }
      }}
    >
      ← Patients
    </Link>
  );
}

function Details({ chart }: { chart: PatientChart }) {
  const p = chart.patient;
  const vitals = lastVitals(chart);
  const next = nextFollowUp(chart.followUps, dayOf(new Date().toISOString()));
  const facts: Array<[string, string]> = [
    ["Blood group", p.bloodGroup],
    ["Height", p.heightCm ? `${p.heightCm} cm` : ""],
    ["Weight", p.weightKg ? `${p.weightKg} kg` : ""],
    ["Address", p.address],
    ["Registered", chart.registeredAt ? shortDate(chart.registeredAt) : ""],
  ];
  return (
    <aside className="pt-card pt-details" aria-label="Patient details">
      <Block title="Next follow-up">
        {next ? (
          <p>
            <strong>{shortDate(`${next.date}T00:00:00`)}</strong> · {followUpLabel(daysUntilFollowUp(next.date) ?? 0)}
            {next.chamber && <small>{next.chamber.name}</small>}
          </p>
        ) : (
          <p className="pt-muted">None booked</p>
        )}
      </Block>
      <Block title="Details">
        <dl>
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </Block>
      <Block title="Conditions">
        <Items list={p.conditions} />
      </Block>
      <Block title="Regular medicines">
        <Items list={p.chronicMeds} />
      </Block>
      <Block title={vitals ? `Last vitals · ${shortDate(vitals.at)}` : "Last vitals"}>
        {vitals ? (
          <dl>
            {vitals.rows.map((v) => (
              <div key={v.key}>
                <dt>{v.label}</dt>
                <dd>{v.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="pt-muted">None recorded</p>
        )}
      </Block>
    </aside>
  );
}

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h2>{title}</h2>
    {children}
  </section>
);

const Items = ({ list }: { list: string[] }) =>
  list.length ? (
    <ul>
      {list.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  ) : (
    <p className="pt-muted">None recorded</p>
  );

const VISIT_STATUS: Record<string, string> = { waiting: "Waiting", current: "With doctor", done: "Seen", skipped: "Skipped" };

function EntryCard({
  entry: e,
  doctorId,
  onView,
  onRepeat,
}: {
  entry: Entry;
  doctorId: string;
  onView: (rx: ChartPrescription) => void;
  onRepeat: (rx: ChartPrescription) => void;
}) {
  if (e.kind === "registered") {
    return (
      <div className="pt-entry is-quiet">
        <span className="pt-kind">Patient registered</span>
      </div>
    );
  }
  if (e.kind === "labs") {
    return (
      <div className="pt-entry">
        <span className="pt-kind is-lab">Lab results</span>
        <Labs rows={e.labs} />
      </div>
    );
  }
  if (e.kind === "visit") {
    const v = e.visit;
    const vitals = vitalRows(v.vitals);
    return (
      <div className="pt-entry">
        <div className="pt-entry-head">
          <span className="pt-kind is-visit">Visit</span>
          <span>
            Serial {v.serial} · {VISIT_STATUS[v.status] ?? v.status}
            {v.feeBdt != null && ` · ${v.feeBdt} Tk`}
          </span>
          <small className="pt-where">{v.chamber?.name}</small>
        </div>
        {vitals.length > 0 && <p className="pt-muted">{vitals.map((x) => `${x.label} ${x.value}`).join(" · ")}</p>}
      </div>
    );
  }

  const { rx, followUp } = e;
  const mine = rx.doctor.id === doctorId;
  const today = dayOf(new Date().toISOString());
  const state = followUp ? followUpState(followUp, today) : null;
  const plain = /^\d{4}-\d{2}-\d{2}/.test(rx.followUpDate) ? shortDate(`${rx.followUpDate.slice(0, 10)}T00:00:00`) : rx.followUpDate;
  return (
    <article className="pt-entry is-rx">
      <div className="pt-entry-head">
        <span className="pt-kind is-rx">Prescription</span>
        <small className="pt-where">{[mine ? "" : rx.doctor.fullName, rx.chamber?.name].filter(Boolean).join(" · ")}</small>
      </div>
      <h3>{rx.diagnosis.split("\n").filter(Boolean).join(", ") || rx.chiefComplaint.split("\n").filter(Boolean).join(", ") || "No diagnosis written"}</h3>
      {rx.lines.length > 0 ? (
        <ul className="pt-meds">
          {rx.lines.map((l, i) => (
            <li key={i}>
              <span>
                <strong>{l.brand}</strong> {l.strength}
              </span>
              <span className="pt-muted">{[l.dose, l.frequency, l.duration].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pt-muted">No medicines</p>
      )}
      <div className="pt-entry-foot">
        {followUp && state ? (
          <span className={state.late ? "pt-late" : ""}>
            Follow-up {shortDate(`${followUp.date}T00:00:00`)} · {state.text}
          </span>
        ) : (
          plain && <span>Follow-up {plain}</span>
        )}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onView(rx)}>
          {mine ? "View and print" : "View"}
        </button>
        {mine && (
          <button type="button" className="btn btn-secondary btn-sm" title="Start a new prescription from this one" onClick={() => onRepeat(rx)}>
            Repeat
          </button>
        )}
      </div>
    </article>
  );
}

const FLAGS: Record<LabRow["flag"], string> = { high: "High", low: "Low", critical: "Critical", "": "" };

const Labs = ({ rows }: { rows: LabRow[] }) => (
  <ul className="pt-labs">
    {rows.map((l) => (
      <li key={l.id}>
        <span>{l.name}</span>
        <strong>
          {l.value} {l.unit}
        </strong>
        {l.flag && <span className={`pt-flag is-${l.flag}`}>{FLAGS[l.flag]}</span>}
        <small>{[l.note, l.fromPrescription ? "from prescription" : ""].filter(Boolean).join(" · ")}</small>
      </li>
    ))}
  </ul>
);
