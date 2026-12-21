import type { Side } from "../../content";
import type { EditorUi } from "../../store/EditorUi";
import { Chips } from "../shared/Chips";
import { marksSide } from "./doctorSpecialty";

export const SIDES: { value: Side; label: string }[] = [
  { value: "L", label: "Left" },
  { value: "R", label: "Right" },
  { value: "B", label: "Both" },
];

/** Left / right / both, for the specialties that mark a side, or when one is already set. */
export function SidePicker({ ui, value, onChange }: { ui: EditorUi; value: Side | undefined; onChange: (v: Side | undefined) => void }) {
  if (!marksSide(ui.specialty) && !value) return null;
  return (
    <div className="rxe-field">
      <span>Side</span>
      <Chips options={SIDES} value={value} onPick={onChange} />
    </div>
  );
}
