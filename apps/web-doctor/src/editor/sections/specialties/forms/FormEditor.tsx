import { observer } from "mobx-react-lite";
import { useEffect, useRef, type ReactNode } from "react";
import { todayIso } from "../../shared/padFormat";
import { NoteInput } from "../../shared/NoteInput";
import type { SectionEditorProps } from "../../types";
import { CollapsedForm } from "./CollapsedForm";
import { blockAt, formSheet, isShown } from "./lines";
import type { FormBlock, FormField, SpecialtyForm } from "./types";

type Props = SectionEditorProps & { form: SpecialtyForm; renderBlock?: (b: FormBlock) => ReactNode };

/** A specialty form: headings that open one at a time, or every heading open (ENT, gynae). */
export function FormEditor(props: Props) {
  return props.form.collapsed ? <CollapsedForm {...props} /> : <OpenForm {...props} />;
}

/**
 * One block per heading, all open. Opening it from a pad line scrolls to that
 * line's block. `renderBlock` replaces a block's fields (ENT diagrams).
 */
const OpenForm = observer(function OpenForm({
  form,
  doc,
  ui,
  renderBlock,
}: Props) {
  const sheet = formSheet(doc.content, form);
  const openId = blockAt(form, ui.active?.itemIndex)?.id;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openId) root.current?.querySelector(`[data-block="${openId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [openId]);
  return (
    <div ref={root} className="rxe-panel-stack">
      {form.blocks.map((b) => {
        const hint = b.hint?.(sheet, todayIso());
        return (
          <fieldset key={b.id} data-block={b.id} className={`rxe-form-block${openId === b.id ? " is-open" : ""}`}>
            <legend>{b.title}</legend>
            {renderBlock ? (
              renderBlock(b)
            ) : (
              <div className="rxe-form-fields">
                {b.fields
                  .filter((f) => isShown(f, sheet))
                  .map((f) => (
                    <FieldInput key={f.id} field={f} value={sheet[f.id] ?? ""} onChange={(v) => doc.setSpecialtyField(form.id, f.id, v)} />
                  ))}
              </div>
            )}
            {hint && <p className="rxe-form-hint">{hint}</p>}
          </fieldset>
        );
      })}
    </div>
  );
});

function FieldInput({ field: f, value, onChange }: { field: FormField; value: string; onChange: (v: string) => void }) {
  const label = f.unit ? `${f.label} (${f.unit})` : f.label;
  if (f.kind === "chips") {
    const other = value && !f.options?.includes(value) ? value : "";
    return (
      <div className="rxe-field is-wide">
        <span>{label}</span>
        <div className="rxe-chips">
          {f.options?.map((o) => (
            <button key={o} type="button" className={`rxe-chip${value === o ? " is-on" : ""}`} aria-pressed={value === o} onClick={() => onChange(value === o ? "" : o)}>
              {o}
            </button>
          ))}
          {f.free && (
            <input className="rxe-input rxe-chip-input" aria-label={`${f.label}, other`} placeholder="Other" value={other} onChange={(e) => onChange(e.target.value)} />
          )}
        </div>
      </div>
    );
  }
  if (f.kind === "text") return <NoteInput label={label} value={value} placeholder={f.placeholder ?? ""} onSave={onChange} />;
  return (
    <label className="rxe-field">
      <span>{label}</span>
      <input
        className="rxe-input"
        type={f.kind === "date" ? "date" : "text"}
        inputMode={f.kind === "number" ? "decimal" : undefined}
        value={value}
        placeholder={f.placeholder}
        onChange={(e) => onChange(f.kind === "number" ? e.target.value.replace(/[^\d.]/g, "") : e.target.value)}
      />
    </label>
  );
}
