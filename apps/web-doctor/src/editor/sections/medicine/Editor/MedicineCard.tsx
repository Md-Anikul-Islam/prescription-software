import { observer } from "mobx-react-lite";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCatalog } from "../../../../catalog/catalog";
import { termDetails } from "../../../../catalog/clinicalRules";
import type { RxLine, RxStep } from "../../../content";
import type { RxDocument } from "../../../store/RxDocument";
import { RX_TIMING } from "../meta";
import { UNIT_BN, formLabel, medName } from "../format";
import { unitForForm } from "../model";
import { JOINER_CHOICES, MAX_ALTERNATES, MAX_STEPS, addAlternate, addStep, promoteAlternate, removeAlternate, removeStep, stepAsLine, stepPatch, updateStep } from "../steps";
import {
  DOSE_MORE,
  DOSE_PAGE,
  DUR_NUM_MORE,
  DUR_NUM_PAGE,
  DUR_UNITS,
  isTopical,
  joinSlots,
  normalizeDoseValue,
  parseDuration,
  parseSlots,
  resizeSlots,
  slotLabels,
  timesDailyBn,
  unitsForForm,
  type DurUnit,
} from "../dose";
import { useItemsVersion } from "../../../../doctorData/items";
import { withMark } from "../../shared/highlight";
import { HighlightMark } from "../../shared/HighlightMark";
import { rankTerms } from "../../shared/rankTerms";
import { loadRecent, mergeSuggestions } from "../../shared/recentTerms";
import { joinRemarks, remarkKey, splitRemarks, timingOf } from "../remarks";
import { isFood, splitTimings, timingLabelBn, toggleTiming } from "../timing";
import { DoseHint } from "./DoseGuide";
import { MedicineMenu, type MenuTab } from "./MedicineMenu";
import { MedicinePicker } from "./MedicinePicker";
import { Pill, useFitPopover, type PillOption } from "./Pill";

const toBn = (s: string) => s.replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
const fromBn = (s: string) => s.replace(/[০-৯]/g, (x) => String("০১২৩৪৫৬৭৮৯".indexOf(x)));
const opts = (values: string[]): PillOption[] => values.map((v) => ({ value: v, label: toBn(v) }));

/**
 * One Rx line as a clean two-line card (plus a row per later dose step) that reads like the prescription:
 * name (☰ menu, ✕), then one line — Dose · Unit · For · When & remarks — where
 * When (খাবার পরে…) and the remarks share one multi-select field.
 * Used for every line in the Rx panel and for one line in place on the pad.
 */
export const MedicineCard = observer(function MedicineCard({
  doc,
  index,
  active,
  movable,
  onRemoved,
}: {
  doc: RxDocument;
  index: number;
  active?: boolean;
  movable?: boolean;
  onRemoved?: () => void;
}) {
  const line = doc.content.rx[index];
  if (!line) return null;
  const set = (patch: Partial<RxLine>) => doc.updateItem("rx", index, { ...patch, confirmed: true });
  const total = doc.content.rx.length;
  const alts = line.alternates ?? [];
  const steps = line.steps ?? [];
  // Bumped when a step is removed, so surviving steps remount instead of
  // inheriting the removed step's DoseField state (its touched slots).
  const [stepEpoch, setStepEpoch] = useState(0);
  /** The open tab of the ☰ menu; the dose hint opens it at the guide. */
  const [menu, setMenu] = useState<MenuTab | null>(null);

  return (
    <div className={`rxe-mcard${active ? " is-active" : ""}`} data-rx-index={index}>
      <div className="rxe-mcard-head">
        <span className="rxe-mcard-num">{index + 1}</span>
        <span className="rxe-mcard-name">
          <span className={line.hl?.name ? "rxe-hl" : undefined} style={{ background: line.hl?.name }}>
            <strong>{[formLabel(line.form), line.brand].filter(Boolean).join(" ")}</strong>
            {line.strength && <span> {line.strength}</span>}
          </span>
          <HighlightMark section="rx" part="name" item={line.brand} value={line.hl?.name} onChange={(c) => doc.updateItem("rx", index, { hl: withMark(line.hl, "name", c) })} />
          {line.generic && <small>{line.generic}</small>}
          {/* Either this or that: "Napa / Ace". Click an alternate to make it the main medicine. */}
          {alts.map((a, ai) => (
            <span key={`${a.medicineId ?? a.brand}-${ai}`} className="rxe-alt">
              <span className="rxe-alt-or" aria-hidden="true">
                /
              </span>
              <button
                type="button"
                className="rxe-alt-name"
                title="Make this the main medicine"
                onClick={() => {
                  const alt = alts[ai];
                  if (!alt) return;
                  const patch = promoteAlternate(line, ai);
                  if (alt.form && alt.form !== line.form) {
                    const u = unitForForm(alt.form);
                    patch.unit = u;
                    if (line.steps?.length) patch.steps = line.steps.map((st) => (st.med ? st : { ...st, unit: u }));
                  }
                  set(patch);
                }}
              >
                {medName(a)}
              </button>
              <button type="button" className="rxe-alt-x" aria-label={`Remove alternate ${a.brand}`} onClick={() => set({ alternates: removeAlternate(line, ai) })}>
                ✕
              </button>
            </span>
          ))}
          {alts.length < MAX_ALTERNATES && (
            <MedicinePicker
              className="rxe-alt-add"
              label="+ Or"
              title="Add an alternate medicine (prints Napa / Ace)"
              generic={line.generic}
              strength={line.strength}
              exclude={[line, ...alts]}
              onPick={(m) => set({ alternates: addAlternate(line, m) })}
            />
          )}
        </span>
        <span className="rxe-mcard-tools">
          {movable && total > 1 && (
            <span className="rxe-mcard-move">
              <button type="button" aria-label={`Move ${line.brand} up`} disabled={index === 0} onClick={() => doc.moveItem("rx", index, -1)}>
                ↑
              </button>
              <button type="button" aria-label={`Move ${line.brand} down`} disabled={index === total - 1} onClick={() => doc.moveItem("rx", index, 1)}>
                ↓
              </button>
            </span>
          )}
          <MedicineMenu doc={doc} index={index} tab={menu} setTab={setMenu} />
          <button
            type="button"
            className="rxe-mcard-x"
            aria-label={`Remove ${line.brand}`}
            title="Remove"
            onClick={() => {
              doc.removeItem("rx", index);
              onRemoved?.();
            }}
          >
            ✕
          </button>
        </span>
      </div>

      <SigRow line={line} set={set} onMark={(c) => doc.updateItem("rx", index, { hl: withMark(line.hl, "note", c) })} />
      <DoseHint doc={doc} index={index} onMore={() => setMenu("guide")} />

      {steps.map((_, si) => (
        <StepRow key={`${stepEpoch}-${si}`} doc={doc} index={index} si={si} onRemoved={() => setStepEpoch((e) => e + 1)} />
      ))}

      {steps.length < MAX_STEPS && (
        <div className="rxe-mcard-foot">
          <button type="button" className="rxe-addlink" title="Add a later dose of this medicine, e.g. এরপর ১+০+১ ৭ দিন" onClick={() => set({ steps: addStep(line) })}>
            + Add dose
          </button>
        </div>
      )}
    </div>
  );
});

/** The sig line in print order: Dose · Unit · For · When & remarks. Shared by the first dose and each later step. An observer, so the unit follows a dose applied from the menu or the dose guide. */
const SigRow = observer(function SigRow({ line, set, onMark }: { line: RxLine; set: (p: Partial<RxLine>) => void; onMark?: (color: string | undefined) => void }) {
  return (
    <div className="rxe-mcard-sig">
      <DoseField line={line} set={set} />
      {!isTopical(line.form) && (
        <Field caption="Unit">
          <Pill
            label="Unit"
            lang="bn"
            value={line.unit}
            options={unitChoices(line).map((u) => ({ value: u, label: UNIT_BN[u] ?? u }))}
            onPick={(unit) => set({ unit })}
            type={{ placeholder: "Other unit…" }}
          />
        </Field>
      )}
      <DurationField value={line.duration} onChange={(duration) => set({ duration })} />
      <Field caption="When & remarks" grow extra={onMark && !!line.note?.trim() && <HighlightMark section="rx" part="note" item={line.brand} value={line.hl?.note} onChange={onMark} />}>
        <Remarks line={line} set={set} />
      </Field>
    </div>
  );
});

const JOINER_OPTIONS = [...JOINER_CHOICES.map((j) => ({ value: j, label: j })), { value: "", label: "None" }];

/**
 * A later dose step: a divider led by its joining text (এরপর, editable), an
 * optional medicine of its own ("+ Other medicine"; else the line's), then the
 * same sig fields as the first dose.
 */
const StepRow = observer(function StepRow({ doc, index, si, onRemoved }: { doc: RxDocument; index: number; si: number; onRemoved?: () => void }) {
  const line = doc.content.rx[index];
  const step = line?.steps?.[si];
  if (!line || !step) return null;
  const view = stepAsLine(line, step);
  const setStep = (patch: Partial<RxStep>) => doc.updateItem("rx", index, { steps: updateStep(line, si, patch), confirmed: true });
  const setSig = (p: Partial<RxLine>) => setStep(stepPatch(p));

  return (
    <div className="rxe-step">
      <div className="rxe-step-head">
        <Pill
          className="rxe-step-joiner"
          label="Joining text"
          lang="bn"
          value={step.joiner}
          placeholder="no text"
          options={JOINER_OPTIONS}
          onPick={(joiner) => setStep({ joiner })}
          type={{ placeholder: "Type joining text…" }}
        />
        {step.med ? (
          <span className="rxe-remark-chip rxe-step-med" title="This dose is of another medicine">
            {medName(step.med)}
            <button type="button" aria-label={`Use ${line.brand} again for this dose`} onClick={() => setStep({ med: undefined, unit: line.unit })}>
              ✕
            </button>
          </span>
        ) : (
          <MedicinePicker
            label="+ Other medicine"
            title="Give this dose as another medicine"
            generic={line.generic}
            strength={line.strength}
            exclude={[line]}
            onPick={(m) => setStep({ med: m, ...(m.form && m.form !== view.form ? { unit: unitForForm(m.form) } : {}) })}
          />
        )}
        <span className="rxe-step-rule" aria-hidden="true" />
        <button
          type="button"
          className="rxe-mcard-x"
          aria-label={`Remove dose ${si + 2}`}
          title="Remove this dose"
          onClick={() => {
            onRemoved?.();
            doc.updateItem("rx", index, { steps: removeStep(line, si) });
          }}
        >
          ✕
        </button>
      </div>
      <SigRow line={view} set={setSig} />
    </div>
  );
});

function Field({ caption, extra, children, grow }: { caption: string; extra?: ReactNode; children: ReactNode; grow?: boolean }) {
  return (
    <span className={`rxe-field2${grow ? " is-grow" : ""}`}>
      <span className="rxe-field2-cap">
        {caption}
        {extra}
      </span>
      <span className="rxe-field2-val">{children}</span>
    </span>
  );
}

function unitChoices(line: RxLine): string[] {
  const list = unitsForForm(line.form);
  return line.unit && !list.includes(line.unit) ? [...list, line.unit] : list;
}

/** Dose: one pill per time of day, and "3×" to change how many times a day. */
const DoseField = observer(function DoseField({ line, set }: { line: RxLine; set: (p: Partial<RxLine>) => void }) {
  const parsed = parseSlots(line.dose);
  const custom = !!line.dose.trim() && !parsed;
  const [count, setCount] = useState(parsed?.length ?? 3);
  // Slots the doctor has already picked a value for: an untouched ০ becomes ১
  // as its popover opens, but a ০ chosen on purpose stays ০.
  const touched = useRef(new Set<number>());
  // A different medicine in this same card must not inherit those choices.
  const medKey = `${line.medicineId ?? ""}|${line.brand}|${line.form}|${line.strength}`;
  const medKeyRef = useRef(medKey);
  if (medKeyRef.current !== medKey) {
    medKeyRef.current = medKey;
    touched.current = new Set();
  }

  if (isTopical(line.form)) {
    return (
      <Field caption="Apply">
        <Pill
          label="Apply"
          lang="bn"
          value={line.dose}
          options={[1, 2, 3, 4].map((c) => ({ value: timesDailyBn(c), label: timesDailyBn(c) }))}
          onPick={(dose) => set({ dose, unit: "" })}
          type={{ placeholder: "e.g. আক্রান্ত স্থানে" }}
        />
      </Field>
    );
  }

  const slots = parsed ?? Array.from({ length: count }, () => "0");
  const labels = slotLabels(slots.length);
  const times = (
    <Pill
      className="is-mini"
      label="Times a day"
      value={custom ? "" : String(slots.length)}
      display={custom ? "custom" : `${slots.length}×`}
      options={[1, 2, 3, 4].map((c) => ({ value: String(c), label: `${c}× a day` }))}
      onPick={(v) => {
        const c = Number(v);
        if (!Number.isInteger(c) || c < 1) {
          set({ dose: v });
          return;
        }
        setCount(c);
        set({ dose: joinSlots(resizeSlots(parsed ?? slots, c)) });
      }}
      type={{ placeholder: "Custom dose, e.g. 10 units" }}
    />
  );
  return (
    <Field caption="Dose" extra={times}>
      {custom ? (
        <Pill label="Dose" value={line.dose} options={[{ value: "", label: "Clear" }]} onPick={(dose) => set({ dose })} type={{ placeholder: "e.g. 10 units" }} />
      ) : (
        slots.map((v, si) => (
          <span key={si} className="rxe-slot-cell" title={`${labels[si].en} · ${labels[si].bn}`}>
            {si > 0 && <span className="rxe-slot-plus">+</span>}
            <Pill
              className={v === "0" ? "is-zero" : ""}
              label={labels[si].en}
              value={v}
              display={<span lang="bn">{toBn(v)}</span>}
              options={opts(DOSE_PAGE)}
              more={opts(DOSE_MORE)}
              onOpen={() => {
                if (v !== "0" || touched.current.has(si)) return;
                touched.current.add(si);
                const next = [...slots];
                next[si] = "1";
                set({ dose: joinSlots(next) });
              }}
              onPick={(nv) => {
                touched.current.add(si);
                const next = [...slots];
                next[si] = nv;
                set({ dose: joinSlots(next) });
              }}
              type={{ placeholder: "Type…", normalize: normalizeDoseValue }}
            />
          </span>
        ))
      )}
    </Field>
  );
});

/** For: number and unit (দিন / সপ্তাহ / মাস), or চলবে. */
function DurationField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const d = parseDuration(value);
  const cont = !!d && "cont" in d;
  const num = d && "n" in d ? String(d.n) : "";
  const unit: DurUnit = d && "n" in d ? d.unit : "d";
  const free = !!value.trim() && !d;
  return (
    <Field caption="For">
      {free ? (
        <Pill label="Duration" value={value} options={[{ value: "", label: "Clear" }]} onPick={onChange} type={{ placeholder: "e.g. 10 days" }} align="right" />
      ) : (
        <>
          {!cont && (
            <Pill
              label="Duration"
              value={num}
              placeholder="—"
              display={num ? <span lang="bn">{toBn(num)}</span> : undefined}
              options={opts(DUR_NUM_PAGE)}
              more={opts(DUR_NUM_MORE)}
              onPick={(n) => onChange(n ? `${n}${unit}` : "")}
              type={{ placeholder: "Type…", normalize: (s) => fromBn(s).replace(/\D/g, "") }}
              align="right"
            />
          )}
          <Pill
            label="Duration unit"
            lang="bn"
            value={cont ? "cont" : unit}
            options={[...DUR_UNITS.map((u) => ({ value: u.value, label: u.labelBn })), { value: "cont", label: "চলবে" }]}
            onPick={(u) => onChange(u === "cont" ? "cont" : `${num || 1}${u}`)}
            align="right"
          />
        </>
      )}
    </Field>
  );
}

type Opt = { kind: "when"; value: string; label: string } | { kind: "remark"; label: string; isNew?: boolean };
/** The heading an option is listed under. */
const headOf = (o: Opt) => (o.kind === "when" ? (isFood(o.value) ? "Food · one" : "When · tick several") : o.isNew ? "" : "Remarks · tick several");
const optKey = (o: Opt) => (o.kind === "when" ? `when:${o.value}` : `${o.isNew ? "new" : "r"}:${o.label}`);

/**
 * When and remarks in one field, on the sig line: the When chips (খাবার পরে,
 * ঘুমানোর আগে…) come first, remarks follow. The dropdown lists the food choices
 * (one of them), the other When options and saved remarks (tick several). Typing filters both; Enter adds
 * the highlighted one or what was typed (a typed "খাওয়ার পরে" sets When);
 * Backspace in an empty box removes the last chip.
 */
const Remarks = observer(function Remarks({ line, set }: { line: RxLine; set: (p: Partial<RxLine>) => void }) {
  const { index: catalog } = useCatalog();
  const itemsVersion = useItemsVersion();
  const own = useMemo(() => loadRecent("rxnote"), [itemsVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = splitRemarks(line.note);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const query = q.trim();
  const qk = remarkKey(query);
  const timings = splitTimings(line.timing);
  const toggleWhen = (value: string) => set({ timing: toggleTiming(line.timing, value) });

  // When options matching the box, then saved remarks that are not a When option (one per spelling).
  const whens: Opt[] = RX_TIMING.filter((t) => !qk || remarkKey(t.labelBn ?? "").includes(qk) || t.label.toLowerCase().includes(qk)).map((t) => ({
    kind: "when",
    value: t.value,
    label: t.labelBn ?? t.label,
  }));
  // The doctor's own remarks by score, then the presets.
  const seen = new Set<string>();
  const presets = (catalog?.search(["rxnote"], query, 40) ?? []).map((t) => {
    const synonyms = t.meta?.synonyms ? termDetails(t.meta).synonyms : [];
    return synonyms.length ? { label: t.label, synonyms } : { label: t.label };
  });
  const remarks: Opt[] = (query ? rankTerms(own, presets, query) : mergeSuggestions(own, presets).slice(0, 50))
    .map((s) => s.label)
    .filter((r) => {
      const k = remarkKey(r);
      if (timingOf(r) || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((label) => ({ kind: "remark", label }));
  const typedIsNew = !!query && !timingOf(query) && !remarks.some((r) => remarkKey(r.label) === qk);
  const list: Opt[] = [...(typedIsNew ? [{ kind: "remark" as const, label: query, isNew: true }] : []), ...whens, ...remarks];
  const pop = useRef<HTMLDivElement>(null);
  useFitPopover(pop, open && list.length > 0, [list.length]);
  const at = Math.min(cursor, Math.max(0, list.length - 1));

  const setList = (next: string[]) => set({ note: joinRemarks(next) });
  const isOn = (o: Opt) => (o.kind === "when" ? timings.includes(o.value) : chosen.some((c) => remarkKey(c) === remarkKey(o.label)));
  const choose = (o: Opt) => {
    if (o.kind === "when") {
      toggleWhen(o.value);
    } else {
      const timing = timingOf(o.label);
      if (timing) {
        if (!timings.includes(timing)) toggleWhen(timing);
      } else {
        const has = chosen.find((c) => remarkKey(c) === remarkKey(o.label));
        setList(has ? chosen.filter((c) => c !== has) : [...chosen, o.label.trim()]);
      }
    }
    setQ("");
    setCursor(0);
    input.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const chip = (key: string, text: string, onRemove: () => void, extra = "", title?: string) => (
    <span key={key} className={`rxe-remark-chip${extra}`} style={extra !== " is-when" && line.hl?.note ? { background: line.hl.note, color: "var(--ink)" } : undefined} lang="bn" title={title}>
      {text}
      <button
        type="button"
        aria-label={`Remove ${text}`}
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
      >
        ✕
      </button>
    </span>
  );

  return (
    <div ref={box} className={`rxe-remarks${open ? " is-open" : ""}`} onClick={() => input.current?.focus()}>
      {timings.map((t) => chip(`when:${t}`, timingLabelBn(t), () => toggleWhen(t), " is-when"))}
      {chosen.map((r) =>
        timingOf(r)
          ? chip(r, r, () => setList(chosen.filter((c) => c !== r)), " is-dup", "Repeats the before/after-food chip: remove it")
          : chip(r, r, () => setList(chosen.filter((c) => c !== r))),
      )}
      <input
        ref={input}
        value={q}
        lang="bn"
        placeholder={line.timing || chosen.length ? "Add…" : "খাবার পরে, remarks…"}
        aria-label="When and remarks"
        aria-expanded={open}
        role="combobox"
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setCursor(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && list.length) {
            e.preventDefault();
            setOpen(true);
            setCursor((at + 1) % list.length);
          } else if (e.key === "ArrowUp" && list.length) {
            e.preventDefault();
            setCursor((at - 1 + list.length) % list.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (open && list[at]) choose(list[at]);
            else if (query) choose({ kind: "remark", label: query });
          } else if (e.key === "Backspace" && !q) {
            if (chosen.length) setList(chosen.slice(0, -1));
            else if (timings.length) toggleWhen(timings[timings.length - 1]);
          } else if (e.key === "Escape" && (open || q)) {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            setQ("");
            setOpen(false);
          }
        }}
      />
      <button
        type="button"
        className="rxe-remarks-caret"
        aria-label={open ? "Close list" : "Show when and remarks"}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
          input.current?.focus();
        }}
      >
        ▾
      </button>
      {open && list.length > 0 && (
        <div ref={pop} className="rxe-remarks-pop" role="listbox" aria-multiselectable="true">
          {list.map((o, i) => {
            const on = isOn(o);
            const title = headOf(o);
            const head = title && i === list.findIndex((x) => headOf(x) === title) ? title : null;
            return (
              <div key={optKey(o)} className="rxe-remarks-item">
                {head && <span className="rxe-remarks-head">{head}</span>}
                <button
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={`${i === at ? "is-cursor" : ""}${on ? " is-on" : ""}`}
                  lang="bn"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setCursor(i)}
                  onClick={(e) => {
                    e.stopPropagation();
                    choose(o);
                  }}
                >
                  <span className={`rxe-tick${o.kind === "when" && isFood(o.value) ? " is-radio" : ""}`} aria-hidden="true">
                    {on ? "✓" : ""}
                  </span>
                  {o.kind === "remark" && o.isNew ? <>Add “{o.label}”</> : o.label}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
