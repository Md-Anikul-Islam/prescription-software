import { observer } from "mobx-react-lite";
import { useEffect, useRef } from "react";
import { RxSafety } from "../../../safety/SafetyAlerts";
import type { SectionEditorProps } from "../../types";
import { MedicineCard } from "./MedicineCard";
import { MedicineSearch } from "./MedicineSearch";

/**
 * Rx (DigitalRx layout): search and suggestions on top, then every medicine as
 * an editable card. The medicine just added or clicked is highlighted and
 * scrolled into view.
 */
export const MedicineEditor = observer(function MedicineEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const list = useRef<HTMLDivElement>(null);
  const activeIndex = ui.active?.itemIndex;
  const count = doc.content.rx.length;

  useEffect(() => {
    if (activeIndex == null || activeIndex < 0) return;
    list.current?.querySelector(`[data-rx-index="${activeIndex}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeIndex, count]);

  return (
    <div className="rxe-panel-stack">
      <RxSafety />
      <MedicineSearch {...props} />
      {count === 0 ? (
        <p className="rxe-muted rxe-panel-empty">No medicine yet. Type a name above.</p>
      ) : (
        <div className="rxe-mcards" ref={list}>
          {doc.content.rx.map((line, i) => (
            <MedicineCard key={`${i}:${line.brand}:${line.strength}`} doc={doc} index={i} active={i === activeIndex} movable />
          ))}
        </div>
      )}
    </div>
  );
});
