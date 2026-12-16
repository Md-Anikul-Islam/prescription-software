import { observer } from "mobx-react-lite";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";

/** Fields of the selected complaint: duration + unit, side (sided terms), note. */
export const ItemEditor = observer(function ItemEditor({ doc, ui }: SectionEditorProps) {
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.cc[i] : undefined;
  if (!item) return null;
  return <Planned task="E-05">Edit “{item.label}”: duration, side and note.</Planned>;
});
