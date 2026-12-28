/**
 * Specialties as doctors write them ("Dentist", "Eye specialist", "Paediatric
 * surgeon") and as the preset packs are named ("dentistry", "ophthalmology"):
 * both map to one family, so every doctor gets their own field's presets. Each
 * family also names the generics to suggest before the doctor has used any.
 */

export type SpecialtyFamily = {
  key: string;
  match: RegExp;
  /**
   * Usual generics, as the start of the register's name. "@eye" asks for a
   * form: moxifloxacin for an eye doctor is the drops. Needs a doctor's review
   * when changed.
   */
  generics: string;
};

/** First match wins, so the narrower field comes first. */
export const FAMILIES: readonly SpecialtyFamily[] = [
  { key: "nutrition", match: /nutrition|diet(?:et|ic|it|ary)/i, generics: "cholecalciferol|calcium + vitamin d3|ferrous sulphate + folic acid|zinc|folic acid|orlistat|omega-3|cyanocobalamin + pyridoxine hydrochloride + vitamin b1|vitamin c|metformin" },
  { key: "dental", match: /dent(?:al|ist)|odont|maxillo/i, generics: "amoxicillin|metronidazole|ketorolac@tablet|paracetamol|amoxicillin + clavulanic acid|chlorhexidine@mouth|ibuprofen|cefuroxime|povidone iodine@mouth|esomeprazole|triamcinolone|aceclofenac" },
  { key: "gyne", match: /gyn|obstet|\bobs\b/i, generics: "folic acid|calcium + vitamin d3|ferrous sulphate + folic acid|metronidazole|tranexamic acid|progesterone|norethisterone|dydrogesterone|letrozole|clotrimazole@vagin|cefixime|metformin|drotaverine" },
  { key: "ultrasound", match: /ultraso|sonolog|radiolog(?!.*onco)|imaging/i, generics: "" },
  { key: "oncology", match: /oncolog|cancer|radiotherap/i, generics: "ondansetron|granisetron|dexamethasone@tablet|tamoxifen|letrozole|anastrozol|capecitabine|megestrol|tramadol|morphine|filgrastim|aprepitant|domperidone" },
  { key: "eye", match: /ophthal|\beyes?\b|optometr|retina/i, generics: "carboxymethylcellulose|olopatadine@eye|moxifloxacin@eye|hypromellose|timolol@eye|ketorolac@eye|prednisolone@eye|tobramycin@eye|nepafenac|loteprednol|latanoprost|fluorometholone|brimonidine|cyclosporine@eye|chloramphenicol@eye" },
  { key: "ent", match: /\be\.?\s?n\.?\s?t\b|otolaryng|otorhino|ear,?\s*nose/i, generics: "fluticasone furoate@nasal|fexofenadine|montelukast|xylometazoline|oxymetazoline|amoxicillin + clavulanic acid|ciprofloxacin@ear|cefuroxime|betahistine|cinnarizine|azithromycin|esomeprazole|mometasone@nasal" },
  { key: "ortho", match: /orthop/i, generics: "naproxen|aceclofenac|etoricoxib|tolperisone|baclofen|calcium + vitamin d3|cholecalciferol|esomeprazole|pregabalin|diclofenac|glucosamine|ibandronic|alendronic" },
  { key: "physical", match: /physical\s*(?:medicine|therap)|physio\s*therap|physiatr|rehabilit/i, generics: "naproxen|aceclofenac|tolperisone|baclofen|pregabalin|gabapentin|mecobalamin|etoricoxib|duloxetine|cholecalciferol|calcium + vitamin d3|esomeprazole" },
  { key: "rheum", match: /rheumat/i, generics: "methotrexate|hydroxychloroquine|sulfasalazine|folic acid|naproxen|etoricoxib|prednisolone@tablet|febuxostat|colchicine|leflunomide|tofacitinib|allopurinol|calcium + vitamin d3|esomeprazole" },
  { key: "paedsurgery", match: /(?:pa?ediatric|child).*surg/i, generics: "paracetamol|cefuroxime|ceftriaxone|metronidazole|amoxicillin + clavulanic acid|ondansetron|lactulose|flucloxacillin|zinc" },
  { key: "paeds", match: /pa?ediatri|neonat|child/i, generics: "paracetamol@syrup|paracetamol@suspension|zinc@syrup|amoxicillin@suspension|azithromycin@suspension|cefixime@suspension|salbutamol@syrup|cetirizine@syrup|domperidone@suspension|montelukast|albendazole|ondansetron@solution" },
  { key: "vascular", match: /(?<!cardio)vascular/i, generics: "aspirin|cilostazol|clopidogrel|rivaroxaban|diosmin + hesperidin|atorvastatin|enoxaprin|warfarin|pentoxifylline|pregabalin|apixaban" },
  { key: "cardio", match: /cardi/i, generics: "aspirin|clopidogrel|atorvastatin|rosuvastatin|bisoprolol|losartan|amlodipine|olmesartan|ramipril|frusemide|glyceryl trinitrate|spironolactone|carvedilol|rivaroxaban" },
  { key: "diabetes", match: /diabet(?!.*endocrin)/i, generics: "metformin|linagliptin|empagliflozin|gliclazide|sitagliptin|insulin (human)|dapagliflozin|insulin glargin|rosuvastatin|losartan|pregabalin|mecobalamin" },
  { key: "endocrine", match: /endocrin|hormone|thyroid/i, generics: "levothyroxine|carbimazole|metformin|linagliptin|empagliflozin|gliclazide|insulin (human)|insulin glargin|cholecalciferol|calcium + vitamin d3|propranolol|rosuvastatin" },
  { key: "nephro", match: /nephro|kidney|renal/i, generics: "frusemide|sodium bicarbonate|calcium acetate|sevelamer|erythropoietin|calcitriol|amlodipine|losartan|febuxostat|dapagliflozin|prednisolone@tablet|ferrous sulphate + folic acid" },
  { key: "uro", match: /(?<!ne)urolog/i, generics: "tamsulosin|dutasteride + tamsulosin|solifenacin|nitrofurantoin|potassium citrate|mirabegron|tolterodine|cefuroxime|finasteride|tadalafil|sildenafil|alfuzosin|drotaverine" },
  { key: "hepato", match: /hepat|liver/i, generics: "ursodeoxycholic|lactulose|spironolactone|propranolol|entecavir|tenofovir|rifaximin|frusemide|domperidone|vitamin e|sofosbuvir" },
  { key: "gastro", match: /gastro/i, generics: "esomeprazole|rabeprazole|vonoprazan|domperidone|mebeverine|lactulose|sucralfate|famotidine|ondansetron|rifaximin|mesalazine|ispaghula" },
  { key: "chest", match: /pulmon|respirat|chest|tubercul/i, generics: "fluticasone propionate + salmeterol|budesonide + formoterol|salbutamol@inhal|montelukast|doxophylline|ipratropium bromide + salbutamol|tiotropium|azithromycin|prednisolone@tablet|fexofenadine|ambroxol|theophylline|rifampicin" },
  { key: "neurosurgery", match: /neuro.*surg/i, generics: "pregabalin|levetiracetam|mecobalamin|naproxen|baclofen|tolperisone|dexamethasone@tablet|esomeprazole|gabapentin|ketorolac@tablet|phenytoin" },
  { key: "neuro", match: /neuro/i, generics: "clopidogrel|aspirin|levetiracetam|sodium valproate|carbamazepine|flunarizine|propranolol|amitriptyline|pizotifen|carbidopa + levodopa|pregabalin|mecobalamin|baclofen|donepezil|betahistine" },
  { key: "psych", match: /psych|mental/i, generics: "escitalopram|sertraline|mirtazapine|clonazepam|olanzapine|risperidone|quetiapine|aripiprazole|fluoxetine|amitriptyline|sodium valproate|lithium|haloperidol|propranolol" },
  { key: "haem", match: /ha?ematolog|blood/i, generics: "folic acid|ferrous sulphate|iron hydroxide|cyanocobalamin|hydroxyurea|deferasirox|eltrombopag|tranexamic acid|prednisolone@tablet|imatinib" },
  { key: "skin", match: /derma|skin|venere/i, generics: "permethrin|terbinafine|fluconazole|itraconazole|ketoconazole|fexofenadine|clobetasol|mometasone@cream|fusidic acid|adapalene|doxycycline|ivermectin|isotretinoin|hydroquinone" },
  { key: "plastic", match: /plastic|burn|cosmetic/i, generics: "silver sulphadiazine|flucloxacillin|cefuroxime|mupirocin|fusidic acid|paracetamol|ketorolac@tablet|vitamin c|zinc|esomeprazole" },
  { key: "surgery", match: /surg|laparoscop/i, generics: "cefuroxime|metronidazole|ketorolac@tablet|esomeprazole|paracetamol|ciprofloxacin@tablet|flucloxacillin|lactulose|diosmin + hesperidin|cefixime|tramadol|ondansetron" },
  { key: "general", match: /^$|general|medicine|internal|family|mbbs|other/i, generics: "paracetamol|esomeprazole|azithromycin|cefixime|domperidone|fexofenadine|montelukast|amlodipine|losartan|metformin|ciprofloxacin@tablet|naproxen|salbutamol@inhal|zinc" },
];

export const specialtyFamily = (name: string): SpecialtyFamily | null => {
  const s = name.trim();
  return FAMILIES.find((f) => f.match.test(s)) ?? null;
};

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/**
 * How near a preset is to the doctor: 2 own field, 1 general lists, 0 other.
 * Diabetes and endocrine doctors see each other's.
 */
export function specialtyTier(doctorSpecialty: string, termSpecialty: string): number {
  const t = specialtyFamily(termSpecialty);
  if (letters(doctorSpecialty) && letters(termSpecialty)) {
    const d = specialtyFamily(doctorSpecialty);
    if (letters(doctorSpecialty) === letters(termSpecialty)) return 2;
    if (d && t && FIELD[d.key] === FIELD[t.key]) return 2;
  }
  return t?.key === "general" ? 1 : 0;
}

const FIELD: Record<string, string> = { ...Object.fromEntries(FAMILIES.map((f) => [f.key, f.key])), diabetes: "endocrine" };

type Med = { g: string; form: string; boost: number; rank: number };

/** Best-ranked medicines of the specialty's usual generics: one of each, then a second one, and so on. */
export function specialtyMedicines<M extends Med>(meds: readonly M[], doctorSpecialty: string, limit: number): M[] {
  // A specialty without a family (or without medicines of its own) keeps the platform's order.
  const family = specialtyFamily(doctorSpecialty);
  const child = family?.key.startsWith("paeds");
  // A chamber writes tablets before injections, and syrup is for children.
  const formRank = (m: M) => (INJECTED.test(m.form) ? 2 : LIQUID.test(m.form) !== !!child ? 1 : 0);
  const wanted = (family?.generics ?? "").split("|").filter(Boolean);
  const pools = wanted.map((w) => {
    const [name, form] = w.split("@");
    // A single generic does not bring its combinations: "amlodipine" is not "amlodipine + atenolol".
    const fits = (m: M) => m.g === name || (m.g.startsWith(name) && !/^\w/.test(m.g.slice(name.length)) && !m.g.slice(name.length).includes(" + "));
    return meds
      .filter((m) => fits(m) && (!form || m.form.toLowerCase().includes(form)))
      .sort((a, b) => formRank(a) - formRank(b) || b.boost - a.boost || a.rank - b.rank);
  });
  const out: M[] = [];
  for (let n = 0; out.length < limit && pools.some((p) => p[n]); n++) out.push(...pools.flatMap((p) => p[n] ?? []));
  return [...new Set(out)].slice(0, limit);
}

const INJECTED = /inj|infus|\biv\b|\bim\b|raw/i;
const LIQUID = /syrup|suspension|pa?ediatric|elixir|oral (?:solution|liquid)|^solution/i;
