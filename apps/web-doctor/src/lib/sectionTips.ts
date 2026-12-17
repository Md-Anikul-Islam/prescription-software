/** Short how-to tips for doctor workbench sections (EN + BN). */

export type SectionTipId =
  | "pad"
  | "language"
  | "signature"
  | "patient"
  | "pedDose"
  | "allergies"
  | "flags"
  | "chronic"
  | "visitPresets"
  | "complaint"
  | "history"
  | "onExam"
  | "diagnosis"
  | "investigation"
  | "labs"
  | "medicine"
  | "rxLines"
  | "advice"
  | "followUp"
  | "sign"
  | "timeline"
  | "queue"
  | "clinicalTools"
  | "specialtyModules"
  | "clinicalCalculators";

type Tip = { en: string; bn: string };

export const SECTION_TIPS: Record<SectionTipId, Tip> = {
  pad: {
    en: "A5/A4 for Sign+print. Open Page Setting to customize header, strip fields, body columns, and footer.",
    bn: "প্রিন্টের জন্য A5/A4। হেডার, স্ট্রিপ, কলাম ও ফুটার কাস্টমাইজ করতে Page Setting খুলুন।",
  },
  language: {
    en: "Workbench labels, dose chips, and printed instructions — English or Bangla.",
    bn: "ওয়ার্কবেঞ্চ লেবেল, ডোজ চিপ ও প্রিন্ট নির্দেশনার ভাষা — ইংরেজি বা বাংলা।",
  },
  signature: {
    en: "Upload your handwritten signature once. It prints on every signed pad.",
    bn: "একবার হাতের স্বাক্ষর আপলোড করুন। স্বাক্ষরিত প্রতিটি প্যাডে ছাপা হবে।",
  },
  patient: {
    en: "Say if this chamber has an assistant. With no assistant you can register or queue patients here. Chart and Sign need a selected queue patient.",
    bn: "এই চেম্বারে সহকারী আছেন কিনা বলুন। না থাকলে এখান থেকে রোগী নিবন্ধন/কিউতে যোগ করুন। চার্ট ও সাইনের জন্য কিউ থেকে রোগী বেছে নিন।",
  },
  pedDose: {
    en: "For children under 12: enter mg/kg (and liquid strength if needed), then Apply to 1st line.",
    bn: "১২ বছরের নিচে: mg/kg দিন (প্রয়োজনে লিকুইড শক্তি), তারপর প্রথম লাইনে Apply করুন।",
  },
  allergies: {
    en: "Tap a common allergy or type a rare one and Add. NKDA means no known drug allergy. Used by safety alerts.",
    bn: "সাধারণ অ্যালার্জি ট্যাপ করুন, বা বিরলটি লিখে Add চাপুন। NKDA = জানা কোনো ওষুধ অ্যালার্জি নেই। সতর্কতায় ব্যবহৃত।",
  },
  flags: {
    en: "Mark pregnancy, kidney, or liver flags so CDSS can warn you. Add custom flags if needed.",
    bn: "গর্ভাবস্থা, কিডনি বা লিভার ফ্ল্যাগ দিন যাতে CDSS সতর্ক করে। প্রয়োজনে কাস্টম ফ্ল্যাগ যোগ করুন।",
  },
  chronic: {
    en: "Tap a chronic medicine to start searching it for this visit’s Rx.",
    bn: "দীর্ঘমেয়াদি ওষুধ ট্যাপ করলে এই ভিজিটের Rx-এ খোঁজা শুরু হবে।",
  },
  visitPresets: {
    en: "Open Visit presets to fill complaint, diagnosis, and common meds in one tap. This does not change paper layout.",
    bn: "Visit presets খুলে এক ট্যাপে অভিযোগ, রোগ ও সাধারণ ওষুধ ভরুন। কাগজের লেআউট বদলায় না।",
  },
  complaint: {
    en: "Write why the patient came today. Use Mic or Alt+M to dictate.",
    bn: "রোগী আজ কেন এসেছেন লিখুন। Mic বা Alt+M দিয়ে বলতে পারেন।",
  },
  history: {
    en: "Optional past history (e.g. HTN, DM). Prints on the left side of the pad when filled.",
    bn: "ঐচ্ছিক পূর্ব ইতিহাস (যেমন HTN, DM)। ভরলে প্যাডের বাম পাশে ছাপা হয়।",
  },
  onExam: {
    en: "Exam findings. Queue vitals also print under this section when present.",
    bn: "পরীক্ষার ফলাফল। কিউয়ের ভাইটালস থাকলে এই অংশে ছাপা হয়।",
  },
  diagnosis: {
    en: "Working diagnosis for this visit. Shows on the printed pad left column.",
    bn: "এই ভিজিটের রোগ নির্ণয়। প্রিন্ট প্যাডের বাম কলামে দেখা যায়।",
  },
  investigation: {
    en: "Tests you are ordering (CBC, X-Ray…). Prints under Investigation.",
    bn: "যে পরীক্ষা অর্ডার করছেন (CBC, X-Ray…) Investigation-এ ছাপা হবে।",
  },
  labs: {
    en: "Attach lab results for CDSS. They can also appear on the Investigation list when you print.",
    bn: "CDSS-এর জন্য ল্যাব রেজাল্ট যোগ করুন। প্রিন্টে Investigation তালিকায়ও আসতে পারে।",
  },
  medicine: {
    en: "Search brand or generic, then click a hit to add a line. Ctrl+K focuses this box.",
    bn: "ব্র্যান্ড বা জেনেরিক খুঁজুন, তারপর ক্লিক করে লাইন যোগ করুন। Ctrl+K এই বক্সে ফোকাস করে।",
  },
  rxLines: {
    en: "Mic-side dose box prints on the pad (e.g. 1 tab / 5 ml). Number chips set the amount; the small blank is custom; … opens 7–30. Form seeds tablet/syrup/injection defaults. Route stays in the dose text for now.",
    bn: "Mic-এর পাশের ডোজ বক্স প্যাডে ছাপা হয় (যেমন 1 tab / 5 ml)। সংখ্যা চিপ = পরিমাণ; ছোট খালি ঘর = কাস্টম; … = ৭–৩০। Form অনুযায়ী প্রথম ডোজ। Route আপাতত ডোজ লেখাতেই।",
  },
  advice: {
    en: "One advice box for the patient (rest, diet, walk…). Medicine how-to belongs on each Rx line under Instr. — not here.",
    bn: "একটি উপদেশ বক্স (বিশ্রাম, খাদ্য, হাঁটা…)। ওষুধের নির্দেশনা প্রতি Rx লাইনের Instr.-এ — এখানে নয়।",
  },
  followUp: {
    en: "Pick a follow-up shortcut or set the date. Prints on the pad.",
    bn: "ফলো-আপ শর্টকাট বেছে নিন বা তারিখ দিন। প্যাডে ছাপা হবে।",
  },
  sign: {
    en: "Sign+print saves the Rx and opens the BD-style pad. WhatsApp / Next patient options run after sign if enabled.",
    bn: "Sign+print Rx সংরক্ষণ করে BD-স্টাইল প্যাড খোলে। চালু থাকলে সাইনের পর WhatsApp / পরের রোগী চলে।",
  },
  timeline: {
    en: "Past visits for this patient. Re-Rx loads meds again — review, then Sign+print.",
    bn: "এই রোগীর আগের ভিজিট। Re-Rx আবার ওষুধ লোড করে — দেখে Sign+print করুন।",
  },
  queue: {
    en: "Today’s patients. Click a row to open the chart. N/J next, P/K previous.",
    bn: "আজকের রোগী। সারি ক্লিক করে চার্ট খুলুন। N/J পরের, P/K আগের।",
  },
  clinicalTools: {
    en: "Open specialty exam sheets (cardio, DM, gynae, dental…) and calculators (BMI, BSA, eGFR, GCS, TNM). Apply writes into today’s chart.",
    bn: "স্পেশালিটি শিট (কার্ডিও, ডায়াবেটিস, গাইনি, ডেন্টাল…) ও ক্যালকুলেটর (BMI, BSA, eGFR, GCS, TNM) খুলুন। Apply আজকের চার্টে লিখে।",
  },
  specialtyModules: {
    en: "Pick a specialty, fill the exam sheet, optionally tap diagnosis/investigation chips, then Apply to chart. Findings merge into complaint, O/E, diagnosis, and investigations.",
    bn: "স্পেশালিটি বেছে শিট পূরণ করুন, প্রয়োজনে রোগ/পরীক্ষা চিপ ট্যাপ করুন, তারপর Apply to chart। অভিযোগ, O/E, রোগ ও Investigation-এ মিশে যাবে।",
  },
  clinicalCalculators: {
    en: "Choose a calculator, enter or confirm inputs (patient weight/height/age prefill when available), Compute, then Apply to O/E. Confirm clinically before signing.",
    bn: "ক্যালকুলেটর বেছে ইনপুট দিন (রোগীর ওজন/উচ্চতা/বয়স থাকলে আগে ভরে), Compute, তারপর O/E-তে Apply। সাইন করার আগে ক্লিনিক্যালি নিশ্চিত করুন।",
  },
};

export function tipText(id: SectionTipId, locale: "en" | "bn") {
  const tip = SECTION_TIPS[id];
  return locale === "bn" ? tip.bn : tip.en;
}
