import { observer } from "mobx-react-lite";
import { useState } from "react";
import type { TermSection } from "../../../../catalog/search";
import { useLocale } from "../../../../lib/i18n";
import { AddBox } from "../../shared/AddBox";
import { FieldInputs } from "../../shared/FieldInputs";
import { ItemRows } from "../../shared/ItemRows";
import { formAtLine, formsFor, hasSheet } from "../../specialties/forms";
import { FormEditor } from "../../specialties/forms/FormEditor";
import type { HxSubType, SectionEditorProps } from "../../types";
import { formatHistory } from "../format";
import { HX_SUBTYPES } from "../meta";
import { historyCounts, newHistoryItem } from "../model";
import { INV_COMMON } from "../../investigation/suggestions";
import { HX_COMMON } from "../suggestions";
import { DrugSearch, drugItemLabel } from "./DrugSearch";
import { useToast } from "../../../../lib/toast";
import { parseSlots } from "../../medicine/dose";
import { rxLineFromPick } from "../../medicine/model";
import { TransferBar } from "../../shared/TransferBar";
import { drugLines, historyDrug } from "../transfer";
import { isFormChoice, SubTypeChips, type HxChoice } from "./SubTypeChips";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["hx"] as TermSection[] };
/** Investigation history picks from the same tests as the Investigation section. */
const INV_CATALOG = { sections: ["inv"] as TermSection[] };

/**
 * History: pick the type (medical, drug, family…), type or pick an entry, fill
 * its fields. A specialty with its own history form (gynae, eye, oncology…)
 * gets a chip for it.
 */
export const HistoryEditor = observer(function HistoryEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const { locale } = useLocale();
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.hx[i] : undefined;
  const forms = ui.forGroup ? [] : formsFor("hx", ui.specialty, doc.content);
  const own = forms.find((f) => ui.specialty && f.specialties.includes(ui.specialty));
  const [picked, setPicked] = useState<HxChoice>(item?.subType ?? (own ? `form:${own.id}` : "medical"));
  // The open line's type wins, so clicking an item shows its own fields.
  const lineForm = formAtLine("hx", i);
  const wanted: HxChoice = item?.subType ?? (lineForm ? `form:${lineForm.id}` : picked);
  const form = forms.find((f) => wanted === `form:${f.id}`);
  const subType: HxSubType = isFormChoice(wanted) ? "medical" : wanted;
  const sub = HX_SUBTYPES.find((s) => s.key === subType);
  const { toast } = useToast();
  /** Copies medicines the patient takes to Rx, with their schedule when it is one (1+0+1). */
  const copyToRx = (indexes: number[]) => {
    let added = 0;
    for (const at of indexes) {
      const d = historyDrug(doc.content.hx[at]);
      const line = rxLineFromPick(d);
      if (parseSlots(d.dose)) Object.assign(line, { dose: d.dose, doseSource: "manual", confirmed: true });
      const before = doc.content.rx.length;
      doc.addItem("rx", line);
      if (doc.content.rx.length > before) added++;
    }
    const there = indexes.length - added;
    toast(
      [added ? `Copied ${added} to Rx` : "", there ? `${there} already in Rx` : ""].filter(Boolean).join(" · "),
      "ok",
    );
  };
  return (
    <div className="rxe-panel-stack">
      <SubTypeChips
        value={form ? wanted : subType}
        forms={forms.map((f) => ({ id: f.id, label: f.title, filled: hasSheet(doc.content, f) }))}
        counts={historyCounts(doc.content)}
        onChange={(t) => {
          setPicked(t);
          ui.open("hx", "list");
        }}
      />
      {form ? <FormEditor key={form.id} {...props} form={form} /> : subType === "drug" ? (
        <DrugSearch
          added={doc.content.hx.filter((x) => x.subType === "drug").map((x) => x.label)}
          onAdd={(m) =>
            ui.open(
              "hx",
              "list",
              doc.addItem("hx", {
                ...newHistoryItem("drug", drugItemLabel(m)),
                // Kept so the line can be copied to Rx as the same medicine.
                fields: m.generic
                  ? { generic: m.generic, brand: m.brand, form: m.form, strength: m.strength, ...(m.id ? { medicineId: m.id } : {}) }
                  : {},
              }),
            )
          }
        />
      ) : <AddBox
        key={subType}
        recentKey={`hx.${subType}`}
        added={doc.content.hx.filter((x) => x.subType === subType).map((x) => x.label)}
        catalog={subType === "investigation" ? INV_CATALOG : { ...CATALOG, subType }}
        common={subType === "investigation" ? INV_COMMON : HX_COMMON[subType] ?? []}
        placeholder={`Type ${sub?.label.toLowerCase() ?? ""} history and press Enter`}
        dictate={{
          label: "Dictate history",
          sttMode: "chrome",
          preferLang: locale === "bn" ? "bn-BD" : "en-US",
        }}
        onAdd={(s) => ui.open("hx", "list", doc.addItem("hx", newHistoryItem(subType, s.label)))}
      />}
      {!form && (
        <ItemRows
          {...props}
          format={formatHistory}
          listKey="hx"
          row={(at) => {
            const it = doc.content.hx[at];
            return {
              label: it.label,
              sub: it.fields.generic,
              fields: (
                <FieldInputs
                  fields={HX_SUBTYPES.find((s) => s.key === it.subType)?.fields ?? []}
                  values={it.fields}
                  onChange={(k, v) => {
                    const fields = { ...it.fields };
                    if (v) fields[k] = v;
                    else delete fields[k];
                    doc.updateItem("hx", at, { fields });
                  }}
                />
              ),
              note: { section: `hx.${it.subType}`, item: it.label, value: it.note, onSave: (note) => doc.updateItem("hx", at, { note: note || undefined }) },
            };
          }}
        />
      )}
      {!form && subType === "drug" && !ui.forGroup && (
        <TransferBar
          title="Copy to Rx"
          items={drugLines(doc.content.hx).map(({ index, item, ticked }) => ({
            index,
            label: item.label,
            hint: [item.fields.dose, item.fields.stillTaking === "false" ? "stopped" : ""].filter(Boolean).join(" · ") || undefined,
            ticked,
          }))}
          action={(n) => (n ? `Copy ${n} to Rx` : "Tick the medicines to copy")}
          onApply={copyToRx}
        />
      )}
    </div>
  );
});
