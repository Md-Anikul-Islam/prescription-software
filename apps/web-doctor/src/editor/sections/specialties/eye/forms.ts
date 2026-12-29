import type { SpecialtySheet } from "../../../content.ts";
import { byRow, join, named, num, PRESENT, sided, val } from "../forms/text.ts";
import type { FormField, SpecialtyForm } from "../forms/types.ts";

const EYES = ["Right (OD)", "Left (OS)"] as const;
const row = (id: string, label: string, options: readonly string[] = [], more: Partial<FormField> = {}): FormField => ({ id, label, kind: "pick", options, ...more });

const ANGLE = ["SL", "ATM", "PTM", "SS", "OH"];
const ACUITY = ["6/6", "6/9", "6/12", "6/18", "6/24", "6/36", "6/60", "FC", "HM", "PL present", "PL absent"];

const vision = [
  row("va", "VA", ACUITY),
  row("pr", "PR", ["Accurate", "Inaccurate"]),
  row("colour", "Colour vision", ["Normal", "Deficit", "Red deficit", "Green deficit", "Blue deficit"]),
  row("iop", "IOP", [], { kind: "number", unit: "mmHg" }),
];
const anterior = [
  row("lid", "Lid", ["Normal", "Ptosis", "Blepharitis", "Chalazion", "Stye", "Entropion", "Ectropion"]),
  row("conj", "Conjunctiva", ["Normal", "Congested", "Pterygium", "Pinguecula", "Subconjunctival haemorrhage"]),
  row("cornea", "Cornea", ["Clear", "Hazy", "Opacity", "Ulcer", "Oedema", "Foreign body"]),
  row("ac", "AC", ["Normal depth", "Shallow", "Deep", "Cells and flare", "Hypopyon", "Hyphaema"]),
  row("iris", "Iris", ["Normal", "Synechiae", "Rubeosis", "Atrophy"]),
  row("pupil", "Pupil", ["Round, regular, reacting", "Dilated", "Constricted", "Irregular", "RAPD"]),
  row("lens", "Lens", ["Clear", "Nuclear sclerosis", "Cortical cataract", "PSC", "Mature cataract", "IOL", "Aphakia"]),
  row("fundus", "Fundus", ["Normal", "No view", "Glaucomatous cupping", "NPDR", "PDR", "ARMD"]),
  // DigitalRx's own names for these two, kept as they are.
  row("eph", "EPH"),
  row("eLens", "E lens"),
];
const motility = [
  row("motility", "Motility", ["Full", "Restricted"]),
  row("angle", "Angle", ANGLE),
  row("angleAfter", "Angle after indentation", ANGLE),
  row("spt", "SPT", ["Patent", "Blocked"]),
];
const glaucoma = [
  row("cdr", "Cup:disc ratio", [], { kind: "number", placeholder: "0.3" }),
  row("cct", "Corneal thickness", [], { kind: "number", unit: "µm" }),
  row("targetIop", "Target IOP", [], { kind: "number", unit: "mmHg" }),
];
/** Eyes whose pressure is above the target, for the doctor to see at once. */
const overTarget = (s: SpecialtySheet) => (["R", "L"] as const).filter((e) => num(s, `iop${e}`) > num(s, `targetIop${e}`));
/** Eye examination (DigitalRx's Ocular Examination tab). Glasses have their own section: glass.ts. */
export const eyeExam: SpecialtyForm = {
  id: "eye-exam",
  title: "Eye exam",
  section: "oe",
  specialties: ["eye"],
  lineBase: -500,
  collapsed: true,
  blocks: [
    { id: "vision", title: "Vision", sides: EYES, fields: sided(vision), text: byRow("Vision", vision) },
    { id: "anterior", title: "Anterior segment", sides: EYES, fields: sided(anterior), text: byRow("Anterior segment", anterior) },
    { id: "motility", title: "Motility, angle, SPT", sides: EYES, fields: sided(motility), text: byRow("Eye movement and angle", motility) },
    {
      id: "posterior",
      title: "Posterior segment",
      fields: [{ id: "posterior", label: "Finding", kind: "text", bare: true }],
      text: (s) => named("Posterior segment", val(s, "posterior")),
    },
    {
      id: "glaucoma",
      title: "Glaucoma",
      sides: EYES,
      fields: sided(glaucoma),
      text: byRow("Glaucoma", glaucoma),
      hint: (s) =>
        join([
          overTarget(s).length > 0 && `IOP is above target: ${overTarget(s).map((e) => `${e} ${val(s, `iop${e}`)} mmHg`).join(", ")}.`,
          (["R", "L"] as const).some((e) => num(s, `cdr${e}`) > 1) && "The cup:disc ratio goes from 0 to 1.",
        ], " "),
    },
  ],
};

const yesNo = (id: string, label: string): FormField => ({ id, label, kind: "chips", options: PRESENT, lower: true });

/** Eye history (DigitalRx's Ophthalmic tab in History, with its child history). */
export const eyeHistory: SpecialtyForm = {
  id: "eye-history",
  title: "Eye history",
  section: "hx",
  specialties: ["eye"],
  lineBase: -520,
  collapsed: true,
  blocks: [
    {
      id: "ophthalmic",
      title: "Ophthalmic",
      fields: [yesNo("glaucoma", "Glaucoma"), yesNo("injury", "Ocular injury"), yesNo("retinoblastoma", "Retinoblastoma"), { id: "note", label: "Note", kind: "text", bare: true }],
    },
    {
      id: "family",
      title: "Eye disease in family",
      fields: [yesNo("familyGlaucoma", "Glaucoma"), yesNo("familyRetinoblastoma", "Retinoblastoma"), { id: "familyNote", label: "Note", kind: "text", bare: true }],
    },
    {
      id: "birth",
      title: "Birth history (child)",
      fields: [
        { id: "gestation", label: "Gestational age", kind: "number", unit: "weeks" },
        { id: "birthWeight", label: "Birth weight", kind: "number", unit: "kg" },
        { id: "nicu", label: "NICU", kind: "number", unit: "days" },
        { id: "transfusion", label: "Blood transfusion", kind: "chips", options: ["Yes", "No"], lower: true },
        { id: "birthNote", label: "Note", kind: "text", bare: true },
      ],
    },
  ],
};
