import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Patient, QueueRow } from "../api/types";
import { patientFacts } from "../editor/visit/pastVisit";
import { doctorDoesOwnIntake, refreshChamberDeskStatus, subscribeChamberDesk } from "../lib/chamberAssistantPref";
import { useT } from "../lib/i18n";
import { BookDialog } from "../appointments/BookDialog";
import { clock } from "../appointments/days";
import { AddPatientDialog } from "./AddPatientDialog";
import { neighbours, waitedText } from "./rules";
import { currentRow, refreshQueue, useQueue, waitingRows } from "./store";
import { VISIT_TYPES, type VisitType } from "./types";
import { typeLabel, useQueueActions, type QueueActions } from "./useQueueActions";
import "./queue.css";

type Layout = "list" | "lanes";
type LaneKey = "all" | VisitType;
type Lanes = Partial<Record<LaneKey, string[]>>;

const LAYOUT_KEY = "cos.queue.layout";
const savedLayout = (): Layout => (localStorage.getItem(LAYOUT_KEY) === "list" ? "list" : "lanes");

const facts = (r: QueueRow) => (r.patient ? patientFacts(r.patient) : "");

/** The doctor's queue for today: call, reorder by dragging, and sort into new, follow-up and report. */
export function QueuePage() {
  const tr = useT();
  const { board, chamberId, error } = useQueue();
  const act = useQueueActions();
  const [layout, setLayout] = useState<Layout>(savedLayout);
  const [adding, setAdding] = useState(false);
  const [booking, setBooking] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [, redraw] = useState(0);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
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
  const solo = doctorDoesOwnIntake(chamberId);

  const pickLayout = (l: Layout) => {
    setLayout(l);
    localStorage.setItem(LAYOUT_KEY, l);
  };

  return (
    <div className="q">
      <header className="q-head">
        <div>
          <h1>{tr("navQueue")}</h1>
          <p className="q-muted">
            {new Date(now).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}
            {board && ` · ${waiting.length} waiting · ${done.length} done`}
          </p>
        </div>
        <div className="q-tools">
          <span className="hdr-seg" role="radiogroup" aria-label="Queue layout">
            {(["list", "lanes"] as const).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={layout === l} className={layout === l ? "is-on" : ""} onClick={() => pickLayout(l)}>
                {l === "list" ? "One list" : "New / Follow-up"}
              </button>
            ))}
          </span>
          {solo && (
            <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>
              + Add patient
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => setBooking(true)}>
            + New appointment
          </button>
          <Link to="/queue/setup" className="btn btn-secondary">
            Screen and voice setup
          </Link>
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

      <section className="q-now" aria-label="In the room">
        <span className="q-now-serial">{current ? current.serial : "–"}</span>
        <div className="q-now-who">
          <small>In the room</small>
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
              <button type="button" className="btn q-on-dark" disabled={act.busy} onClick={() => void act.callRow(current)}>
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
          <button type="button" className="btn q-call" disabled={act.busy || !waiting.length} onClick={() => void act.callNext()}>
            Call next
          </button>
        </div>
      </section>

      {!board ? (
        !error && <p className="q-muted">Loading…</p>
      ) : (
        <>
          <Waiting rows={waiting} layout={layout} now={now} act={act} empty={solo ? "Nobody is waiting. Use “Add patient” to give a serial." : "Nobody is waiting. Patients appear here when the assistant gives a serial."} />

          {board.booked.length > 0 && (
            <section className="q-card">
              <h2 className="q-card-head">
                Booked for today, not arrived <span>{board.booked.length}</span>
              </h2>
              <ul className="q-rows">
                {board.booked.map((b) => (
                  <li key={b.id} className="q-row">
                    <span className="q-who">
                      <strong>{b.patient.name}</strong>
                      <small>{[b.time && clock(b.time), typeLabel(b.visitType), patientFacts(b.patient as Patient), b.patient.phone].filter(Boolean).join(" · ")}</small>
                    </span>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={act.busy} onClick={() => void act.add(b.patient, b.visitType)}>
                      Arrived
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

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

      {booking && (
        <BookDialog
          chamberId={chamberId}
          onClose={() => setBooking(false)}
          onSaved={() => {
            setBooking(false);
            void refreshQueue();
          }}
        />
      )}
      {adding && <AddPatientDialog chamberId={chamberId} act={act} inQueue={new Set([...waiting, ...(current ? [current] : [])].map((r) => r.patientId))} onClose={() => setAdding(false)} />}
    </div>
  );
}

const laneOf = (lanes: Lanes, id: string) => (Object.keys(lanes) as LaneKey[]).find((k) => k === id || lanes[k]!.includes(id));

/** The waiting patients, in one list or a lane per visit type. Dragging to another lane changes the visit type. */
function Waiting({ rows, layout, now, act, empty }: { rows: QueueRow[]; layout: Layout; now: number; act: QueueActions; empty: string }) {
  // While dragging, the page follows the hand, not the server.
  const [drag, setDrag] = useState<{ id: string; from: LaneKey; lanes: Lanes } | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const byId = new Map(rows.map((r) => [r.id, r]));

  const ids = (t?: VisitType) => rows.filter((r) => !t || r.visitType === t).map((r) => r.id);
  const lanes: Lanes = drag?.lanes ?? (layout === "list" ? { all: ids() } : { new: ids("new"), followup: ids("followup"), report: ids("report") });

  const over = ({ active, over: target }: DragOverEvent) => {
    if (!drag || !target) return;
    const id = String(active.id);
    const from = laneOf(drag.lanes, id);
    const to = laneOf(drag.lanes, String(target.id));
    if (!from || !to || from === to) return;
    const there = drag.lanes[to]!;
    const at = there.indexOf(String(target.id));
    setDrag({
      ...drag,
      lanes: { ...drag.lanes, [from]: drag.lanes[from]!.filter((x) => x !== id), [to]: at < 0 ? [...there, id] : [...there.slice(0, at), id, ...there.slice(at)] },
    });
  };

  const end = ({ active, over: target }: DragEndEvent) => {
    const id = String(active.id);
    const was = drag;
    setDrag(null);
    if (!was || !target) return;
    const lane = laneOf(was.lanes, id);
    if (!lane) return;
    let order = was.lanes[lane]!;
    const at = order.indexOf(String(target.id));
    if (at >= 0) order = arrayMove(order, order.indexOf(id), at);
    const before = lane === "all" ? ids() : ids(lane);
    if (lane === was.from && order.join() === before.join()) return;
    void act.move(id, { ...neighbours(order, id), visitType: lane !== "all" && lane !== was.from ? lane : undefined });
  };

  if (!rows.length) return <p className="q-card q-empty">{empty}</p>;

  const dragged = drag && byId.get(drag.id);
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={({ active }) => setDrag({ id: String(active.id), from: laneOf(lanes, String(active.id)) ?? "all", lanes })}
      onDragOver={over}
      onDragEnd={end}
      onDragCancel={() => setDrag(null)}
    >
      <div className={`q-lanes${layout === "lanes" ? " is-split" : ""}`}>
        {(Object.keys(lanes) as LaneKey[]).map((key) => {
          const laneIds = lanes[key]!.filter((id) => byId.has(id));
          return (
            <Lane
              key={key}
              id={key}
              ids={laneIds}
              title={key === "all" ? "Waiting" : key === "new" ? "New patients" : typeLabel(key)}
              action={
                key !== "all" && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={act.busy || !laneIds.length} onClick={() => void act.callNext(key)}>
                    Call next {typeLabel(key).toLowerCase()}
                  </button>
                )
              }
            >
              {laneIds.map((id) => (
                <SortableRow key={id} row={byId.get(id)!} showType={key === "all"} now={now} act={act} isFirst={rows[0].id === id} firstId={rows[0].id} />
              ))}
            </Lane>
          );
        })}
      </div>
      <DragOverlay>{dragged && <div className="q-row is-lifted"><RowBody row={dragged} showType={layout === "list"} now={now} /></div>}</DragOverlay>
    </DndContext>
  );
}

function Lane({ id, ids, title, action, children }: { id: LaneKey; ids: string[]; title: string; action: ReactNode; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section className={`q-card q-lane${isOver ? " is-over" : ""}`}>
      <header className="q-card-head">
        <h2>
          {title} <span>{ids.length}</span>
        </h2>
        {action}
      </header>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="q-rows" ref={setNodeRef}>
          {children}
          {!ids.length && <li className="q-drop">Drag a patient here</li>}
        </ul>
      </SortableContext>
    </section>
  );
}

const Grip = () => (
  <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" fill="currentColor">
    {[3, 8, 13].flatMap((y) => [2.5, 7.5].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.3" />))}
  </svg>
);

function RowBody({ row, showType, now, grip }: { row: QueueRow; showType: boolean; now: number; grip?: ReactNode }) {
  return (
    <>
      {grip ?? <span className="q-grip"><Grip /></span>}
      <span className="q-serial">{row.serial}</span>
      <span className="q-who">
        <strong>{row.patient?.name ?? "Patient"}</strong>
        <small>{[facts(row), row.patient?.phone].filter(Boolean).join(" · ")}</small>
      </span>
      {showType && <span className={`q-type is-${row.visitType}`}>{typeLabel(row.visitType)}</span>}
      <span className="q-wait" title="Waiting time">
        {waitedText(row.queuedAt, now)}
      </span>
    </>
  );
}

function SortableRow({ row, showType, now, act, isFirst, firstId }: { row: QueueRow; showType: boolean; now: number; act: QueueActions; isFirst: boolean; firstId: string }) {
  const s = useSortable({ id: row.id });
  const name = row.patient?.name ?? "patient";
  return (
    <li ref={s.setNodeRef} className={`q-row${s.isDragging ? " is-ghost" : ""}`} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}>
      <RowBody
        row={row}
        showType={showType}
        now={now}
        grip={
          <button type="button" className="q-grip" ref={s.setActivatorNodeRef} {...s.attributes} {...s.listeners} aria-label={`Move ${name}`}>
            <Grip />
          </button>
        }
      />
      <button type="button" className="btn btn-secondary btn-sm" disabled={act.busy} onClick={() => void act.callRow(row)}>
        Call
      </button>
      <RowMenu label={`More for ${name}`}>
        {!isFirst && (
          <button type="button" role="menuitem" onClick={() => void act.move(row.id, { beforeId: firstId })}>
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
