import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState } from "react";
import { useFitPopover } from "./Pill";
import { useCatalog } from "../../../../catalog/catalog";
import type { CatalogIndex, CatalogMedicine } from "../../../../catalog/search";
import { useItemsVersion } from "../../../../doctorData/items";
import type { RxLine } from "../../../content";
import type { RxDocument } from "../../../store/RxDocument";
import { RX_FORMS } from "../meta";
import { formLabel, rxSigPartsBn } from "../format";
import { clearDefaultDose, normalizeForm, recentDosesFor, setDefaultDose, unitForForm, usualDoseFor } from "../model";
import { commonFor, sameRegimen, type DoseRegimen } from "../dose";

type Tab = "suggest" | "similar" | "generic" | "formats";
const TABS: { key: Tab; label: string }[] = [
  { key: "suggest", label: "Suggestions" },
  { key: "similar", label: "Similar Medicines" },
  { key: "generic", label: "Generic Composition" },
  { key: "formats", label: "Formats & Type" },
];

/**
 * The ☰ menu on a medicine card (DigitalRx): Suggestions (the doctor's own
 * doses with Make / Remove Default, and dose recommendations by type),
 * similar medicines, generic composition, formats & type; manufacturer below.
 */
export const MedicineMenu = observer(function MedicineMenu({ doc, index }: { doc: RxDocument; index: number }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <span ref={box} className="rxe-pill-wrap">
      <button type="button" className={`rxe-menu-btn${open ? " is-open" : ""}`} aria-label="Medicine options" aria-expanded={open} title="Suggestions, similar medicines, generic, formats" onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">☰</span>
      </button>
      {open && <MenuBody doc={doc} index={index} close={() => setOpen(false)} />}
    </span>
  );
});

const MenuBody = observer(function MenuBody({ doc, index, close }: { doc: RxDocument; index: number; close: () => void }) {
  const { index: catalog } = useCatalog();
  const [tab, setTab] = useState<Tab>("suggest");
  const pop = useRef<HTMLSpanElement>(null);
  useFitPopover(pop, true, [tab]);
  const line = doc.content.rx[index];
  if (!line) return null;
  const med = catalog ? findMed(catalog, line) : undefined;
  const set = (patch: Partial<RxLine>) => doc.updateItem("rx", index, { ...patch, confirmed: true });
  const swap = (m: CatalogMedicine) => {
    const form = normalizeForm(m.form);
    set({ medicineId: m.id, brand: m.brand, generic: m.generic, strength: m.strength, form, ...(form !== line.form ? { unit: unitForForm(form) } : {}) });
  };

  return (
    <span ref={pop} className="rxe-pop is-right is-menu" role="dialog" aria-label={`${line.brand} options`}>
      <span className="rxe-menu-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "is-on" : ""} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </span>
      <span className="rxe-menu-body">
        {tab === "suggest" && <Suggestions line={line} apply={(r) => { set({ ...r, doseSource: "manual" }); close(); }} />}
        {tab === "similar" && <Similar catalog={catalog} line={line} onPick={(m) => { swap(m); close(); }} />}
        {tab === "generic" && <Generic catalog={catalog} line={line} med={med} />}
        {tab === "formats" && <Formats catalog={catalog} line={line} onPick={(m) => { swap(m); close(); }} onForm={(form) => set({ form, unit: unitForForm(form) })} />}
      </span>
      <span className="rxe-menu-foot">
        Manufacturer: <strong>{med?.company || "—"}</strong>
        {med?.priceBdt != null && <span className="rxe-muted"> · ৳{med.priceBdt}</span>}
      </span>
    </span>
  );
});

/** Suggestions: User Suggestion (own doses, Make / Remove Default) and Dose Recommendation (by type). */
const Suggestions = observer(function Suggestions({ line, apply }: { line: RxLine; apply: (r: DoseRegimen) => void }) {
  useItemsVersion(); // re-read defaults after Make / Remove Default
  const [sub, setSub] = useState<"user" | "rec">("user");
  const def = usualDoseFor(line)?.dose ?? null;
  const user: DoseRegimen[] = [];
  for (const r of [...(def ? [def] : []), ...recentDosesFor(line)]) if (!user.some((u) => sameRegimen(u, r))) user.push(r);
  const rec = commonFor(line.form);

  return (
    <>
      <span className="rxe-menu-subtabs">
        <button type="button" className={sub === "user" ? "is-on" : ""} onClick={() => setSub("user")}>
          User Suggestion
        </button>
        <button type="button" className={sub === "rec" ? "is-on" : ""} onClick={() => setSub("rec")}>
          Dose Recommendation
        </button>
      </span>
      <span className="rxe-sugg-list">
        {sub === "user" && user.length === 0 && <span className="rxe-muted rxe-menu-empty">No saved dose for this medicine yet. Set the dose, then Make Default from here.</span>}
        {(sub === "user" ? user : rec).map((r) => {
          const isDef = !!def && sameRegimen(r, def);
          return (
            <span key={`${r.dose}|${r.unit}|${r.timing}|${r.duration}`} className={`rxe-sugg${isDef ? " is-default" : ""}${sameRegimen(r, line) ? " is-current" : ""}`}>
              <button type="button" className="rxe-sugg-main" lang="bn" onClick={() => apply(r)}>
                <SigText line={line} r={r} />
              </button>
              {isDef ? (
                <button type="button" className="rxe-sugg-btn is-on" onClick={() => clearDefaultDose(line)}>
                  Remove Default
                </button>
              ) : (
                <button type="button" className="rxe-sugg-btn" onClick={() => setDefaultDose(line, r)}>
                  Make Default
                </button>
              )}
            </span>
          );
        })}
      </span>
      {sub === "user" && line.dose.trim() && !user.some((u) => sameRegimen(u, line)) && (
        <button type="button" className="rxe-pop-action" onClick={() => setDefaultDose(line, { dose: line.dose, unit: line.unit, timing: line.timing, duration: line.duration })}>
          Make the current dose my default
        </button>
      )}
    </>
  );
});

/** "১ + ১ + ১ টি (১১ দিন)" over "খাবার পরে", as DigitalRx shows it. */
function SigText({ line, r }: { line: RxLine; r: DoseRegimen }) {
  const p = rxSigPartsBn({ ...line, ...r });
  return (
    <>
      <span className="rxe-sugg-dose">
        {p.dose.replace(/\+/g, " + ") || "—"}
        {p.duration ? ` (${p.duration})` : ""}
      </span>
      {p.timing && <span className="rxe-sugg-when">{p.timing}</span>}
    </>
  );
}

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** The catalogue record for a line: by id, else by brand + strength (+ form). */
function findMed(catalog: CatalogIndex, line: RxLine): CatalogMedicine | undefined {
  if (line.medicineId) {
    const byId = catalog.medicineById(line.medicineId);
    if (byId) return byId;
  }
  const same = catalog.searchMedicines(line.brand, 60).filter((m) => m.b === line.brand.toLowerCase());
  return (
    same.find((m) => norm(m.strength) === norm(line.strength) && normalizeForm(m.form) === line.form) ??
    same.find((m) => norm(m.strength) === norm(line.strength)) ??
    same[0]
  );
}

function MedRow({ m, current, onPick }: { m: CatalogMedicine; current?: boolean; onPick: () => void }) {
  return (
    <button type="button" className={`rxe-menu-row${current ? " is-on" : ""}`} onClick={onPick} disabled={current}>
      <span>
        <strong>{[formLabel(normalizeForm(m.form)), m.brand].filter(Boolean).join(" ")}</strong> {m.strength}
      </span>
      <small className="rxe-muted">
        {m.company}
        {m.priceBdt != null ? ` · ৳${m.priceBdt}` : ""}
      </small>
    </button>
  );
}

/** Similar Medicines: other brands of the same generic and strength (same type first). */
function Similar({ catalog, line, onPick }: { catalog: CatalogIndex | null; line: RxLine; onPick: (m: CatalogMedicine) => void }) {
  const [shown, setShown] = useState(15);
  if (!catalog || !line.generic) return <span className="rxe-muted rxe-menu-empty">No generic known for this medicine.</span>;
  const list = catalog
    .medicinesForGeneric(line.generic, 400)
    .filter((m) => m.b !== line.brand.toLowerCase() && (!line.strength || norm(m.strength) === norm(line.strength)))
    .sort((a, b) => Number(normalizeForm(b.form) === line.form) - Number(normalizeForm(a.form) === line.form));
  if (!list.length) return <span className="rxe-muted rxe-menu-empty">No other brand of {line.generic} {line.strength} on this computer.</span>;
  return (
    <span className="rxe-menu-list">
      <span className="rxe-muted">
        {list.length} brands of {line.generic} {line.strength}. Click to switch (dose stays).
      </span>
      {list.slice(0, shown).map((m) => (
        <MedRow key={m.id} m={m} onPick={() => onPick(m)} />
      ))}
      {list.length > shown && (
        <button type="button" className="rxe-loadmore" onClick={() => setShown((n) => n + 15)}>
          Load more
        </button>
      )}
    </span>
  );
}

/** Generic Composition: the generic, its parts, strength and how many brands carry it. */
function Generic({ catalog, line, med }: { catalog: CatalogIndex | null; line: RxLine; med?: CatalogMedicine }) {
  const generic = med?.generic || line.generic;
  if (!generic) return <span className="rxe-muted rxe-menu-empty">No generic known for this medicine.</span>;
  const parts = generic.split(/\s*\+\s*/).filter(Boolean);
  const brands = catalog ? new Set(catalog.medicinesForGeneric(generic, 2000).map((m) => m.b)).size : 0;
  return (
    <span className="rxe-menu-list">
      <span className="rxe-comp">
        <span className="rxe-muted">Generic</span>
        <strong>{generic}</strong>
        {parts.length > 1 && (
          <>
            <span className="rxe-muted">Composition</span>
            <span>{parts.join(" · ")}</span>
          </>
        )}
        <span className="rxe-muted">Strength</span>
        <span>{med?.strength || line.strength || "—"}</span>
        <span className="rxe-muted">Type</span>
        <span>{med?.form || formLabel(line.form) || "—"}</span>
        {brands > 0 && (
          <>
            <span className="rxe-muted">Brands</span>
            <span>{brands} on this computer</span>
          </>
        )}
      </span>
    </span>
  );
}

/** Formats & Type: the same brand in other strengths and forms, and the line's type. */
function Formats({ catalog, line, onPick, onForm }: { catalog: CatalogIndex | null; line: RxLine; onPick: (m: CatalogMedicine) => void; onForm: (form: string) => void }) {
  const same = catalog ? catalog.searchMedicines(line.brand, 80).filter((m) => m.b === line.brand.toLowerCase()) : [];
  const isCurrent = (m: CatalogMedicine) => norm(m.strength) === norm(line.strength) && normalizeForm(m.form) === line.form;
  return (
    <span className="rxe-menu-list">
      {same.length > 1 ? (
        <>
          <span className="rxe-muted">{line.brand} comes as:</span>
          {same.map((m) => (
            <MedRow key={m.id} m={m} current={isCurrent(m)} onPick={() => onPick(m)} />
          ))}
        </>
      ) : (
        <span className="rxe-muted">No other strength or form of {line.brand} on this computer.</span>
      )}
      <span className="rxe-pop-title">Type</span>
      <span className="rxe-pop-grid">
        {RX_FORMS.map((f) => (
          <button key={f.value} type="button" className={f.value === line.form ? "is-on" : ""} onClick={() => onForm(f.value)}>
            {f.label}
          </button>
        ))}
      </span>
    </span>
  );
}
