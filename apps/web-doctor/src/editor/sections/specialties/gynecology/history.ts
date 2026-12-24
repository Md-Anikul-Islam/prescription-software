import type { SpecialtySheet } from "../../../content.ts";
import { dateDmy, parseIsoDate } from "../../shared/padFormat.ts";
import type { SpecialtyForm } from "../forms/types.ts";
import { eddFromLmp, gestationalAge } from "./edd.ts";

export const FROM_LMP = "From LMP";
export const FROM_USG = "By USG";

const v = (s: SpecialtySheet, k: string) => s[k]?.trim() ?? "";
const join = (...bits: (string | false)[]) => bits.filter(Boolean).join(", ");
const noted = (text: string, note: string) => (text ? (note ? `${text} (${note})` : text) : note);

/** The LMP an EDD stands for: EDD − 280 days, so both sources give the same gestational age. */
function lmpFromEdd(edd: string): string {
  const d = parseIsoDate(edd);
  if (!d) return "";
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 280);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}

/** "EDD 15/09/2027, POG 14 w 2 d". Shown only when the doctor asked for an EDD: not every LMP is a pregnancy. */
export function eddText(s: SpecialtySheet, today: string): string {
  const usg = v(s, "eddFrom") === FROM_USG;
  const lmp = usg ? lmpFromEdd(v(s, "edd")) : v(s, "eddFrom") === FROM_LMP ? v(s, "lmp") : "";
  const edd = usg ? v(s, "edd") : eddFromLmp(lmp);
  if (!lmp || !edd) return "";
  const ga = gestationalAge(lmp, today);
  return `EDD ${dateDmy(edd)}${usg ? " by USG" : ""}${ga ? `, POG ${ga}` : ""}`;
}

/** Gynae and obstetric history (DigitalRx's Gynecology tab in History). */
export const gyneHistory: SpecialtyForm = {
  id: "gyne-history",
  title: "Gynae & obstetric",
  section: "hx",
  specialties: ["gyne"],
  lineBase: -300,
  blocks: [
    {
      id: "menstrual",
      title: "Menstrual",
      fields: [
        { id: "mc", label: "Cycle", kind: "chips", options: ["Regular", "Irregular"], free: true },
        { id: "mp", label: "Period (days)", kind: "text", placeholder: "e.g. 4-5" },
        { id: "cycleDays", label: "Cycle length (days)", kind: "text", placeholder: "e.g. 28" },
        { id: "mcNote", label: "Cycle note", kind: "text" },
        { id: "lmp", label: "LMP", kind: "date" },
        { id: "lmpNote", label: "LMP note", kind: "text" },
        { id: "eddFrom", label: "EDD", kind: "chips", options: [FROM_LMP, FROM_USG] },
        { id: "edd", label: "EDD on the USG report", kind: "date", when: { field: "eddFrom", is: FROM_USG } },
        { id: "eddNote", label: "EDD note", kind: "text" },
      ],
      text: (s, today) => {
        const days = [v(s, "mp") && `period ${v(s, "mp")} days`, v(s, "cycleDays") && `cycle ${v(s, "cycleDays")} days`].filter(Boolean).join(", ");
        const lmp = v(s, "lmp") ? `LMP ${dateDmy(v(s, "lmp"))}` : "";
        return join(
          noted(v(s, "mc") && `MC ${v(s, "mc").toLowerCase()}`, v(s, "mcNote")),
          days,
          noted(lmp, v(s, "lmpNote")),
          v(s, "eddFrom") ? noted(eddText(s, today), v(s, "eddNote")) : v(s, "eddNote"),
        );
      },
      hint: (s, today) =>
        eddText(s, today) || (v(s, "eddFrom") === FROM_LMP ? "Enter the LMP date to calculate the EDD." : v(s, "eddFrom") === FROM_USG ? "Enter the EDD from the USG report." : ""),
    },
    {
      id: "obstetric",
      title: "Obstetric",
      fields: [
        { id: "marital", label: "Marital status", kind: "chips", options: ["Married", "Unmarried"] },
        { id: "marriedFor", label: "Married for", kind: "text", placeholder: "e.g. 3 years" },
        { id: "gravida", label: "Gravida", kind: "chips", options: ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"] },
        { id: "gravidaNote", label: "Gravida note", kind: "text" },
        { id: "para", label: "Para", kind: "text", placeholder: "e.g. 1+0" },
        { id: "paraNote", label: "Para note", kind: "text" },
        { id: "lastChild", label: "Age of last child", kind: "text", placeholder: "e.g. 2 years" },
        { id: "lastChildNote", label: "Last child note", kind: "text" },
      ],
      text: (s) =>
        join(
          v(s, "marital").toLowerCase(),
          v(s, "marriedFor") && `married for ${v(s, "marriedFor")}`,
          noted(v(s, "gravida") && `${v(s, "gravida")} gravida`, v(s, "gravidaNote")),
          noted(v(s, "para") && `para ${v(s, "para")}`, v(s, "paraNote")),
          noted(v(s, "lastChild") && `last child ${v(s, "lastChild")}`, v(s, "lastChildNote")),
        ),
    },
    {
      id: "contraception",
      title: "Contraception",
      fields: [
        { id: "familyPlanning", label: "Method", kind: "chips", options: ["Barrier", "Pill", "Inj. DEPO", "IUD", "Implant", "Natural", "Nil"], free: true },
        { id: "btl", label: "Bilateral tubal ligation", kind: "chips", options: ["Yes", "No"] },
      ],
      text: (s) => join(v(s, "familyPlanning"), v(s, "btl") === "Yes" ? "BTL done" : v(s, "btl") === "No" && "BTL not done"),
    },
  ],
};
