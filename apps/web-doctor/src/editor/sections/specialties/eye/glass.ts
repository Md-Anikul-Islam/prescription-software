import type { SpecialtySheet } from "../../../content.ts";
import type { LineTable } from "../../shared/padFormat.ts";
import { join, multiOf, num, val } from "../forms/text.ts";
import type { FormField, SpecialtyForm } from "../forms/types.ts";

/**
 * The glasses prescription (DigitalRx's Eye Glass section): distance power of
 * each eye, reading add, PD, lens and remarks. Powers are kept with their
 * sign and two decimals ("-1.25"), so what is read back is what prints.
 */
export const EYES = ["R", "L"] as const;
export type Eye = (typeof EYES)[number];

export const ACUITY = ["6/6", "6/9", "6/12", "6/18", "6/24", "6/36", "6/60", "5/60", "4/60", "3/60", "2/60", "1/60", "FC", "HM", "PL present", "PL absent"];
export const PLANO = "Plano";
export const BASES = ["In", "Out", "Up", "Down"];
export const LENS_TYPES = ["Single vision", "Bifocal", "Progressive", "Photochromic", "Anti-reflective", "Blue cut", "Polycarbonate", "High index", "Tinted"];
export const GLASS_USES = ["Constant use", "Distance only", "Near work only", "Computer work", "Driving"];

/** A typed power as a number, or NaN. Takes "−1.25", "- 1.25 D", "+2". */
export const powerNumber = (raw: string): number => {
  const t = raw.replace(/\s|d$/gi, "").replace("−", "-");
  return t ? Number(t) : NaN;
};

export const signed = (n: number) => `${n > 0 ? "+" : ""}${(Object.is(n, -0) ? 0 : n).toFixed(2)}`;

/** "1.5" → "+1.50", "-2" → "-2.00", "plano" → "Plano"; other words stay as typed. */
export function cleanPower(raw: string): string {
  const t = raw.trim();
  const n = powerNumber(t);
  if (Number.isFinite(n)) return signed(n);
  return /^pl(?:ano)?$/i.test(t) ? PLANO : t;
}

/** Quarter steps to pick from: near zero first, then those that begin with what is typed. */
export function powerOptions(max: number, { plano = false, only }: { plano?: boolean; only?: "+" } = {}) {
  const all: string[] = plano ? [PLANO] : [];
  for (let n = 0.25; n <= max; n += 0.25) all.push(...(only ? [signed(n)] : [signed(-n), signed(n)]));
  return (typed: string) => {
    const t = typed.trim().toLowerCase().replace("−", "-");
    const hits = all.filter((o) => o.toLowerCase().startsWith(t) || (/^\d/.test(t) && o.slice(1).startsWith(t)));
    return hits.slice(0, 40).map((v) => ({ value: v, label: v }));
  };
}

const POWER_IDS = ["sph", "cyl", "axis", "prism", "base", "va"] as const;

/** One eye's lens values as the other's. */
export const copyEye = (s: SpecialtySheet, from: Eye, to: Eye): SpecialtySheet =>
  Object.fromEntries([...POWER_IDS, "add"].map((id) => [id + to, val(s, id + from)]));

/** Both eyes, or one, with no distance power. */
export const planoEye = (eye: Eye): SpecialtySheet => ({ [`sph${eye}`]: PLANO, [`cyl${eye}`]: "", [`axis${eye}`]: "" });

/** The same lens written with the other cylinder sign: -1.00 / -0.50 x 180 is -1.50 / +0.50 x 90. */
export function transposed(s: SpecialtySheet): SpecialtySheet {
  const out: SpecialtySheet = {};
  for (const e of EYES) {
    const cyl = powerNumber(val(s, `cyl${e}`));
    const sph = val(s, `sph${e}`) === PLANO || !val(s, `sph${e}`) ? 0 : powerNumber(val(s, `sph${e}`));
    const axis = num(s, `axis${e}`);
    if (!cyl || !Number.isFinite(sph) || !Number.isFinite(axis)) continue;
    out[`sph${e}`] = sph + cyl === 0 ? PLANO : signed(sph + cyl);
    out[`cyl${e}`] = signed(-cyl);
    out[`axis${e}`] = String(axis > 90 ? axis - 90 : axis + 90);
  }
  return out;
}

/** What an optician would send back: shown while writing, never blocks. */
export function glassWarnings(s: SpecialtySheet): string[] {
  const out: string[] = [];
  for (const e of EYES) {
    const eye = e === "R" ? "Right" : "Left";
    const cyl = powerNumber(val(s, `cyl${e}`));
    const axis = val(s, `axis${e}`);
    if (cyl && !axis) out.push(`${eye}: CYL needs an axis.`);
    if (axis && !cyl) out.push(`${eye}: axis without a CYL.`);
    if (axis && !(num(s, `axis${e}`) >= 0 && num(s, `axis${e}`) <= 180)) out.push(`${eye}: the axis goes from 0 to 180.`);
    if (!!val(s, `prism${e}`) !== !!val(s, `base${e}`)) out.push(`${eye}: prism and base go together.`);
    for (const k of ["sph", "cyl"] as const) {
      const n = powerNumber(val(s, k + e));
      if (Number.isFinite(n) && Math.round(n * 100) % 25 !== 0) out.push(`${eye}: ${k.toUpperCase()} is not a quarter step.`);
    }
    if (powerNumber(val(s, `add${e}`)) < 0) out.push(`${eye}: the add is a plus power.`);
  }
  const [r, l] = EYES.map((e) => powerNumber(val(s, `cyl${e}`)));
  if (r * l < 0) out.push("The two CYL have different signs. Check, or transpose one.");
  const pd = num(s, "pd");
  if (Number.isFinite(pd) && (pd < 40 || pd > 80)) out.push("PD is usually 50 to 75 mm.");
  return out;
}

/** "Near power: R +0.75, L +1.00", worked out from SPH and add. */
export function nearPower(s: SpecialtySheet): string {
  const eyes = EYES.map((e) => {
    const add = powerNumber(val(s, `add${e}`));
    const raw = val(s, `sph${e}`);
    const sph = raw === PLANO ? 0 : powerNumber(raw);
    return Number.isFinite(add) && Number.isFinite(sph) && `${e} ${signed(sph + add)}`;
  });
  const t = join(eyes);
  return t && `Near SPH: ${t} D`;
}

const HEADS: Record<string, string> = { sph: "SPH (D)", cyl: "CYL (D)", axis: "Axis (°)", prism: "Prism (Δ)", va: "V/A", add: "Add (D)" };

/** The powers as printed. Prism and add columns only when used. */
export function glassTable(s: SpecialtySheet): LineTable | null {
  const any = (id: string) => EYES.some((e) => val(s, id + e));
  if (![...POWER_IDS, "add"].some(any)) return null;
  const cols = ["sph", "cyl", "axis", ...(any("prism") ? ["prism"] : []), "va", ...(any("add") ? ["add"] : [])];
  const cell = (id: string, e: Eye) => {
    const v = val(s, id + e);
    return id === "prism" && v ? join([v, val(s, `base${e}`) && `base ${val(s, `base${e}`).toLowerCase()}`], " ") : v || "-";
  };
  return { heads: ["", ...cols.map((c) => HEADS[c])], rows: EYES.map((e) => [e, ...cols.map((c) => cell(c, e))]) };
}

function powersText(s: SpecialtySheet): string {
  const eye = (e: Eye) => {
    const v = (id: string) => val(s, id + e);
    const d = (id: string) => (Number.isFinite(powerNumber(v(id))) ? `${v(id)} D` : v(id));
    const t = join([
      v("sph") && `SPH ${d("sph")}`, v("cyl") && `CYL ${d("cyl")}`, v("axis") && `axis ${v("axis")}°`,
      v("prism") && join([`prism ${v("prism")}Δ`, v("base") && `base ${v("base").toLowerCase()}`], " "),
      v("va") && `V/A ${v("va")}`, v("add") && `add ${d("add")}`,
    ]);
    return t && `${e} ${t}`;
  };
  return join([eye("R"), eye("L")], "; ");
}

const text = (id: string, label: string, more: Partial<FormField> = {}): FormField => ({ id, label, kind: "text", visit: true, ...more });

export const eyeGlassForm: SpecialtyForm = {
  id: "eye-glass",
  title: "Eye glass",
  section: "glass",
  specialties: ["eye"],
  lineBase: -540,
  // Refraction is that day's finding, so nothing here is repeated with "last visit".
  blocks: [
    { id: "powers", title: "Power", fields: [...POWER_IDS, "add"].flatMap((id) => EYES.map((e) => text(id + e, HEADS[id] ?? "Base"))), text: powersText },
    {
      id: "pd",
      title: "PD",
      fields: [text("pd", "PD"), text("pdNear", "Near PD")],
      text: (s) => join([val(s, "pd") && `PD ${val(s, "pd")} mm`, val(s, "pdNear") && `near PD ${val(s, "pdNear")} mm`]),
    },
    {
      id: "lens",
      title: "Lens",
      fields: [text("lensType", "Lens"), text("use", "Use")],
      text: (s) => join([val(s, "lensType") && `Lens: ${multiOf(val(s, "lensType")).join(", ")}`, multiOf(val(s, "use")).join(", ")], "; "),
    },
    { id: "remarks", title: "Remarks", fields: [text("remarks", "Remarks")], text: (s) => val(s, "remarks") && `Remarks: ${val(s, "remarks")}` },
  ],
};
