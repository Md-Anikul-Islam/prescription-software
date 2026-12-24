import { observer } from "mobx-react-lite";
import type { FieldDef } from "../types";
import { NoteInput } from "./NoteInput";
import { DateCell, DurationInput, fixedOptions, PickInput } from "./PickInput";

const YES_NO = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];
const SINCE = ["1m", "3m", "6m", "1y", "2y", "3y", "5y", "10y", "15y", "20y"];

/**
 * Boxes for a section's item fields (FieldDef list), for an item row. Values
 * are strings by field key; an empty value removes the field.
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
          const props = { label: f.label, value: values[f.key], onPick: (v: string) => onChange(f.key, v) };
          if ((f.kind === "select" || f.kind === "chips" || f.kind === "flag") && f.options?.length) {
            return <PickInput key={f.key} {...props} options={fixedOptions(f.options.map((o) => ({ value: o.value, label: o.label })))} free={f.allowFree} width={f.kind === "flag" ? 84 : 122} />;
          }
          if (f.kind === "boolean") return <PickInput key={f.key} {...props} placeholder={`${f.label}?`} options={fixedOptions(YES_NO)} />;
          if (f.kind === "duration") return <DurationInput key={f.key} {...props} placeholder="Since when?" presets={SINCE} free />;
          if (f.kind === "date") return <DateCell key={f.key} label={f.label} value={values[f.key]} onChange={(v) => onChange(f.key, v ?? "")} />;
          return <NoteInput key={f.key} compact width={f.key === "unit" ? 70 : 104} label={f.label} placeholder={f.label} value={values[f.key]} onSave={(v) => onChange(f.key, v)} />;
        })}
    </>
  );
});
