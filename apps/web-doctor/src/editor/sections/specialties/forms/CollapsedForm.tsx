import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { TreatmentSafety } from "../../../safety/SafetyAlerts";
import { useEditor } from "../../../store/context";
import { NoteInput } from "../../shared/NoteInput";
import { todayIso } from "../../shared/padFormat";
import { fixedOptions, PickInput } from "../../shared/PickInput";
import { drugItemLabel, DrugSearch } from "../../history/Editor/DrugSearch";
import type { SectionEditorProps } from "../../types";
import { DIAGRAMS } from "../diagrams";
import { blockAt, blockText, formSheet, isShown } from "./lines";
import { formPatient } from "./patient";
import { filledRepeats, multiOf, toggleMulti, val, withoutRepeat } from "./text";
import type { DrugWork, FormBlock, FormField, SpecialtyForm } from "./types";

type Cell = { value: string; onChange: (v: string) => void };

/**
 * A specialty form as headings: the open one shows its fields, the others the
 * line they print. A pad line opens its own heading.
 */
export const CollapsedForm = observer(function CollapsedForm({ form, doc, ui }: SectionEditorProps & { form: SpecialtyForm }) {
  const sheet = formSheet(doc.content, form);
  const fromPad = blockAt(form, ui.active?.itemIndex)?.id;
  const [open, setOpen] = useState<string | null>(fromPad ?? form.blocks[0].id);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fromPad) return;
    setOpen(fromPad);
    root.current?.querySelector(`[data-block="${fromPad}"]`)?.scrollIntoView({ block: "nearest" });
  }, [fromPad]);
  const cell = (f: FormField): Cell => ({ value: sheet[f.id] ?? "", onChange: (v) => doc.setSpecialtyField(form.id, f.id, v) });

  return (
    <div ref={root} className="rxe-fold-list">
      {form.blocks.map((b) => {
        if (b.shown && !b.shown(sheet)) return null;
        const isOpen = open === b.id;
        const text = blockText(b, sheet, todayIso());
        const bodyId = `${form.id}-${b.id}`;
        const hint = isOpen ? b.hint?.(sheet, todayIso()) : "";
        return (
          <section key={b.id} data-block={b.id} className={`rxe-fold${isOpen ? " is-open" : ""}`}>
            <h3>
              <button type="button" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => setOpen(isOpen ? null : b.id)}>
                <span className="rxe-fold-mark" aria-hidden="true" />
                <span className="rxe-fold-title">{b.title}</span>
                {!isOpen && (
                  <span className="rxe-fold-text" title={text || undefined}>
                    {(text.startsWith(b.title) ? text.slice(b.title.length).replace(/^:?\s*/, "") : text.replace(/^[^:;,]+: /, "")) || "not filled"}
                  </span>
                )}
              </button>
            </h3>
            {isOpen && (
              <div id={bodyId} className="rxe-fold-body">
                {b.repeat ? (
                  <Repeats block={b} sheet={sheet} cell={cell} set={(id, v) => doc.setSpecialtyField(form.id, id, v)} />
                ) : (
                  <>
                    {b.drugs && <Fields fields={b.fields.filter((f) => !f.nth)} cell={cell} />}
                    {b.drugs && <Drugs block={b} title={b.title} sheet={sheet} cell={cell} set={(id, v) => doc.setSpecialtyField(form.id, id, v)} />}
                    {b.sides && <SidesTable block={b} heads={b.sides} cell={cell} />}
                    <Fields fields={b.fields.filter((f) => !f.side && !b.drugs && isShown(f, sheet)).map((f) => (f.optionsFor ? { ...f, options: f.optionsFor(sheet) } : f))} cell={cell} />
                  </>
                )}
                {b.calc && <CalcResult block={b} sheet={sheet} set={(v) => doc.setSpecialtyField(form.id, b.calc!.field, v)} />}
                {hint && <p className="rxe-form-hint">{hint}</p>}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
});

/** One field a row, label on the left; dropdowns next to each other share a row. */
function Fields({ fields, cell }: { fields: FormField[]; cell: (f: FormField) => Cell }) {
  const rows: ReactNode[] = [];
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f.kind === "result") continue;
    if (f.row) {
      const run = [f];
      while (fields[i + 1]?.row === f.row) run.push(fields[++i]);
      const small = (c: FormField) => (
        <span key={c.id} className="rxe-fold-cell">
          {/* A date box shows no placeholder, so it is named in front. */}
          {(c.kind === "date" || c.named) && <small aria-hidden="true">{c.label}</small>}
          <Control field={{ ...c, placeholder: c.named ? c.placeholder : c.placeholder ? `${c.label}, ${c.placeholder}` : c.label }} label={`${f.row}, ${c.label}`} {...cell(c)} />
        </span>
      );
      rows.push(
        <div key={f.id} className="rxe-fold-row" role="group" aria-label={f.row}>
          <span className="rxe-fold-label" aria-hidden="true">
            {f.row}
          </span>
          <div className="rxe-fold-cells">
            {run.filter((c) => c.kind !== "date").map(small)}
            {/* From and To stay together. */}
            <span className="rxe-fold-dates">{run.filter((c) => c.kind === "date").map(small)}</span>
          </div>
        </div>,
      );
      continue;
    }
    if (f.kind === "pick") {
      const run = [f];
      while (fields[i + 1]?.kind === "pick") run.push(fields[++i]);
      rows.push(
        <div key={f.id} className="rxe-fold-picks">
          {run.map((p) => (
            <Pick key={p.id} field={p} label={p.label} width={164} withLabel {...cell(p)} />
          ))}
        </div>,
      );
      continue;
    }
    rows.push(
      <div key={f.id} className="rxe-fold-row">
        <span className="rxe-fold-label" aria-hidden="true">
          {f.unit ? `${f.label} (${f.unit})` : f.label}
        </span>
        <Control field={f} label={f.label} {...cell(f)} />
      </div>,
    );
  }
  return <>{rows}</>;
}

/** Findings down, right and left across. */
function SidesTable({ block, heads, cell }: { block: FormBlock; heads: readonly [string, string]; cell: (f: FormField) => Cell }) {
  const right = block.fields.filter((f) => f.side === "R");
  const left = block.fields.filter((f) => f.side === "L");
  return (
    <table className="rxe-fold-table">
      <thead>
        <tr>
          <td />
          {heads.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {right.map((r, i) => (
          <tr key={r.id}>
            <th scope="row">{r.unit ? `${r.label} (${r.unit})` : r.label}</th>
            {[r, left[i]].map((f, at) => (
              <td key={f.id}>
                <Control field={f} label={`${f.label}, ${heads[at]}`} {...cell(f)} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "Lump 1", "Lump 2"…: the filled ones, plus the ones just added. */
function Repeats({ block, sheet, cell, set }: { block: FormBlock; sheet: Record<string, string>; cell: (f: FormField) => Cell; set: (id: string, v: string) => void }) {
  const { noun, max } = block.repeat!;
  const [added, setAdded] = useState(1);
  const shown = Math.min(max, Math.max(added, ...filledRepeats(block.fields, sheet)));
  return (
    <>
      {Array.from({ length: shown }, (_, i) => i + 1).map((n) => (
        <fieldset key={n} className="rxe-fold-repeat">
          <legend>
            {noun} {n}
          </legend>
          {shown > 1 && (
            <button
              type="button"
              className="rxe-link rxe-fold-remove"
              aria-label={`Remove ${noun.toLowerCase()} ${n}`}
              onClick={() => {
                for (const [id, v] of Object.entries(withoutRepeat(block.fields, sheet, n))) set(id, v);
                setAdded(shown - 1);
              }}
            >
              Remove
            </button>
          )}
          <Fields fields={block.fields.filter((f) => f.nth === n)} cell={cell} />
        </fieldset>
      ))}
      {shown < max && (
        <button type="button" className="rxe-link rxe-fold-add" onClick={() => setAdded(shown + 1)}>
          + Add {noun.toLowerCase()}
        </button>
      )}
    </>
  );
}

/** Medicines from the catalogue, each with its dose and schedule as typed, and its worked-out dose. */
const Drugs = observer(function Drugs({ block, title, sheet, cell, set }: { block: FormBlock; title: string; sheet: Record<string, string>; cell: (f: FormField) => Cell; set: (id: string, v: string) => void }) {
  const { doc, visit } = useEditor();
  const { prefix, max, dose, when, work, basis } = block.drugs!;
  const patient = formPatient(visit.patient, doc.content);
  const filled = filledRepeats(block.fields, sheet);
  const names = filled.map((n) => val(sheet, `${prefix}${n}name`));
  const box = (n: number, part: string, placeholder: string) => {
    const f = block.fields.find((x) => x.nth === n && x.part === part)!;
    return <Control field={{ ...f, placeholder }} label={`${f.label} of ${val(sheet, `${prefix}${n}name`)}`} {...cell(f)} />;
  };
  return (
    <>
      <TreatmentSafety />
      {basis?.(patient) && <p className="rxe-muted rxe-fold-basis">{basis(patient)}</p>}
      {filled.length > 0 && (
        <ul className="rxe-fold-drugs" aria-label={`${title} medicines`}>
          {filled.map((n) => (
            <li key={n}>
              <span className="rxe-fold-drug">{val(sheet, `${prefix}${n}name`)}</span>
              {box(n, "dose", `Dose, e.g. ${dose}`)}
              {box(n, "when", `e.g. ${when}`)}
              <button
                type="button"
                className="rxe-icon-btn is-remove"
                aria-label={`Remove ${val(sheet, `${prefix}${n}name`)}`}
                title="Remove"
                onClick={() => {
                  for (const [id, v] of Object.entries(withoutRepeat(block.fields, sheet, n))) set(id, v);
                }}
              >
                ×
              </button>
              {work && <WorkedDose work={work(sheet, n, patient)} name={val(sheet, `${prefix}${n}name`)} used={val(sheet, `${prefix}${n}mg`)} percent={box(n, "percent", "100")} why={val(sheet, `${prefix}${n}percent`) ? box(n, "why", "Reason, e.g. neuropathy") : null} set={(v) => set(`${prefix}${n}mg`, v)} />}
            </li>
          ))}
        </ul>
      )}
      {filled.length < max ? (
        <DrugSearch
          bare
          prescribing
          label={`Search a medicine for ${title.toLowerCase()}`}
          placeholder="Type a medicine (brand or generic) and press Enter"
          added={names}
          onAdd={(m) => {
            const name = drugItemLabel(m);
            if (names.some((x) => x.toLowerCase() === name.toLowerCase())) return;
            const n = Math.max(0, ...filled) + 1;
            set(`${prefix}${n}name`, name);
            set(`${prefix}${n}generic`, m.generic);
          }}
        />
      ) : (
        <p className="rxe-muted">Up to {max} medicines in one therapy.</p>
      )}
    </>
  );
});

/** "Give 80 % neuropathy = 175 × 1.62 m² × 80% = 227 mg [Use]", under a medicine dosed per m² or kg. */
function WorkedDose({ work, name, used, percent, why, set }: { work: DrugWork | null; name: string; used: string; percent: ReactNode; why: ReactNode; set: (v: string) => void }) {
  if (!work) return null;
  return (
    <div className="rxe-fold-worked" role="group" aria-label={`Worked-out dose of ${name}`}>
      <span className="rxe-fold-give">
        Give {percent} %
      </span>
      {why}
      <span className="rxe-fold-sum" aria-live="polite">
        {work.value ? (
          <>
            {work.sum} = <strong>{work.value}</strong>
          </>
        ) : (
          `Needs ${work.needs.join(", ")}`
        )}
      </span>
      {(work.value || used) && (
        <button type="button" className={`rxe-btn${used ? " is-on" : ""}`} aria-pressed={!!used} title={used ? "Printed. Click to take it off." : "Print this dose"} onClick={() => set(used ? "" : work.value)}>
          {used ? "✓ Used" : "Use"}
        </button>
      )}
      {work.warn && <p className="rxe-form-hint">{work.warn}</p>}
    </div>
  );
}

/** A worked-out value the doctor adds to the prescription, or what is still missing for it. */
const CalcResult = observer(function CalcResult({ block, sheet, set }: { block: FormBlock; sheet: Record<string, string>; set: (v: string) => void }) {
  const { doc, visit } = useEditor();
  const { field, label, run } = block.calc!;
  const { value, needs } = run(sheet, formPatient(visit.patient, doc.content));
  const added = !!sheet[field];
  return (
    <div className="rxe-fold-calc" aria-live="polite">
      <span>{value ? `${label} ${value}` : `Needs ${needs.join(", ")}`}</span>
      {(value || added) && (
        <button type="button" className="rxe-btn" aria-pressed={added} onClick={() => set(added ? "" : value)}>
          {added ? "Remove from prescription" : "Add to prescription"}
        </button>
      )}
    </div>
  );
});

function Pick({ field: f, label, value, onChange, width, withLabel }: Cell & { field: FormField; label: string; width?: number; withLabel?: boolean }) {
  return (
    <PickInput
      label={label}
      value={value}
      // Side by side, "Normal" alone would not say what is normal.
      display={withLabel && value ? `${f.label}: ${value}` : undefined}
      placeholder={withLabel ? f.label : f.placeholder ?? ""}
      options={fixedOptions((f.options ?? []).map((o) => ({ value: o, label: o })))}
      onPick={onChange}
      width={width}
      free
    />
  );
}

function Control({ field: f, label, value, onChange }: Cell & { field: FormField; label: string }) {
  switch (f.kind) {
    case "pick":
      return <Pick field={f} label={label} value={value} onChange={onChange} />;
    case "chips":
    case "multi": {
      const on = f.kind === "multi" ? multiOf(value) : [value];
      const other = f.kind === "chips" && value && !f.options?.includes(value) ? value : "";
      return (
        <div className="rxe-chips" role="group" aria-label={label}>
          {f.options?.map((o) => (
            <button
              key={o}
              type="button"
              className={`rxe-chip${on.includes(o) ? " is-on" : ""}`}
              aria-pressed={on.includes(o)}
              onClick={() => onChange(f.kind === "multi" ? toggleMulti(value, o, f.options!) : value === o ? "" : o)}
            >
              {o}
            </button>
          ))}
          {f.free && <input className="rxe-input rxe-chip-input" aria-label={`${label}, other`} placeholder="Other" value={other} onChange={(e) => onChange(e.target.value)} />}
        </div>
      );
    }
    case "diagram":
      return (
        <button type="button" className={`rxe-diagram${value ? " is-on" : ""}`} aria-pressed={!!value} onClick={() => onChange(value ? "" : "Show")}>
          {/* Constant markup from diagrams.ts, never user text. */}
          <span dangerouslySetInnerHTML={{ __html: DIAGRAMS[f.diagram!].svg }} />
          Print diagram
        </button>
      );
    case "text":
      return <NoteInput compact label={label} value={value} placeholder={f.placeholder ?? ""} onSave={onChange} />;
    default:
      return (
        <input
          className="rxe-input rxe-fold-number"
          aria-label={f.unit ? `${label}, ${f.unit}` : label}
          type={f.kind === "date" ? "date" : "text"}
          inputMode={f.kind === "number" ? "decimal" : undefined}
          value={value}
          placeholder={f.placeholder}
          onChange={(e) => onChange(f.kind === "number" ? e.target.value.replace(/[^\d.]/g, "") : e.target.value)}
        />
      );
  }
}
