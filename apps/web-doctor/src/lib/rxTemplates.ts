export type TemplateMed = {
  query: string;
  dose: string;
  frequency: string;
  durationDays: number;
  instruction: string;
  instructionBn?: string;
};

export type RxTemplate = {
  id: string;
  label: string;
  specialty: string;
  chiefComplaint: string;
  diagnosis: string;
  advice: string;
  adviceBn: string;
  followUpDays: number | null;
  meds: TemplateMed[];
};

export const RX_TEMPLATES: RxTemplate[] = [
  {
    id: "uri",
    label: "URI / Pharyngitis",
    specialty: "General",
    chiefComplaint: "Sore throat, mild fever for 2–3 days",
    diagnosis: "Acute pharyngitis / upper respiratory tract infection",
    advice: "Warm saline gargle. Rest. Return if high fever or difficulty swallowing.",
    adviceBn: "গরম লবণ পানি দিয়ে গলা কুলি করুন। বিশ্রাম নিন। জ্বর বা গিলতে কষ্ট হলে ফিরে আসুন।",
    followUpDays: 7,
    meds: [
      {
        query: "Azithromycin 500",
        dose: "1 tab",
        frequency: "Once daily",
        durationDays: 3,
        instruction: "1 hour before meal",
        instructionBn: "খাবারের ১ ঘণ্টা আগে",
      },
      {
        query: "Paracetamol 500",
        dose: "1 tab",
        frequency: "Every 6 hours as needed",
        durationDays: 3,
        instruction: "After food",
        instructionBn: "খাবারের পরে",
      },
    ],
  },
  {
    id: "dm-fu",
    label: "DM follow-up",
    specialty: "Medicine",
    chiefComplaint: "Routine diabetes follow-up",
    diagnosis: "Type 2 Diabetes Mellitus — stable",
    advice: "Diet control. Walk 30 minutes daily.",
    adviceBn: "খাদ্য নিয়ন্ত্রণ করুন। প্রতিদিন ৩০ মিনিট হাঁটুন।",
    followUpDays: 30,
    meds: [
      {
        query: "Metformin 500",
        dose: "1 tab",
        frequency: "Twice daily",
        durationDays: 30,
        instruction: "With meals — do not skip",
        instructionBn: "খাবারের সাথে — বাদ দেবেন না",
      },
    ],
  },
  {
    id: "htn",
    label: "HTN review",
    specialty: "Medicine",
    chiefComplaint: "Blood pressure check / headache",
    diagnosis: "Essential hypertension — review",
    advice: "Check BP at home. Low-salt diet.",
    adviceBn: "বাড়িতে রক্তচাপ মাপুন। কম লবণ খান।",
    followUpDays: 14,
    meds: [
      {
        query: "Amlodipine 5",
        dose: "1 tab",
        frequency: "Once daily",
        durationDays: 30,
        instruction: "Morning — continue daily",
        instructionBn: "সকালে — প্রতিদিন চালিয়ে যান",
      },
    ],
  },
  {
    id: "gerd",
    label: "GERD / Dyspepsia",
    specialty: "General",
    chiefComplaint: "Burning in chest / upper abdomen after meals",
    diagnosis: "Gastroesophageal reflux / dyspepsia",
    advice: "Avoid spicy food late at night. Elevate head of bed. Review if vomiting blood.",
    adviceBn: "রাতে ঝাল খাবার এড়ান। মাথা উঁচু করে ঘুমান। রক্তবমি হলে জানান।",
    followUpDays: 14,
    meds: [
      {
        query: "Pantoprazole 40",
        dose: "1 tab",
        frequency: "Once daily",
        durationDays: 14,
        instruction: "Before breakfast",
        instructionBn: "সকালের খাবারের আগে",
      },
    ],
  },
  {
    id: "allergic-rhinitis",
    label: "Allergic rhinitis",
    specialty: "General",
    chiefComplaint: "Sneezing, runny nose, itchy eyes",
    diagnosis: "Allergic rhinitis",
    advice: "Avoid dust and smoke.",
    adviceBn: "ধুলা ও ধোঁয়া এড়ান।",
    followUpDays: 14,
    meds: [
      {
        query: "Fexofenadine 120",
        dose: "1 tab",
        frequency: "Once daily",
        durationDays: 7,
        instruction: "Evening — as directed",
        instructionBn: "সন্ধ্যায় — নির্দেশ অনুযায়ী",
      },
    ],
  },
  {
    id: "asthma-exacerbation",
    label: "Asthma flare",
    specialty: "Medicine",
    chiefComplaint: "Wheeze / shortness of breath",
    diagnosis: "Bronchial asthma — acute exacerbation",
    advice: "Seek care if SpO₂ drops or speech is difficult.",
    adviceBn: "শ্বাসকষ্ট বাড়লে দ্রুত চিকিৎসা নিন।",
    followUpDays: 7,
    meds: [
      {
        query: "Salbutamol inhaler",
        dose: "2 puffs",
        frequency: "Every 6 hours as needed",
        durationDays: 7,
        instruction: "Correct inhaler technique — as needed for wheeze",
        instructionBn: "সঠিক ইনহেলার কৌশল — শ্বাসকষ্টে প্রয়োজনে",
      },
    ],
  },
  {
    id: "cad-stable",
    label: "CAD / angina",
    specialty: "Cardiology",
    chiefComplaint: "Exertional chest discomfort",
    diagnosis: "Stable ischemic heart disease",
    advice: "Seek ER care for rest pain or sweating.",
    adviceBn: "বিশ্রামে ব্যথা বা ঘাম হলে জরুরি কেন্দ্রে যান।",
    followUpDays: 14,
    meds: [
      {
        query: "Aspirin 75",
        dose: "1 tab",
        frequency: "Once daily",
        durationDays: 30,
        instruction: "After food — as prescribed",
        instructionBn: "খাবারের পরে — নির্দেশিতভাবে",
      },
      {
        query: "Atorvastatin 20",
        dose: "1 tab",
        frequency: "Once daily",
        durationDays: 30,
        instruction: "At bedtime",
        instructionBn: "ঘুমানোর আগে",
      },
    ],
  },
  {
    id: "uti",
    label: "UTI",
    specialty: "Nephrology",
    chiefComplaint: "Burning micturition, frequency",
    diagnosis: "Acute cystitis / UTI",
    advice: "Drink plenty of fluids.",
    adviceBn: "প্রচুর পানি পান করুন।",
    followUpDays: 7,
    meds: [
      {
        query: "Nitrofurantoin 100",
        dose: "1 cap",
        frequency: "Twice daily",
        durationDays: 5,
        instruction: "With food — complete the course",
        instructionBn: "খাবারের সাথে — কোর্স শেষ করুন",
      },
    ],
  },
  {
    id: "migraine",
    label: "Migraine",
    specialty: "Neurology",
    chiefComplaint: "Throbbing headache with photophobia",
    diagnosis: "Migraine without aura",
    advice: "Rest in a dark room. Avoid triggers. Return if sudden worst headache.",
    adviceBn: "অন্ধকার ঘরে বিশ্রাম নিন। ট্রিগার এড়ান। হঠাৎ তীব্র মাথাব্যথায় ফিরে আসুন।",
    followUpDays: 14,
    meds: [
      {
        query: "Naproxen 500",
        dose: "1 tab",
        frequency: "Twice daily as needed",
        durationDays: 3,
        instruction: "After food",
        instructionBn: "খাবারের পরে",
      },
    ],
  },
  {
    id: "acne",
    label: "Acne",
    specialty: "Dermatology",
    chiefComplaint: "Facial acne for months",
    diagnosis: "Acne vulgaris",
    advice: "Gentle cleanser. Avoid picking.",
    adviceBn: "মৃদু ক্লিনজার ব্যবহার করুন। চেপে ভাঙবেন না।",
    followUpDays: 30,
    meds: [
      {
        query: "Adapalene 0.1",
        dose: "Apply",
        frequency: "Once daily",
        durationDays: 30,
        instruction: "At bedtime on clean skin — thin layer",
        instructionBn: "পরিষ্কার ত্বকে রাতে — পাতলা স্তর",
      },
    ],
  },
  {
    id: "oa-knee",
    label: "OA knee",
    specialty: "Orthopedics",
    chiefComplaint: "Knee pain on walking / stairs",
    diagnosis: "Osteoarthritis of knee",
    advice: "Weight control. Quadriceps exercises. Avoid prolonged squatting.",
    adviceBn: "ওজন নিয়ন্ত্রণ করুন। হাঁটুর ব্যায়াম করুন। দীর্ঘক্ষণ উকড়ু বসবেন না।",
    followUpDays: 21,
    meds: [
      {
        query: "Paracetamol 500",
        dose: "1 tab",
        frequency: "Three times daily",
        durationDays: 7,
        instruction: "After food",
        instructionBn: "খাবারের পরে",
      },
    ],
  },
  {
    id: "antenatal",
    label: "ANC visit",
    specialty: "Gynecology",
    chiefComplaint: "Routine antenatal check",
    diagnosis: "Pregnancy — antenatal visit",
    advice: "Report bleeding, reduced fetal movement, or severe headache.",
    adviceBn: "রক্তপাত, কম নড়াচড়া বা তীব্র মাথাব্যথা জানান।",
    followUpDays: 28,
    meds: [
      {
        query: "Ferrous",
        dose: "1 tab",
        frequency: "Once daily",
        durationDays: 30,
        instruction: "After food — iron + folic acid daily",
        instructionBn: "খাবারের পরে — আয়রন ও ফলিক অ্যাসিড প্রতিদিন",
      },
    ],
  },
  {
    id: "dental-caries",
    label: "Dental caries",
    specialty: "Dentistry",
    chiefComplaint: "Tooth pain on chewing",
    diagnosis: "Dental caries with pulpitis",
    advice: "Avoid very hot/cold food. Dental follow-up.",
    adviceBn: "খুব গরম/ঠান্ডা খাবার এড়ান। ডেন্টাল ফলো-আপ নিন।",
    followUpDays: 7,
    meds: [
      {
        query: "Amoxicillin 500",
        dose: "1 cap",
        frequency: "Three times daily",
        durationDays: 5,
        instruction: "After food — complete the course",
        instructionBn: "খাবারের পরে — কোর্স শেষ করুন",
      },
      {
        query: "Ibuprofen 400",
        dose: "1 tab",
        frequency: "Twice daily as needed",
        durationDays: 3,
        instruction: "After food",
        instructionBn: "খাবারের পরে",
      },
    ],
  },
];

export const ADVICE_PAIRS = [
  {
    id: "rest",
    label: "Rest + fluids",
    en: "Rest. Drink plenty of fluids. Return if symptoms worsen.",
    bn: "বিশ্রাম নিন। প্রচুর পানি পান করুন। লক্ষণ বাড়লে ফিরে আসুন।",
  },
  {
    id: "diet",
    label: "Diet + walk",
    en: "Diet control. Walk 30 minutes daily.",
    bn: "খাদ্য নিয়ন্ত্রণ করুন। প্রতিদিন ৩০ মিনিট হাঁটুন।",
  },
  {
    id: "salt",
    label: "Low salt",
    en: "Low-salt diet. Check blood pressure at home.",
    bn: "কম লবণ খান। বাড়িতে রক্তচাপ মাপুন।",
  },
];

export const FOLLOWUP_CHIPS = [
  { days: 3, label: "3d" },
  { days: 7, label: "1w" },
  { days: 14, label: "2w" },
  { days: 30, label: "1m" },
  { days: null, label: "Clear" },
];

/** @deprecated Import FREQ_OPTIONS / FREQS from `./frequency` instead. */
export { FREQS, FREQ_OPTIONS } from "./frequency";
export const DAY_CHIPS = [3, 5, 7, 10, 14, 30];
export const INSTR_CHIPS = [
  { en: "After food", bn: "খাবারের পরে" },
  { en: "Before food", bn: "খাবারের আগে" },
  { en: "With meals", bn: "খাবারের সাথে" },
  { en: "At bedtime", bn: "ঘুমানোর আগে" },
  { en: "As directed", bn: "নির্দেশ অনুযায়ী" },
];

export function templateById(id: string) {
  return RX_TEMPLATES.find((t) => t.id === id) || null;
}

/** Local calendar YYYY-MM-DD (avoid UTC off-by-one from toISOString). */
export function addDaysIso(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
