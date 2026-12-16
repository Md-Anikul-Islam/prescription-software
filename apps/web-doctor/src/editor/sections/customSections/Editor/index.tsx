import { observer } from "mobx-react-lite";
import { useState, type FormEvent } from "react";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";
import { customItems, type CustomSectionDef } from "../model";

/**
 * Editor for one custom section: type a line and press Enter to add it.
 * Suggestions from the doctor's own items and groups come with E-03/E-04.
 */
export function makeCustomSectionEditor(def: CustomSectionDef) {
  const CustomSectionEditor = observer(function CustomSectionEditor({ doc }: SectionEditorProps) {
    const [text, setText] = useState("");
    const items = customItems(doc.content, def.id);
    const add = (e: FormEvent) => {
      e.preventDefault();
      if (!text.trim()) return;
      doc.addCustomItem(def.id, text);
      setText("");
    };
    return (
      <div className="rxe-panel-stack">
        <form className="rxe-search" onSubmit={add}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Add to ${def.title}…`} aria-label={`Add to ${def.title}`} />
        </form>
        {items.length === 0 ? (
          <p className="rxe-muted rxe-panel-empty">Nothing added yet.</p>
        ) : (
          <ul className="rxe-rows">
            {items.map((it, i) => (
              <li key={i} className="rxe-row">
                <span className="rxe-row-text">{it.label}</span>
                <button type="button" className="rxe-icon-btn" aria-label={`Remove ${it.label}`} onClick={() => doc.removeCustomItem(def.id, i)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <Planned task="E-03">Suggestions from your earlier entries; notes per item.</Planned>
      </div>
    );
  });
  return CustomSectionEditor;
}
