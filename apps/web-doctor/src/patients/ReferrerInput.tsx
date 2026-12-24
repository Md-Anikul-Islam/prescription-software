import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { listReferrers } from "../api/client";

let cached: Promise<string[]> | null = null;
/** Referrers used before, loaded once per page load. */
const referrers = () => (cached ??= listReferrers().catch(() => ((cached = null), [])));

/** Adds a referrer to the cache, so the next patient is offered it too. */
export function rememberReferrers(names: string[]) {
  if (cached && names.length) cached = cached.then((all) => [...names.filter((n) => !all.some((a) => a.toLowerCase() === n.toLowerCase())), ...all]);
}

/** Several "referred by" names as chips; Enter or comma adds one, with names used before offered. */
export function ReferrerInput({ value, onChange, id }: { value: string[]; onChange: (v: string[]) => void; id?: string }) {
  const listId = useId();
  const [text, setText] = useState("");
  const [known, setKnown] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void referrers().then((r) => live && setKnown(r));
    return () => {
      live = false;
    };
  }, []);

  const add = (raw: string) => {
    const name = raw.trim().replace(/\s+/g, " ");
    setText("");
    if (!name || value.some((v) => v.toLowerCase() === name.toLowerCase())) return;
    onChange([...value, name]);
  };

  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      if (!text.trim()) return;
      e.preventDefault();
      add(text);
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className="ref-input">
      <ul className="ref-chips">
        {value.map((v) => (
          <li key={v} className="ref-chip">
            {v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))}>
              ×
            </button>
          </li>
        ))}
        <li className="ref-type">
          <input
            id={id}
            list={listId}
            value={text}
            autoComplete="off"
            placeholder={value.length ? "Add another" : "Doctor, clinic or diagnostic centre"}
            onChange={(e) => {
              const v = e.target.value;
              // Picking a suggestion fills the box with it whole: add it at once.
              if (known.includes(v)) add(v);
              else setText(v);
            }}
            onKeyDown={key}
            onBlur={() => text.trim() && add(text)}
          />
        </li>
      </ul>
      <datalist id={listId}>
        {known
          .filter((k) => !value.some((v) => v.toLowerCase() === k.toLowerCase()))
          .map((k) => (
            <option key={k} value={k} />
          ))}
      </datalist>
    </div>
  );
}
