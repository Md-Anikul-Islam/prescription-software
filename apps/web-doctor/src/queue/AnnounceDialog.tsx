import { useState, type FormEvent } from "react";
import { QueueDialog } from "./QueueDialog";
import type { QueuePause } from "./types";
import type { QueueActions } from "./useQueueActions";

/** Ready announcements, in English and Bangla. */
const READY = [
  { id: "prayer", name: "Prayer break", en: "Prayer break. Visits start again shortly. Please wait.", bn: "নামাজের বিরতি চলছে। কিছুক্ষণ পর আবার দেখা শুরু হবে। অনুগ্রহ করে অপেক্ষা করুন।" },
  { id: "emergency", name: "Emergency", en: "The doctor is attending an emergency. Please wait.", bn: "ডাক্তার একজন জরুরি রোগী দেখছেন। অনুগ্রহ করে অপেক্ষা করুন।" },
  { id: "late", name: "Doctor will be late", en: "The doctor will be a little late. Please wait.", bn: "ডাক্তার আসতে একটু দেরি হবে। অনুগ্রহ করে অপেক্ষা করুন।" },
  { id: "break", name: "Short break", en: "The doctor is on a short break. Please wait.", bn: "ডাক্তার একটি ছোট বিরতিতে আছেন। অনুগ্রহ করে অপেক্ষা করুন।" },
] as const;

const MINUTES: Array<[number | null, string]> = [
  [5, "5 min"],
  [10, "10 min"],
  [15, "15 min"],
  [30, "30 min"],
  [null, "Until I resume"],
];

/** "Prayer break · back at 1:45 pm (12 min)" for the queue page. */
export function pauseText(p: QueuePause, now: number): string {
  if (!p.until) return `${p.text} · until you resume`;
  const until = Date.parse(p.until);
  const left = Math.max(1, Math.ceil((until - now) / 60_000));
  return `${p.text} · back at ${new Date(until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} (${left} min)`;
}

/** Writes an announcement for the waiting-room screen and pauses visits for a while. */
export function AnnounceDialog({ act, onClose }: { act: QueueActions; onClose: () => void }) {
  const [pick, setPick] = useState<string>(READY[0].id);
  const [own, setOwn] = useState("");
  const [minutes, setMinutes] = useState<number | null>(10);
  const [speak, setSpeak] = useState(true);
  const [error, setError] = useState("");

  const ready = READY.find((r) => r.id === pick);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = ready ? ready.en : own.trim();
    if (!text) return setError("Write the announcement.");
    await act.pause({ text, textBn: ready?.bn ?? "", minutes, speak });
    onClose();
  };

  return (
    <QueueDialog title="Announcement" onClose={onClose}>
      <form className="qd-form" onSubmit={(e) => void submit(e)}>
        <fieldset className="an-pick">
          <legend>Message</legend>
          {READY.map((r) => (
            <label key={r.id} className={`an-opt${pick === r.id ? " is-on" : ""}`}>
              <input type="radio" name="an" checked={pick === r.id} onChange={() => setPick(r.id)} />
              <span>
                <strong>{r.name}</strong>
                <small>{r.en}</small>
              </span>
            </label>
          ))}
          <label className={`an-opt${pick === "own" ? " is-on" : ""}`}>
            <input type="radio" name="an" checked={pick === "own"} onChange={() => setPick("own")} />
            <span>
              <strong>Your own words</strong>
            </span>
          </label>
          {pick === "own" && (
            <textarea className="q-input" rows={2} maxLength={300} autoFocus value={own} placeholder="e.g. The doctor will be back at 7 pm" onChange={(e) => setOwn(e.target.value)} />
          )}
        </fieldset>
        <div className="an-time">
          <span>Pause visits for</span>
          <div className="ap-quick">
            {MINUTES.map(([m, text]) => (
              <button key={text} type="button" className={`ap-chip${minutes === m ? " is-on" : ""}`} aria-pressed={minutes === m} onClick={() => setMinutes(m)}>
                {text}
              </button>
            ))}
          </div>
        </div>
        <label className="an-speak">
          <input type="checkbox" checked={speak} onChange={(e) => setSpeak(e.target.checked)} /> Read it aloud
        </label>
        <p className="q-muted">The waiting-room screen shows the message, and Call next waits until the pause ends or you resume.</p>
        {error && (
          <p className="q-error" role="alert">
            {error}
          </p>
        )}
        <div className="qd-foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={act.busy}>
            Announce and pause
          </button>
        </div>
      </form>
    </QueueDialog>
  );
}
