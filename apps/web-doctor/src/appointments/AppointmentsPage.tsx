import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { getPatient, listAppointments } from "../api/client";
import type { Appointment, AppointmentStatus, Patient } from "../api/types";
import { handOff } from "../editor/visit/handoff";
import { patientFacts } from "../editor/visit/pastVisit";
import { getDialog } from "../lib/dialog";
import { useT } from "../lib/i18n";
import { onSignal, poll } from "../lib/realtime";
import { useToast } from "../lib/toast";
import { useQueue } from "../queue/store";
import { typeLabel } from "../queue/useQueueActions";
import { changeAppointment } from "./api";
import { BookDialog } from "./BookDialog";
import { addDays, clinicToday, clock, dayText, monthOf, rangeOf } from "./days";
import "../queue/queue.css";
import "./appointments.css";

const EVERY = { live: 60_000, offline: 15_000 };

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  confirmed: "Confirmed",
  room_in: "Room in",
  completed: "Completed",
  followup: "Follow-up",
  no_show: "No-show",
  cancelled: "Cancelled",
};
const STATUSES = Object.keys(STATUS_LABEL) as AppointmentStatus[];

/** Appointments over a range of days (today to start), by status. The range is kept in the address. */
export function AppointmentsPage() {
  const tr = useT();
  const { chamberId } = useQueue();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const today = clinicToday();
  const { from, to } = rangeOf(params.get("from"), params.get("to"), today);
  const status = STATUSES.find((s) => s === params.get("status")) ?? null;

  const [loaded, setLoaded] = useState<{ key: string; rows: Appointment[] } | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<{ edit?: Appointment } | null>(null);
  const [opening, setOpening] = useState("");

  const key = `${chamberId}:${from}:${to}`;
  const load = useCallback(async () => {
    if (!chamberId) return;
    try {
      const rows = await listAppointments({ chamberId, from, to, all: "1" });
      setLoaded({ key, rows });
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load appointments");
    }
  }, [chamberId, from, to, key]);

  useEffect(() => {
    void load();
    const stops = [poll(load, EVERY), onSignal(["appointments"], () => void load())];
    return () => stops.forEach((stop) => stop());
  }, [load]);

  const go = (next: { from?: string; to?: string; status?: AppointmentStatus | null }) => {
    const r = rangeOf(next.from ?? from, next.to ?? to, today);
    const s = next.status === undefined ? status : next.status;
    const p: Record<string, string> = {};
    if (r.from !== today || r.to !== today) Object.assign(p, { from: r.from, to: r.to });
    if (s) p.status = s;
    setParams(p, { replace: true });
  };

  // A slower answer for another range or chamber is not shown.
  const rows = loaded?.key === key ? loaded.rows : null;
  const shown = rows?.filter((a) => !status || a.status === status) ?? [];
  const days = [...new Set(shown.map((a) => a.date))];
  const count = (s: AppointmentStatus) => rows?.filter((a) => a.status === s).length ?? 0;

  const presets: [string, string, string][] = [
    ["Today", today, today],
    ["Tomorrow", addDays(today, 1), addDays(today, 1)],
    ["Next 7 days", today, addDays(today, 6)],
    ["This month", ...monthOf(today)],
  ];

  const setStatus = async (a: Appointment, next: AppointmentStatus) => {
    if (next === a.status) return;
    if (next === "cancelled") {
      const ok = await getDialog().confirm(`${a.patient.name}, ${dayText(a.date)}${a.time ? ` at ${clock(a.time)}` : ""}.`, {
        title: "Cancel this appointment?",
        confirmText: "Cancel appointment",
        cancelText: "Keep it",
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await changeAppointment(a.id, { status: next, ...(next === "room_in" && chamberId ? { chamberId } : {}) });
      toast(`${a.patient.name}: ${STATUS_LABEL[next].toLowerCase()}`, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not change the status", "err");
    }
    void load();
  };

  /** Opens the prescription editor with this patient; today's patient is brought into the room first. */
  const writeRx = async (a: Appointment) => {
    setOpening(a.id);
    if (a.date === today && a.status === "confirmed") {
      try {
        await changeAppointment(a.id, { status: "room_in", ...(chamberId ? { chamberId } : {}) });
      } catch (e) {
        toast(e instanceof Error ? e.message : "Could not bring the patient in", "err");
      }
    }
    try {
      const p = await getPatient(a.patient.id);
      if (!p) throw new Error("Patient not found");
      handOff({ patient: p, repeat: null });
      navigate("/rx-editor");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not open the patient", "err");
      setOpening("");
    }
  };

  const rangeText = from === to ? dayText(from, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : `${dayText(from, { day: "numeric", month: "short" })} – ${dayText(to, { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <div className="q">
      <header className="q-head">
        <div>
          <h1>{tr("navAppointments")}</h1>
          <p className="q-muted">
            {rangeText}
            {rows && ` · ${rows.filter((a) => a.status !== "cancelled").length} appointments`}
          </p>
        </div>
        <div className="q-tools">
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
          <section className="q-card ap-range" aria-label="Dates">
            <div className="ap-quick">
              {presets.map(([text, f, t]) => (
                <button key={text} type="button" className={`ap-chip${from === f && to === t ? " is-on" : ""}`} aria-pressed={from === f && to === t} onClick={() => go({ from: f, to: t })}>
                  {text}
                </button>
              ))}
            </div>
            <div className="ap-dates">
              <label>
                From
                <input className="q-input ap-date" type="date" value={from} onChange={(e) => e.target.value && go({ from: e.target.value, to: e.target.value > to ? e.target.value : to })} />
              </label>
              <label>
                To
                <input className="q-input ap-date" type="date" value={to} min={from} onChange={(e) => e.target.value && go({ to: e.target.value })} />
              </label>
            </div>
            <div className="ap-quick" role="group" aria-label="Status">
              <button type="button" className={`ap-chip${!status ? " is-on" : ""}`} aria-pressed={!status} onClick={() => go({ status: null })}>
                All
              </button>
              {STATUSES.map((s) => (
                <button key={s} type="button" className={`ap-chip${status === s ? " is-on" : ""}`} aria-pressed={status === s} onClick={() => go({ status: status === s ? null : s })}>
                  {STATUS_LABEL[s]} <span className="ap-count">{count(s)}</span>
                </button>
              ))}
            </div>
          </section>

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
            <p className="q-card q-empty">{status ? `No ${STATUS_LABEL[status].toLowerCase()} appointments in these dates.` : "No appointments in these dates."}</p>
          ) : (
            days.map((d) => {
              const list = shown.filter((a) => a.date === d);
              return (
                <section key={d} className="q-card ap-daylist">
                  <h2 className="ap-dayhead">
                    {d === today ? "Today" : dayText(d, { weekday: "short", day: "numeric", month: "short" })} <span>· {list.length}</span>
                  </h2>
                  <ul className="q-rows">
                    {list.map((a) => {
                      const off = a.status === "cancelled";
                      const fee = a.feeBdt != null ? Math.max(0, a.feeBdt - a.discountBdt) : null;
                      return (
                        <li key={a.id} className={`q-row${off ? " is-off" : ""}`}>
                          <span className="ap-time">{a.time ? clock(a.time) : "Any time"}</span>
                          <span className="q-who">
                            <Link to={`/patients/${a.patient.id}`}>{a.patient.name}</Link>
                            <small>{[patientFacts(a.patient as Patient), a.patient.phone].filter(Boolean).join(" · ")}</small>
                            {a.note && <small className="ap-note">{a.note}</small>}
                          </span>
                          <span className={`q-type is-${a.visitType}`}>{typeLabel(a.visitType)}</span>
                          {fee != null && (
                            <span className="ap-fee-tag" title={a.discountBdt ? `${a.feeBdt} Tk less ${a.discountBdt} Tk discount` : undefined}>
                              {fee} Tk{a.discountBdt > 0 && <small> −{a.discountBdt}</small>}
                            </span>
                          )}
                          <select className={`q-input ap-status is-${a.status}`} aria-label={`Status of ${a.patient.name}`} value={a.status} onChange={(e) => void setStatus(a, e.target.value as AppointmentStatus)}>
                            {STATUSES.map((s) => (
                              <option key={s} value={s} disabled={s === "room_in" && d !== today && a.status !== "room_in"}>
                                {STATUS_LABEL[s]}
                              </option>
                            ))}
                          </select>
                          {!off && (
                            <button type="button" className="btn btn-sm" disabled={opening === a.id} onClick={() => void writeRx(a)}>
                              {opening === a.id ? "Opening…" : "Write Rx"}
                            </button>
                          )}
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDialog({ edit: a })}>
                            {off || a.status === "no_show" ? "Book again" : "Change"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })
          )}
        </>
      )}

      {dialog && chamberId && (
        <BookDialog
          chamberId={chamberId}
          day={from}
          edit={dialog.edit}
          onClose={() => setDialog(null)}
          onSaved={(a) => {
            setDialog(null);
            if (a.date < from || a.date > to) go({ from: a.date, to: a.date });
            void load();
          }}
        />
      )}
    </div>
  );
}
