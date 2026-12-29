/**
 * The standard certificate wordings. A doctor edits the filled text before
 * saving, and can keep their own wording for each type. `{{name}}` places are
 * filled from the patient's record; what is not recorded prints as a line to
 * write on. Date, signature, name and BMDC number are added by the renderer.
 */

export const CERTIFICATE_TYPES = ["fitness", "sick_leave", "medical", "referral", "discharge"] as const;
export type CertificateType = (typeof CERTIFICATE_TYPES)[number];
export type Wording = { title: string; html: string };

export const TYPE_LABELS: Record<CertificateType, string> = {
  fitness: "Fitness",
  sick_leave: "Sick leave",
  medical: "Medical",
  referral: "Referral",
  discharge: "Discharge",
};

const WHO = "<strong>{{patient.name}}</strong>, aged {{patient.age}}, {{patient.sex}}, of {{patient.address}}";

export const STANDARD: Record<CertificateType, Wording> = {
  fitness: {
    title: "Fitness Certificate",
    html:
      `<p>This is to certify that I have examined ${WHO}, on {{date}}.</p><p></p>` +
      `<p>{{patient.heShe}} was under treatment for {{diagnosis}} from {{blank}} to {{blank}}.</p><p></p>` +
      `<p>On examination today, {{patient.heShe.lower}} is found <strong>physically and mentally fit</strong> to resume normal duty / study from {{blank}}.</p><p></p>` +
      `<p>Restrictions, if any: None</p>`,
  },
  sick_leave: {
    title: "Sick Leave Certificate",
    html:
      `<p>This is to certify that ${WHO}, was examined by me on {{date}}.</p><p></p>` +
      `<p>{{patient.heShe}} is suffering from <strong>{{diagnosis}}</strong> and is under my treatment.</p><p></p>` +
      `<p>{{patient.heShe}} is advised complete rest for {{blank}} days, from {{date}} to {{blank}}, and is unable to attend {{patient.hisHer}} duty / classes during this period.</p>`,
  },
  medical: {
    title: "Medical Certificate",
    html:
      `<p>This is to certify that ${WHO}, was examined by me on {{date}}.</p><p></p>` +
      `<p><strong>Diagnosis:</strong> {{diagnosis}}</p><p><strong>Findings:</strong> {{blank}}</p><p><strong>Treatment and advice:</strong> {{blank}}</p><p></p>` +
      `<p>This certificate is issued on the patient's request for the purpose of {{blank}}.</p>`,
  },
  referral: {
    title: "Referral Certificate",
    html:
      `<p>To: {{blank}}</p><p>Department / Hospital: {{blank}}</p><p></p>` +
      `<p>Dear Colleague,</p><p>I am referring ${WHO}, for your kind evaluation and further management.</p><p></p>` +
      `<p><strong>Reason for referral:</strong> {{blank}}</p>` +
      `<p><strong>Chief complaints:</strong> {{complaints}}</p><p><strong>Diagnosis:</strong> {{diagnosis}}</p><p><strong>Past conditions:</strong> {{conditions}}</p><p><strong>Drug allergy:</strong> {{allergies}}</p>` +
      `<p><strong>Investigations:</strong></p><p>{{investigations}}</p><p><strong>Current medicines:</strong></p><p>{{medicines}}</p><p></p>` +
      `<p>Thank you for your kind cooperation.</p>`,
  },
  discharge: {
    title: "Discharge Certificate",
    html:
      `<p><strong>Patient:</strong> ${WHO}</p>` +
      `<p><strong>Date of admission:</strong> {{blank}} &nbsp; <strong>Date of discharge:</strong> {{date}} &nbsp; <strong>Ward / Bed:</strong> {{blank}}</p><p></p>` +
      `<p><strong>Final diagnosis:</strong> {{diagnosis}}</p><p><strong>Presenting complaints:</strong> {{complaints}}</p>` +
      `<p><strong>Investigations:</strong></p><p>{{investigations}}</p><p><strong>Treatment given / operation:</strong> {{blank}}</p>` +
      `<p><strong>Condition on discharge:</strong> {{blank}}</p><p></p>` +
      `<p><strong>Medicines on discharge:</strong></p><p>{{medicines}}</p><p><strong>Advice:</strong> {{blank}}</p><p><strong>Next visit:</strong> {{blank}}</p>`,
  },
};

/** The places a wording can have, for the editor's "Insert field" list. */
export const PLACES: { key: string; label: string }[] = [
  { key: "patient.name", label: "Patient name" },
  { key: "patient.age", label: "Age" },
  { key: "patient.sex", label: "Sex" },
  { key: "patient.address", label: "Address" },
  { key: "patient.phone", label: "Mobile" },
  { key: "patient.id", label: "Patient ID" },
  { key: "patient.heShe", label: "He / She" },
  { key: "patient.heShe.lower", label: "he / she" },
  { key: "patient.hisHer", label: "his / her" },
  { key: "date", label: "Today's date" },
  { key: "diagnosis", label: "Last diagnosis" },
  { key: "complaints", label: "Last complaints" },
  { key: "investigations", label: "Last investigations (list)" },
  { key: "medicines", label: "Last medicines (list)" },
  { key: "conditions", label: "Past conditions" },
  { key: "allergies", label: "Allergies" },
  { key: "blank", label: "A line to write on" },
];

export type Facts = {
  name: string;
  age?: number | null;
  sex?: string;
  address?: string;
  phone?: string;
  code: string;
  /** As printed, e.g. 28/12/2026. */
  date: string;
  diagnosis: string[];
  complaints: string[];
  investigations: string[];
  medicines: string[];
  conditions: string[];
  allergies: string[];
};

export const BLANK = "____________";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const PLACE = /\{\{\s*([a-zA-Z.]+)\s*\}\}/g;

/** The wording with this patient's facts in it. Facts are escaped; nothing is guessed. */
export function fillWording(w: Wording, f: Facts): Wording {
  const sex = (f.sex ?? "").trim().toLowerCase();
  const by = (male: string, female: string, other: string) => (sex.startsWith("m") ? male : sex.startsWith("f") ? female : other);
  const values: Record<string, string> = {
    "patient.name": f.name,
    "patient.age": f.age != null ? `${f.age} years` : "",
    "patient.sex": sex,
    "patient.address": f.address ?? "",
    "patient.phone": f.phone ?? "",
    "patient.id": f.code,
    "patient.heShe": by("He", "She", "The patient"),
    "patient.heShe.lower": by("he", "she", "the patient"),
    "patient.hisHer": by("his", "her", "their"),
    date: f.date,
    diagnosis: f.diagnosis.join(", "),
    complaints: f.complaints.join(", "),
    investigations: f.investigations.join("; "),
    medicines: f.medicines.join("; "),
    conditions: f.conditions.join(", "),
    allergies: f.allergies.join(", "),
    blank: "",
  };
  const lists: Record<string, string[]> = { investigations: f.investigations, medicines: f.medicines };
  const html = w.html
    // A list on a line of its own becomes a real list.
    .replace(/<p>\s*\{\{\s*(investigations|medicines)\s*\}\}\s*<\/p>/g, (all, key: string) => (lists[key].length ? `<ol>${lists[key].map((x) => `<li><p>${esc(x)}</p></li>`).join("")}</ol>` : all))
    // An unknown place is left as it is, so the doctor sees it.
    .replace(PLACE, (all, key: string) => (key in values ? esc(values[key].trim() || BLANK) : all));
  return { title: w.title, html };
}
