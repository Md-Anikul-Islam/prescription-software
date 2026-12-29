import { closestCenter, DndContext, DragOverlay, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { QueueRow } from "../api/types";
import { patientFacts } from "../editor/visit/pastVisit";
import { doctorDoesOwnIntake, refreshChamberDeskStatus, subscribeChamberDesk } from "../lib/chamberAssistantPref";
import { useT } from "../lib/i18n";
import { getOrgPublicCached } from "../lib/orgControls";
import { AddPatientDialog } from "./AddPatientDialog";
import { useToast } from "../lib/toast";
import { AnnounceDialog, pauseText } from "./AnnounceDialog";
import { openLiveScreen } from "./api";
import { waitedText } from "./rules";
import { currentRow, refreshQueue, useQueue, waitingRows } from "./store";
import { VISIT_TYPES, type BookedPatient } from "./types";
import { typeLabel, useQueueActions, type QueueActions } from "./useQueueActions";
import "./queue.css";

const facts = (r: QueueRow) => (r.patient ? patientFacts(r.patient) : "");

/** Today's queue for the doctor: who is in, who waits, call, announce. The screen and voice live in Setup. */
export function QueuePage() {
  const tr = useT();
  const { board, chamberId, error } = useQueue();
  const act = useQueueActions();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [, redraw] = useState(0);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    const unsub = subscribeChamberDesk(() => redraw((n) => n + 1));
    return () => {
      window.clearInterval(t);
      unsub();
    };
  }, []);
  useEffect(() => {
    if (chamberId) void refreshChamberDeskStatus(chamberId);
  }, [chamberId]);

  if (!chamberId) {
    return (
      <div className="q">
        <h1>{tr("navQueue")}</h1>
        <p className="q-card q-empty">
          Add a chamber first. Each chamber has its own queue. <Link to="/chambers">Open chambers</Link>
        </p>
      </div>
    );
  }

  const current = currentRow(board);
  const waiting = waitingRows(board);
  const done = board?.rows.filter((r) => r.status === "done") ?? [];
  const skipped = board?.rows.filter((r) => r.status === "skipped") ?? [];
  const booked = board?.booked ?? [];
  const solo = doctorDoesOwnIntake(chamberId);
  const pause = board?.pause && (board.pause.until === null || Date.parse(board.pause.until) > now) ? board.pause : null;

  return (
    <div className="q">
      <header className="q-head">
        <div>
          <h1>{tr("navQueue")}</h1>
          <p className="q-muted">
            {new Date(now).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}
            {board && ` · ${booked.length} booked · ${waiting.length} waiting · ${done.length} done`}
          </p>
        </div>
        <div className="q-tools">
          {solo && (
            <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>
              + Add patient
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => setAnnouncing(true)}>
            Announcement
          </button>
          {getOrgPublicCached().features.queueScreen !== false ? (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                title="Opens the waiting-room screen in a new tab"
                onClick={() => void openLiveScreen(chamberId).catch((e: unknown) => toast(e instanceof Error ? e.message : "Could not open the screen", "err"))}
              >
                Live preview ↗
              </button>
              <Link to="/queue/setup" className="btn btn-secondary">
                Setup
              </Link>
            </>
          ) : null}
        </div>
      </header>

      {error && (
        <p className="q-error" role="alert">
          {board ? "Not updating: " : ""}
          {error}{" "}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void refreshQueue()}>
            Try again
          </button>
        </p>
      )}

      {pause && (
        <section className="q-pause" role="status">
          <div>
            <strong>Visits paused</strong>
            <span>{pauseText(pause, now)}</span>
          </div>
          <button type="button" className="btn" disabled={act.busy} onClick={() => void act.resume()}>
            Resume visits
          </button>
        </section>
      )}

      <section className="q-now" aria-label="Now seeing">
        <span className="q-now-serial">{current ? current.serial : "–"}</span>
        <div className="q-now-who">
          <small>Now seeing</small>
          <strong>{current ? current.patient?.name : "Nobody"}</strong>
          {current ? (
            <span>
              {[facts(current), typeLabel(current.visitType), current.callCount && current.callCount > 1 ? `called ${current.callCount} times` : ""].filter(Boolean).join(" · ")}
            </span>
          ) : (
            <span>{waiting[0] ? `Next: ${waiting[0].serial} · ${waiting[0].patient?.name}` : "Nobody is waiting"}</span>
          )}
        </div>
        <div className="q-now-btns">
          {current && (
            <>
              <button type="button" className="btn q-on-dark" onClick={() => act.openRx(current)}>
                Write Rx
              </button>
              <button type="button" className="btn q-on-dark" disabled={act.busy || !!pause} onClick={() => void act.callRow(current)}>
                Call again
              </button>
              <button type="button" className="btn q-on-dark" disabled={act.busy} onClick={() => void act.skip(current)}>
                Not here
              </button>
              <button type="button" className="btn q-on-dark" disabled={act.busy} onClick={() => void act.finish(current)}>
                Done
              </button>
            </>
          )}
          <button type="button" className="btn q-call" disabled={act.busy || !waiting.length || !!pause} title={pause ? "Visits are paused. Resume first." : undefined} onClick={() => void act.callNext()}>
            Call next
          </button>
        </div>
      </section>

      {!board ? (
        !error && <p className="q-muted">Loading…</p>
      ) : (
        <>
          <TodayList
            waiting={waiting}
            booked={booked}
            now={now}
            act={act}
            paused={!!pause}
            empty={solo ? "Nobody is booked or waiting today. Use “Add patient” to give a serial." : "Nobody is booked or waiting today. Patients appear here when booked or given a serial."}
          />

          {done.length + skipped.length > 0 && (
            <details className="q-card q-past">
              <summary>
                Done {done.length}
                {skipped.length > 0 && ` · Not here ${skipped.length}`}
              </summary>
              <ul className="q-rows">
                {[...skipped, ...done].map((r) => (
                  <li key={r.id} className="q-row">
                    <span className="q-serial">{r.serial}</span>
                    <span className="q-who">
                      <strong>{r.patient?.name}</strong>
                      <small>{r.status === "skipped" ? "Not here when called" : "Done"}</small>
                    </span>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={act.busy} onClick={() => void act.putBack(r)}>
                      Put back as next
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {announcing && <AnnounceDialog act={act} onClose={() => setAnnouncing(false)} />}
      {adding && <AddPatientDialog chamberId={chamberId} act={act} inQueue={new Set([...waiting, ...(current ? [current] : [])].map((r) => r.patientId))} onClose={() => setAdding(false)} />}
    </div>
  );
}

type Item = { key: string; row: QueueRow; booked?: undefined } | { key: string; booked: BookedPatient; row?: undefined };

/**
 * Today's list: waiting serials in calling order, then today's confirmed appointments by time.
 * Dragging changes the order on screen only; Save order stores it, and booked patients get serials in that order.
 */
function TodayList({ waiting, booked, now, act, paused, empty }: { waiting: QueueRow[]; booked: BookedPatient[]; now: number; act: QueueActions; paused: boolean; empty: string }) {
  const [draft, setDraft] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const items: Item[] = [...waiting.map((row) => ({ key: `q:${row.id}`, row })), ...booked.map((b) => ({ key: `a:${b.id}`, booked: b }))];
  const byKey = new Map(items.map((i) => [i.key, i]));
  const served = items.map((i) => i.key);
  // Rows that arrive while arranging join at the end of the draft.
  const keys = draft ? [...draft.filter((k) => byKey.has(k)), ...served.filter((k) => !draft.includes(k))] : served;
  const dirty = !!draft && keys.join() !== served.join();

  const end = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (!over || active.id === over.id) return;
    setDraft(arrayMove(keys, keys.indexOf(String(active.id)), keys.indexOf(String(over.id))));
  };
  const toFront = (key: string) => setDraft([key, ...keys.filter((k) => k !== key)]);

  if (!items.length) return <p className="q-card q-empty">{empty}</p>;

  const lifted = dragging ? byKey.get(dragging) : undefined;
  return (
    <section className={`q-card${dirty ? " is-dirty" : ""}`}>
      <header className="q-card-head">
        <h2>
          Today's list{" "}
          <span>
            {waiting.length} waiting{booked.length > 0 && ` · ${booked.length} booked`}
          </span>
        </h2>
        <div className="q-order">
          {dirty ? (
            <>
              <small>Order not saved</small>
              <button type="button" className="btn btn-secondary btn-sm" disabled={act.busy} onClick={() => setDraft(null)}>
                Undo
              </button>
            </>
          ) : (
            <small>Drag ⠿ to arrange</small>
          )}
          <button type="button" className="btn btn-sm" disabled={act.busy || !dirty} onClick={() => void act.saveOrder(keys, () => setDraft(null))}>
            Save order
          </button>
        </div>
      </header>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={({ active }) => setDragging(String(active.id))} onDragEnd={end} onDragCancel={() => setDragging(null)}>
        <SortableContext items={keys} strategy={verticalListSortingStrategy}>
          <ul className="q-rows">
            {keys.map((key, i) => (
              <SortableRow key={key} item={byKey.get(key)!} now={now} act={act} paused={paused} isFirst={i === 0} toFront={() => toFront(key)} />
            ))}
          </ul>
        </SortableContext>
        <DragOverlay>
          {lifted && (
            <div className="q-row is-lifted">
              {lifted.row ? <RowBody row={lifted.row} now={now} /> : <BookedBody b={lifted.booked} />}
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </section>
  );
}

const Grip = () => (
  <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" fill="currentColor">
    {[3, 8, 13].flatMap((y) => [2.5, 7.5].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.3" />))}
  </svg>
);

function RowBody({ row, now, grip }: { row: QueueRow; now: number; grip?: ReactNode }) {
  return (
    <>
      {grip ?? (
        <span className="q-grip">
          <Grip />
        </span>
      )}
      <span className="q-serial">{row.serial}</span>
      <span className="q-who">
        <strong>{row.patient?.name ?? "Patient"}</strong>
        <small>{[facts(row), row.patient?.phone].filter(Boolean).join(" · ")}</small>
      </span>
      <span className={`q-type is-${row.visitType}`}>{typeLabel(row.visitType)}</span>
      <span className="q-wait" title="Waiting time">
        {waitedText(row.queuedAt, now)}
      </span>
    </>
  );
}

function BookedBody({ b, grip }: { b: BookedPatient; grip?: ReactNode }) {
  const p = b.patient;
  return (
    <>
      {grip ?? (
        <span className="q-grip">
          <Grip />
        </span>
      )}
      <span className="q-serial q-time" title="Appointment time">
        {b.time ?? "–"}
      </span>
      <span className="q-who">
        <strong>{p.name}</strong>
        <small>{[p.ageYears != null ? `${p.ageYears}y` : "", p.sex, p.phone].filter(Boolean).join(" · ")}</small>
      </span>
      <span className={`q-type is-${b.visitType}`}>{typeLabel(b.visitType)}</span>
      <span className="q-booked">Booked</span>
    </>
  );
}

function SortableRow({ item, now, act, paused, isFirst, toFront }: { item: Item; now: number; act: QueueActions; paused: boolean; isFirst: boolean; toFront: () => void }) {
  const s = useSortable({ id: item.key });
  const name = item.row ? (item.row.patient?.name ?? "patient") : item.booked.patient.name;
  const grip = (
    <button type="button" className="q-grip" ref={s.setActivatorNodeRef} {...s.attributes} {...s.listeners} aria-label={`Move ${name}`}>
      <Grip />
    </button>
  );
  const style = { transform: CSS.Translate.toString(s.transform), transition: s.transition };
  const cls = `q-row${s.isDragging ? " is-ghost" : ""}`;

  if (item.booked) {
    const b = item.booked;
    return (
      <li ref={s.setNodeRef} className={`${cls} is-booked`} style={style}>
        <BookedBody b={b} grip={grip} />
        <button type="button" className="btn btn-secondary btn-sm" disabled={act.busy} title="Patient has arrived: add to the waiting list" onClick={() => void act.add(b.patient, b.visitType)}>
          Give serial
        </button>
        <RowMenu label={`More for ${name}`}>
          {!isFirst && (
            <button type="button" role="menuitem" onClick={toFront}>
              Move to the front
            </button>
          )}
        </RowMenu>
      </li>
    );
  }

  const row = item.row;
  return (
    <li ref={s.setNodeRef} className={cls} style={style}>
      <RowBody row={row} now={now} grip={grip} />
      <button type="button" className="btn btn-secondary btn-sm" disabled={act.busy || paused} onClick={() => void act.callRow(row)}>
        Call
      </button>
      <RowMenu label={`More for ${name}`}>
        {!isFirst && (
          <button type="button" role="menuitem" onClick={toFront}>
            Move to the front
          </button>
        )}
        {VISIT_TYPES.filter((t) => t !== row.visitType).map((t) => (
          <button key={t} type="button" role="menuitem" onClick={() => void act.setType(row, t)}>
            Change to {t === "new" ? "new patient" : typeLabel(t).toLowerCase()}
          </button>
        ))}
        <button type="button" role="menuitem" onClick={() => act.openRx(row)}>
          Write Rx
        </button>
        <button type="button" role="menuitem" onClick={() => void act.skip(row)}>
          Not here
        </button>
      </RowMenu>
    </li>
  );
}

function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      root.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <span className="q-menu" ref={root}>
      <button type="button" className="q-icon" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        ⋯
      </button>
      {open && (
        <span className="q-menu-pop" role="menu" onClick={() => setOpen(false)}>
          {children}
        </span>
      )}
    </span>
  );
}
