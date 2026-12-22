import { observer } from "mobx-react-lite";
import { useEffect, useState } from "react";
import type { FieldDef } from "../types";
import { Chips } from "./Chips";
import { NoteInput } from "./NoteInput";

const YES_NO = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];

/**
 * Inputs for a section's item fields (FieldDef list). Values are strings by
 * field key; an empty value removes the field.
 */
export const FieldInputs = observer(function FieldInputs({
  fields,
  values,
  onChange,
}: {
  fields: FieldDef[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <>
      {fields
        .filter((f) => f.key !== "note")
        .map((f) => {
          const v = values[f.key];
          if ((f.kind === "select" || f.kind === "chips" || f.kind === "flag") && f.options?.length) {
            const own = v && !f.options.some((o) => o.value === v) ? v : "";
            return (
              <div key={f.key} className="rxe-field">
                <span>{f.label}</span>
                <Chips options={f.options.map((o) => ({ value: o.value, label: o.label }))} value={v} onPick={(x) => onChange(f.key, x ?? "")} />
                {f.allowFree && <FreeValue label={f.label} value={own} onSave={(x) => onChange(f.key, x)} />}
              </div>
            );
          }
          if (f.kind === "boolean") {
            return (
              <div key={f.key} className="rxe-field">
                <span>{f.label}</span>
                <Chips options={YES_NO} value={v} onPick={(x) => onChange(f.key, x ?? "")} />
              </div>
            );
          }
          if (f.kind === "date") {
            return (
              <label key={f.key} className="rxe-field">
                <span>{f.label}</span>
                <input className="rxe-input" type="date" value={v ?? ""} onChange={(e) => onChange(f.key, e.target.value)} />
              </label>
            );
          }
          return (
            <NoteInput
              key={f.key}
              label={f.label}
              value={v}
              placeholder={f.kind === "duration" ? "e.g. 6y, 3m, 2w, 10d" : f.unit ? `in ${f.unit}` : ""}
              onSave={(x) => onChange(f.key, x)}
            />
          );
        })}
    </>
  );
});

/** A value of one's own beside the chips; saves on blur or Enter. */
function FreeValue({ label, value, onSave }: { label: string; value: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = () => {
    if (text.trim() !== value) onSave(text.trim());
  };
  return (
    <input
      className="rxe-input rxe-free-value"
      value={text}
      placeholder="Other…"
      aria-label={`${label}, other`}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          save();
        }
      }}
    />
  );
}
