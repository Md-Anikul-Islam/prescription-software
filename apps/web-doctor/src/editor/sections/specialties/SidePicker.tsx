import type { Side } from "../../content";
import type { EditorUi } from "../../store/EditorUi";
import { fixedOptions, PickInput } from "../shared/PickInput";
import { marksSide } from "./doctorSpecialty";

const SIDES: { value: Side; label: string }[] = [
  { value: "L", label: "Left" },
  { value: "R", label: "Right" },
  { value: "B", label: "Both" },
];
export const SIDE_WIDTH = 84;

/** In investigations and diagnoses, side is for the specialties that mark one, or when an item in the list already has one (so the rows stay in line). */
export const showsSide = (ui: EditorUi, items: { side?: Side }[]) => marksSide(ui.specialty) || items.some((i) => i.side);

/** Left / right / both. */
export function SidePicker({ value, onChange }: { value: Side | undefined; onChange: (v: Side | undefined) => void }) {
  return <PickInput label="Side" width={SIDE_WIDTH} value={value} options={fixedOptions(SIDES)} onPick={(v) => onChange((v || undefined) as Side | undefined)} />;
}
