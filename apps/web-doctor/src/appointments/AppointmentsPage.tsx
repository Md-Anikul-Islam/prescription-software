import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { listAppointments } from "../api/client";
import type { Appointment, Patient } from "../api/types";
import { patientFacts } from "../editor/visit/pastVisit";
import { getDialog } from "../lib/dialog";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";
import { useQueue } from "../queue/store";
import { typeLabel, useQueueActions } from "../queue/useQueueActions";
import { changeAppointment } from "./api";
import { BookDialog } from "./BookDialog";
import { addDays, clinicToday, clock, dayText, weekOf } from "./days";
import "../queue/queue.css";
import "./appointments.css";

const EVERY_MS = 15_000;

/** Appointments by day: follow-ups from prescriptions and visits booked directly. The day is kept in the address. */
export function AppointmentsPage() {
  const tr = useT();
  const { chamberId } = useQueue();
  const { toast } = useToast();
  const act = useQueueActions();
  const [params, setParams] = useSearchParams();
  const today = clinicToday();
  const asked = params.get("day") ?? "";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : today;
  const week = weekOf(day);
  const from = week[0];

  const [loaded, setLoaded] = useState<{ key: string; rows: Appointment[] } | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<{ edit?: Appointment } | null>(null);

  const key = `${chamberId}:${from}`;
  const load = useCallback(async () => {
    if (!chamberId) return;
    try {
      const rows = await listAppointments({ chamberId, from, to: addDays(from, 6), all: "1" });
      setLoaded({ key, rows });
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load appointments");
    }
  }, [chamberId, from, key]);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), EVERY_MS);
    return () => window.clearInterval(t);
  }, [load]);

  const go = (d: string) => setParams(d === today ? {} : { day: d }, { replace: true });

  // A slower answer for another week or chamber is not shown.
  const rows = loaded?.key === key ? loaded.rows : null;
  const shown = rows?.filter((a) => a.date === day) ?? [];

  const cancel = async (a: Appointment) => {
    const ok = await getDialog().confirm(`${a.patient.name}, ${dayText(a.date)}${a.time ? ` at ${clock(a.time)}` : ""}.`, {
      title: "Cancel this appointment?",
      confirmText: "Cancel appointment",
      cancelText: "Keep it",
      danger: true,
    });
    if (!ok) return;
    try {
      await changeAppointment(a.id, { status: "cancelled" });
      toast(`${a.patient.name}'s appointment cancelled`, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not cancel", "err");
    }
    void load();
  };

  return (
    <div className="q">
      <header className="q-head">
        <div>
          <h1>{tr("navAppointments")}</h1>
          <p className="q-muted">{dayText(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
        </div>
        <div className="q-tools">
          {day !== today && (
            <button type="button" className="btn btn-ghost" onClick={() => go(today)}>
              Today
            </button>
          )}
          <input className="q-input ap-date" type="date" aria-label="Go to a date" value={day} onChange={(e) => e.target.value && go(e.target.value)} />
          <button type="button" className="btn" disabled={!chamberId} onClick={() => setDialog({})}>
            + New appointment
          </button>
        </div>
      </header>

      {!chamberId ? (
        <p className="q-card q-empty">
          Add a chamber first. <Link to="/chambers">Open chambers</Link>
        </p>
      ) : (
        <>
          <nav className="q-card ap-week" aria-label="Week">
            <button type="button" className="q-icon" aria-label="Previous week" onClick={() => go(addDays(day, -7))}>
              ‹
            </button>
            {week.map((d) => {
              const n = rows?.filter((a) => a.date === d).length ?? 0;
              return (
                <button
                  key={d}
                  type="button"
                  className={`ap-day${d === day ? " is-on" : ""}${d === today ? " is-today" : ""}`}
                  aria-current={d === day ? "date" : undefined}
                  aria-label={`${dayText(d)}, ${n} appointments`}
                  onClick={() => go(d)}
                >
                  <small>{d === today ? "Today" : dayText(d, { weekday: "short" })}</small>
                  <strong>{dayText(d, { day: "numeric" })}</strong>
                  <span>{n || "–"}</span>
                </button>
              );
            })}
            <button type="button" className="q-icon" aria-label="Next week" onClick={() => go(addDays(day, 7))}>
              ›
            </button>
          </nav>

          {error && (
            <p className="q-error" role="alert">
              {error}{" "}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
                Try again
              </button>
            </p>
          )}

          {!rows ? (
            !error && <p className="q-muted">Loading…</p>
          ) : !shown.length ? (
            <p className="q-card q-empty">{day < today ? "No appointments on this day." : "No appointments on this day yet."}</p>
          ) : (
            <section className="q-card">
              <ul className="q-rows">
                {shown.map((a) => {
                  const done = a.status === "done";
                  return (
                    <li key={a.id} className="q-row">
                      <span className="ap-time">{a.time ? clock(a.time) : "Any time"}</span>
                      <span className="q-who">
                        <Link to={`/patients/${a.patient.id}`}>{a.patient.name}</Link>
                        <small>{[patientFacts(a.patient as Patient), a.patient.phone].filter(Boolean).join(" · ")}</small>
                        {a.note && <small className="ap-note">{a.note}</small>}
                      </span>
                      <span className={`q-type is-${a.visitType}`}>{typeLabel(a.visitType)}</span>
                      {done ? (
                        <span className="ap-state">Seen</span>
                      ) : a.arrived ? (
                        <span className="ap-state">In the queue</span>
                      ) : (
                        <>
                          {day < today && <span className="ap-state">Did not come</span>}
                          {day === today && (
                            <button type="button" className="btn btn-secondary btn-sm" disabled={act.busy} onClick={() => void act.add(a.patient, a.visitType).then(load)}>
                              Arrived
                            </button>
                          )}
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDialog({ edit: a })}>
                            {day < today ? "Book again" : "Change"}
                          </button>
                          {day >= today && (
                            <button type="button" className="btn btn-ghost btn-sm ap-cancel" onClick={() => void cancel(a)}>
                              Cancel
                            </button>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {dialog && chamberId && (
        <BookDialog
          chamberId={chamberId}
          day={day}
          edit={dialog.edit}
          onClose={() => setDialog(null)}
          onSaved={(a) => {
            setDialog(null);
            go(a.date);
            void load();
          }}
        />
      )}
    </div>
  );
}
