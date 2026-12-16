import { observer } from "mobx-react-lite";
import { useEffect, useState } from "react";

/**
 * A one-line note for the open item. Keeps its own text while typing and
 * saves on blur or Enter, so each keystroke is not a store write.
 */
export const NoteInput = observer(function NoteInput({
  value,
  onSave,
  label = "Note",
  placeholder = "Optional note, prints under the item",
}: {
  value: string | undefined;
  onSave: (v: string) => void;
  label?: string;
  placeholder?: string;
}) {
  const [text, setText] = useState(value ?? "");
  useEffect(() => setText(value ?? ""), [value]);
  const save = () => {
    if (text.trim() !== (value ?? "").trim()) onSave(text.trim());
  };
  return (
    <label className="rxe-field">
      <span>{label}</span>
      <input
        className="rxe-input"
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            save();
          }
        }}
      />
    </label>
  );
});
