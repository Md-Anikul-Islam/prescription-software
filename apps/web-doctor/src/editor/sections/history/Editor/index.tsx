import { observer } from "mobx-react-lite";
import { useState } from "react";
import type { TermSection } from "../../../../catalog/search";
import { isBlocked, leftOutText } from "../../../../catalog/blocklist";
import { useLocale } from "../../../../lib/i18n";
import { AddBox } from "../../shared/AddBox";
import { FieldInputs } from "../../shared/FieldInputs";
import { ItemRows } from "../../shared/ItemRows";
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
import { SubTypeChips } from "./SubTypeChips";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["hx"] as TermSection[] };
/** Investigation history picks from the same tests as the Investigation section. */
const INV_CATALOG = { sections: ["inv"] as TermSection[] };

const ALL_TYPES = HX_SUBTYPES.map((s) => s.key);

/** The types an open tab holds: History is the medical list, "hx:drug" the drugs; Others also has allergy. */
function tabTypes(tab: string | undefined): HxSubType[] {
  const type = tab?.startsWith("hx:") ? (tab.slice(3) as HxSubType) : "medical";
  return type === "other" ? ["other", "allergy"] : [type];
}

/**
 * History: type or pick an entry and fill its fields. Each type (medical, drug,
 * family…) is a tab of the panel; a group being built has no tabs, so there
 * the types are chips.
 */
export const HistoryEditor = observer(function HistoryEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const { locale } = useLocale();
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.hx[i] : undefined;
  const tab = ui.active?.tab ?? "list";
  const types = ui.forGroup ? ALL_TYPES : tabTypes(tab);
  const [picked, setPicked] = useState<HxSubType>("medical");
  // The open line's type wins, so clicking an item shows its own fields.
  const wanted = item?.subType ?? picked;
  const subType = types.includes(wanted) ? wanted : types[0];
  const open = (index?: number) => ui.open("hx", tab, index);
  /** The lines of this tab only; the tab already names a single type. */
  const format: typeof formatHistory = (c, today) =>
    ui.forGroup
      ? formatHistory(c, today)
      : formatHistory({ ...c, specialty: undefined }, today)
          .filter((g) => types.some((t) => HX_SUBTYPES.find((s) => s.key === t)?.label === g.label))
          .map((g) => (types.length > 1 ? g : { lines: g.lines }));
  const sub = HX_SUBTYPES.find((s) => s.key === subType);
  const { toast } = useToast();
  /** Copies medicines the patient takes to Rx, with their schedule when it is one (1+0+1). */
  const copyToRx = (indexes: number[]) => {
    let added = 0;
    const dropped: string[] = [];
    let skipped = 0;
    for (const at of indexes) {
      const d = historyDrug(doc.content.hx[at]);
      const line = rxLineFromPick(d);
      if (isBlocked(line)) {
        skipped++;
        if (!dropped.includes(line.brand)) dropped.push(line.brand);
        continue;
      }
      if (parseSlots(d.dose)) Object.assign(line, { dose: d.dose, doseSource: "manual", confirmed: true });
      const before = doc.content.rx.length;
      doc.addItem("rx", line);
      if (doc.content.rx.length > before) added++;
    }
    const there = indexes.length - added - skipped;
    toast(
      [added ? `Copied ${added} to Rx` : "", there ? `${there} already in Rx` : "", skipped ? leftOutText(dropped) : ""].filter(Boolean).join(" · "),
      skipped ? "err" : "ok",
    );
  };
  return (
    <div className="rxe-panel-stack">
      {types.length > 1 && (
        <SubTypeChips
          types={types}
          value={subType}
          counts={historyCounts(doc.content)}
          onChange={(t) => {
            setPicked(t);
            open();
          }}
        />
      )}
      {subType === "drug" ? (
        <DrugSearch
          added={doc.content.hx.filter((x) => x.subType === "drug").map((x) => x.label)}
          onAdd={(m) =>
            open(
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
        onAdd={(s) => open(doc.addItem("hx", newHistoryItem(subType, s.label)))}
      />}
      <ItemRows
          {...props}
          format={format}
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
      {subType === "drug" && !ui.forGroup && (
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
