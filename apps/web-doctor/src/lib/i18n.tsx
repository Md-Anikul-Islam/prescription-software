/** Doctor UI strings — EN / বাংলা (shell + workbench chrome). */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type UiLocale = "en" | "bn";

export const LOCALE_KEY = "cos.doctor.locale";

export function loadLocale(): UiLocale {
  try {
    const v = String(localStorage.getItem(LOCALE_KEY) || "en").toLowerCase();
    return v === "bn" ? "bn" : "en";
  } catch {
    return "en";
  }
}

export function saveLocale(locale: UiLocale): UiLocale {
  const v = locale === "bn" ? "bn" : "en";
  try {
    localStorage.setItem(LOCALE_KEY, v);
  } catch {
    /* ignore */
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = v === "bn" ? "bn" : "en";
  }
  return v;
}

const STR = {
  en: {
    brand: "Clinical OS",
    brandDesktop: "Desktop · React",
    brandWeb: "Doctor · React",
    navWorkbench: "Workbench",
    navPatients: "Patients",
    navQueue: "Queue",
    navLibrary: "Library",
    navPageSetting: "Page Setting",
    navRxEditor: "Rx editor (preview)",
    navPrintProfiles: "Print profiles",
    syncNow: "Sync now",
    signOut: "Sign out",
    activeChamber: "Active chamber",
    todaysQueue: "Today's queue",
    refresh: "Refresh",
    noChamber: "No chamber on session.",
    emptyQueue:
      "No patients in this chamber's queue today. If you have an assistant, match their chamber and Refresh. If you work alone, choose “No assistant” under Patient and add from here.",
    emptyQueueSolo:
      "Queue empty — use Patient → No assistant to register or add an existing patient to today’s serial.",
    soloAssistantQ: "Assistant for this chamber?",
    soloHasAssistant: "Yes — use Assistant desk",
    soloNoAssistant: "No — I add patients",
    soloPickHint: "Choose Yes or No for this chamber (saved on this PC).",
    soloUseAssistant: "Intake stays on the Assistant desk for this chamber. Refresh the queue when they check someone in.",
    soloIntakeHint: "Create a new patient (adds today’s serial) or search an existing one and add to queue.",
    soloName: "Name",
    soloNamePh: "Patient full name",
    soloPhonePh: "01…",
    soloAge: "Age",
    soloSex: "Sex",
    soloSexAny: "—",
    sexMale: "Male",
    sexFemale: "Female",
    sexOthers: "Others",
    soloCreateQueue: "Create + add to queue",
    soloExisting: "Existing patient",
    soloPickPatient: "Patient",
    soloAddQueue: "Add to queue",
    soloNeedName: "Enter patient name",
    soloNeedPick: "Search and select a patient first",
    soloQueued: "Queued",
    soloWorking: "Working…",
    soloFailed: "Could not add patient",
    soloRegisterLocked: "Patient registration locked by Super Admin",
    soloQueueLocked: "Queue intake locked by Super Admin",
    active: "Active",
    followUps: "Follow-ups",
    dueUpcoming: "due / upcoming",
    shortcuts: "Shortcuts (?)",
    conflicts: "Conflicts",
    prescription: "Prescription",
    clinicalTools: "Clinical tools",
    clinicalToolsTitle: "Specialty sheets + clinical calculators",
    pad: "Pad",
    language: "Language",
    langEn: "English",
    langBn: "বাংলা",
    uploadSign: "Upload sign",
    changeSign: "Change sign",
    clear: "Clear",
    patient: "Patient",
    patientSectionOpen: "Patient & intake",
    patientSectionHint: "Tap to expand assistant / add-patient options",
    noPhone: "no phone",
    allergies: "Allergies",
    noAllergies: "No allergies listed",
    selectPatient: "Select a patient from the queue (N/J next, P/K prev).",
    pedDose: "Ped dose",
    pedDoseHintKg: "mg/kg helper",
    pedDoseNeedWeight: "Add weight on patient chart for mg/kg",
    tabletMgOnly: "Tablet / mg only",
    apply1stLine: "Apply to 1st line",
    flags: "Flags",
    chronic: "Chronic",
    onChart: "On chart",
    addAllergy: "Add allergy",
    addFlag: "Add flag",
    rareAllergyPh: "Rare allergy (e.g. Cephalexin)",
    customFlagPh: "Custom flag (e.g. G6PD)",
    visitPresets: "Visit presets",
    visitPresetsHint: "seed complaint / Rx — not paper layout",
    saveMine: "+ Save mine",
    chiefComplaint: "Chief complaint",
    history: "History",
    historyPh: "Past Hx / relevant history",
    onExamination: "On examination",
    onExamPh: "O/E findings (vitals from queue also print)",
    diagnosis: "Diagnosis",
    investigation: "Investigation",
    investigationPh: "Ordered tests (CBC, X-Ray…) — attached labs also print",
    labs: "Labs",
    labsFeed: "result(s) · feeds CDSS + print",
    labsNone: "No labs yet — attach below (LIS-ready)",
    fromLabs: "From labs",
    quick: "Quick",
    testName: "Test name",
    value: "Value",
    unit: "Unit",
    attachLab: "Attach lab",
    saving: "Saving…",
    addMedicine: "Add medicine",
    medSearchLocked: "Medicine search locked by Super Admin",
    medSearchPh: "Brand or generic… (Ctrl+K)",
    medSearchNoPatient: "Search formulary… (select a patient to attach lines)",
    medSearchLockedNote: "Medicine search is locked by Super Admin.",
    pickPatientNote: "Pick a queue patient before signing — you can still search the drug list now.",
    searching: "Searching…",
    noMatches: "No matches. Try another brand or generic spelling.",
    showMore: "Show more matches",
    rxLines: "Rx lines",
    remove: "Remove",
    instr: "Instr.",
    advice: "Advice",
    followUp: "Follow-up",
    followUpDate: "Follow-up date",
    afterSign: "After sign",
    whatsApp: "WhatsApp",
    nextPatient: "Next patient",
    signPrint: "Sign + print",
    signing: "Signing…",
    shareOpenLink: "Share / open link",
    rePrint: "Re-print",
    shareLocked: "Share locked by Super Admin",
    verify: "Verify",
    visitTimeline: "Visit timeline",
    reRx: "Re-Rx",
    meds: "meds",
    med: "med",
    close: "Close",
    keyboardShortcuts: "Keyboard shortcuts",
    visitFlowPc: "Visit flow (this PC only):",
    openWaAfterSign: "Open WhatsApp with Rx link",
    openNextAfterSign: "Open next waiting patient",
    waWithoutPhone: "Still open WhatsApp if patient has no phone",
    helpBlurb:
      "Mic·EN/BN: continuous listen · confidence gate · clinical pronunciation repair · Shift+click toggles EN/বাংলা. Upload sign (header) prints on the pad. Visit presets seed complaint/Rx content (not paper layout). Save mine stores personal presets on this PC. Ped dose shows under age < 12. CDSS uses Flags + labs. One Advice box is lifestyle-only — medicine how-to stays on each Rx Instr. chip.",
    phaseDMetrics: "Phase D metrics (local):",
    resetMetrics: "Reset metrics",
    overrideCdss: "Override high/medium alerts (Y)",
    specialtyModules: "Specialty modules",
    calculators: "Calculators",
    clinicalToolsSub: "Specialty sheets + calculators — apply into today’s Rx chart",
    diagnosisChips: "Diagnosis chips",
    chamberQueue: "Chamber queue",
    serial: "Serial",
    status: "Status",
    checkIn: "Check-in",
    fee: "Fee",
    openWorkbench: "Open workbench",
    emptyQueuePage: "Empty queue for this chamber.",
    noChamberPick: "No chamber selected — pick one in the header, then refresh.",
    patients: "Patients",
    searchNamePhone: "Search by name or phone",
    startTyping: "Start typing…",
    previous: "Previous",
    next: "Next",
    pageOf: "Page",
    name: "Name",
    ageSex: "Age / sex",
    phone: "Phone",
    lastVisit: "Last visit",
    signIn: "Sign in",
    phoneLabel: "Phone",
    bmdc: "BMDC",
    otp: "OTP",
    password: "Password",
    rememberPc: "Remember this PC",
    sendOtp: "Send OTP",
    enter: "Enter clinic",
    restoring: "Restoring session…",
    pageSetting: "Page Setting",
    patientStrip: "Patient strip",
    bodyColumns: "Body columns",
    dueToday: "due today",
    overdue: "overdue",
    inDays: "in",
    days: "days",
    pregnancy: "Pregnancy",
    lactation: "Lactation",
    ckd: "CKD",
    hepatic: "Hepatic impairment",
    shortcutNext: "Next queue patient",
    shortcutPrev: "Previous queue patient",
    shortcutPreset: "Apply visit preset (1–9)",
    shortcutDrug: "Focus drug search",
    shortcutCdss: "CDSS override + sign",
    shortcutSign: "Sign + print",
    shortcutHelp: "This help",
    shortcutTools: "Specialty modules + BMI/BSA/eGFR/GCS/TNM and more",
    nkdaExpand: "No Known Drug Allergies",
    nkdaAbbrev: "NKDA",
  },
  bn: {
    brand: "ক্লিনিক্যাল ওএস",
    brandDesktop: "ডেস্কটপ · React",
    brandWeb: "ডাক্তার · React",
    navWorkbench: "ওয়ার্কবেঞ্চ",
    navPatients: "রোগী",
    navQueue: "কিউ",
    navLibrary: "লাইব্রেরি",
    navPageSetting: "পেজ সেটিং",
    navRxEditor: "Rx এডিটর (প্রিভিউ)",
    navPrintProfiles: "প্রিন্ট প্রোফাইল",
    syncNow: "সিঙ্ক করুন",
    signOut: "সাইন আউট",
    activeChamber: "সক্রিয় চেম্বার",
    todaysQueue: "আজকের কিউ",
    refresh: "রিফ্রেশ",
    noChamber: "সেশনে কোনো চেম্বার নেই।",
    emptyQueue:
      "আজ এই চেম্বারের কিউতে কোনো রোগী নেই। সহকারী থাকলে তাদের চেম্বার মিলিয়ে Refresh চাপুন। একা কাজ করলে Patient-এ “সহকারী নেই” বেছে এখান থেকে যোগ করুন।",
    emptyQueueSolo:
      "কিউ খালি — Patient → সহকারী নেই বেছে নতুন রোগী বা পুরনো রোগীকে আজকের সিরিয়ালে যোগ করুন।",
    soloAssistantQ: "এই চেম্বারে সহকারী আছেন?",
    soloHasAssistant: "হ্যাঁ — সহকারী ডেস্ক",
    soloNoAssistant: "না — আমিই যোগ করব",
    soloPickHint: "এই চেম্বারের জন্য হ্যাঁ/না বেছে নিন (এই পিসিতে সংরক্ষিত)।",
    soloUseAssistant: "এই চেম্বারের ইনটেক সহকারী ডেস্কে। তারা চেক-ইন করলে কিউ Refresh করুন।",
    soloIntakeHint: "নতুন রোগী তৈরি করে আজকের সিরিয়াল দিন, অথবা পুরনো রোগী খুঁজে কিউতে যোগ করুন।",
    soloName: "নাম",
    soloNamePh: "রোগীর পূর্ণ নাম",
    soloPhonePh: "০১…",
    soloAge: "বয়স",
    soloSex: "লিঙ্গ",
    soloSexAny: "—",
    sexMale: "পুরুষ",
    sexFemale: "মহিলা",
    sexOthers: "অন্যান্য",
    soloCreateQueue: "তৈরি + কিউতে যোগ",
    soloExisting: "পুরনো রোগী",
    soloPickPatient: "রোগী",
    soloAddQueue: "কিউতে যোগ",
    soloNeedName: "রোগীর নাম লিখুন",
    soloNeedPick: "আগে খুঁজে রোগী বেছে নিন",
    soloQueued: "কিউতে যোগ হয়েছে",
    soloWorking: "কাজ হচ্ছে…",
    soloFailed: "রোগী যোগ করা যায়নি",
    soloRegisterLocked: "সুপার অ্যাডমিন রোগী নিবন্ধন লক করেছে",
    soloQueueLocked: "সুপার অ্যাডমিন কিউ ইনটেক লক করেছে",
    active: "সক্রিয়",
    followUps: "ফলো-আপ",
    dueUpcoming: "বাকি / আসন্ন",
    shortcuts: "শর্টকাট (?)",
    conflicts: "দ্বন্দ্ব",
    prescription: "প্রেসক্রিপশন",
    clinicalTools: "ক্লিনিক্যাল টুলস",
    clinicalToolsTitle: "স্পেশালিটি শিট + ক্যালকুলেটর",
    pad: "প্যাড",
    language: "ভাষা",
    langEn: "English",
    langBn: "বাংলা",
    uploadSign: "স্বাক্ষর আপলোড",
    changeSign: "স্বাক্ষর বদলান",
    clear: "মুছুন",
    patient: "রোগী",
    patientSectionOpen: "রোগী ও ইনটেক",
    patientSectionHint: "সহকারী / রোগী যোগ অপশন খুলতে ট্যাপ করুন",
    noPhone: "ফোন নেই",
    allergies: "অ্যালার্জি",
    noAllergies: "অ্যালার্জি তালিকা নেই",
    selectPatient: "কিউ থেকে রোগী বেছে নিন (N/J পরবর্তী, P/K পূর্ববর্তী)।",
    pedDose: "শিশু ডোজ",
    pedDoseHintKg: "mg/kg সহায়ক",
    pedDoseNeedWeight: "mg/kg এর জন্য চার্টে ওজন দিন",
    tabletMgOnly: "ট্যাবলেট / শুধু mg",
    apply1stLine: "প্রথম লাইনে প্রয়োগ",
    flags: "ফ্ল্যাগ",
    chronic: "দীর্ঘমেয়াদি",
    onChart: "চার্টে",
    addAllergy: "অ্যালার্জি যোগ",
    addFlag: "ফ্ল্যাগ যোগ",
    rareAllergyPh: "বিরল অ্যালার্জি (যেমন Cephalexin)",
    customFlagPh: "কাস্টম ফ্ল্যাগ (যেমন G6PD)",
    visitPresets: "ভিজিট প্রিসেট",
    visitPresetsHint: "অভিযোগ / Rx বীজ — কাগজের লেআউট নয়",
    saveMine: "+ আমারটি সংরক্ষণ",
    chiefComplaint: "প্রধান অভিযোগ",
    history: "ইতিহাস",
    historyPh: "অতীত ইতিহাস / প্রাসঙ্গিক ইতিহাস",
    onExamination: "পরীক্ষা (O/E)",
    onExamPh: "O/E ফাইন্ডিংস (কিউয়ের ভাইটালসও প্রিন্ট হয়)",
    diagnosis: "রোগ নির্ণয়",
    investigation: "তদন্ত",
    investigationPh: "অর্ডারকৃত পরীক্ষা (CBC, X-Ray…) — সংযুক্ত ল্যাবও প্রিন্ট হয়",
    labs: "ল্যাব",
    labsFeed: "ফলাফল · CDSS + প্রিন্ট",
    labsNone: "এখনও ল্যাব নেই — নিচে সংযুক্ত করুন",
    fromLabs: "ল্যাব থেকে",
    quick: "দ্রুত",
    testName: "পরীক্ষার নাম",
    value: "মান",
    unit: "একক",
    attachLab: "ল্যাব যোগ",
    saving: "সংরক্ষণ হচ্ছে…",
    addMedicine: "ওষুধ যোগ",
    medSearchLocked: "মেডিসিন সার্চ সুপার অ্যাডমিন লক করেছে",
    medSearchPh: "ব্র্যান্ড বা জেনেরিক… (Ctrl+K)",
    medSearchNoPatient: "ফর্মুয়ারি খুঁজুন… (লাইন যোগে রোগী বেছে নিন)",
    medSearchLockedNote: "মেডিসিন সার্চ সুপার অ্যাডমিন লক করেছে।",
    pickPatientNote: "সাইন করার আগে কিউ থেকে রোগী নিন — এখনও ওষুধ খুঁজতে পারবেন।",
    searching: "খোঁজা হচ্ছে…",
    noMatches: "কোনো মিল নেই। অন্য বানান চেষ্টা করুন।",
    showMore: "আরও মিল দেখান",
    rxLines: "Rx লাইন",
    remove: "সরান",
    instr: "নির্দেশ",
    advice: "উপদেশ",
    followUp: "ফলো-আপ",
    followUpDate: "ফলো-আপ তারিখ",
    afterSign: "সাইনের পর",
    whatsApp: "হোয়াটসঅ্যাপ",
    nextPatient: "পরবর্তী রোগী",
    signPrint: "সাইন + প্রিন্ট",
    signing: "সাইন হচ্ছে…",
    shareOpenLink: "শেয়ার / লিংক খুলুন",
    rePrint: "আবার প্রিন্ট",
    shareLocked: "শেয়ার সুপার অ্যাডমিন লক করেছে",
    verify: "ভেরিফাই",
    visitTimeline: "ভিজিট টাইমলাইন",
    reRx: "Re-Rx",
    meds: "ওষুধ",
    med: "ওষুধ",
    close: "বন্ধ",
    keyboardShortcuts: "কীবোর্ড শর্টকাট",
    visitFlowPc: "ভিজিট ফ্লো (শুধু এই পিসি):",
    openWaAfterSign: "সাইন+প্রিন্টের পর হোয়াটসঅ্যাপ খুলুন",
    openNextAfterSign: "সাইন+প্রিন্টের পর পরবর্তী রোগী খুলুন",
    waWithoutPhone: "ফোন না থাকলেও হোয়াটসঅ্যাপ খুলুন",
    helpBlurb:
      "Mic·EN/BN: ধারাবাহিক শ্রবণ · কনফিডেন্স গেট · ক্লিনিক্যাল উচ্চারণ মেরামত · Shift+ক্লিক EN/বাংলা। হেডারে স্বাক্ষর আপলোড প্যাডে ছাপা হয়। ভিজিট প্রিসেট অভিযোগ/Rx বীজ (কাগজের লেআউট নয়)। Save mine এই পিসিতে ব্যক্তিগত প্রিসেট রাখে। বয়স < ১২ এ শিশু ডোজ। CDSS ফ্ল্যাগ + ল্যাব। একটি উপদেশ বক্স শুধু জীবনযাত্রা — ওষুধের নির্দেশ প্রতি Rx Instr. চিপে।",
    phaseDMetrics: "Phase D মেট্রিক্স (লোকাল):",
    resetMetrics: "মেট্রিক্স রিসেট",
    overrideCdss: "উচ্চ/মাঝারি অ্যালার্ট ওভাররাইড (Y)",
    specialtyModules: "স্পেশালিটি মডিউল",
    calculators: "ক্যালকুলেটর",
    clinicalToolsSub: "স্পেশালিটি শিট + ক্যালকুলেটর — আজকের Rx চার্টে প্রয়োগ",
    diagnosisChips: "রোগ নির্ণয় চিপ",
    chamberQueue: "চেম্বার কিউ",
    serial: "সিরিয়াল",
    status: "স্ট্যাটাস",
    checkIn: "চেক-ইন",
    fee: "ফি",
    openWorkbench: "ওয়ার্কবেঞ্চ খুলুন",
    emptyQueuePage: "এই চেম্বারের কিউ খালি।",
    noChamberPick: "চেম্বার নির্বাচিত নয় — হেডার থেকে বেছে নিয়ে রিফ্রেশ করুন।",
    patients: "রোগী",
    searchNamePhone: "নাম বা ফোন দিয়ে খুঁজুন",
    startTyping: "টাইপ করুন…",
    previous: "পূর্ববর্তী",
    next: "পরবর্তী",
    pageOf: "পৃষ্ঠা",
    name: "নাম",
    ageSex: "বয়স / লিঙ্গ",
    phone: "ফোন",
    lastVisit: "শেষ ভিজিট",
    signIn: "সাইন ইন",
    phoneLabel: "ফোন",
    bmdc: "বিএমডিসি",
    otp: "ওটিপি",
    password: "পাসওয়ার্ড",
    rememberPc: "এই পিসি মনে রাখুন",
    sendOtp: "ওটিপি পাঠান",
    enter: "ক্লিনিকে প্রবেশ",
    restoring: "সেশন পুনরুদ্ধার…",
    pageSetting: "পেজ সেটিং",
    patientStrip: "রোগী স্ট্রিপ",
    bodyColumns: "বডি কলাম",
    dueToday: "আজ বাকি",
    overdue: "মেয়াদোত্তীর্ণ",
    inDays: "",
    days: "দিনে",
    pregnancy: "গর্ভাবস্থা",
    lactation: "স্তন্যদান",
    ckd: "সি কে ডি",
    hepatic: "যকৃতের সমস্যা",
    shortcutNext: "পরবর্তী কিউ রোগী",
    shortcutPrev: "পূর্ববর্তী কিউ রোগী",
    shortcutPreset: "ভিজিট প্রিসেট (১–৯)",
    shortcutDrug: "ওষুধ সার্চে ফোকাস",
    shortcutCdss: "CDSS ওভাররাইড + সাইন",
    shortcutSign: "সাইন + প্রিন্ট",
    shortcutHelp: "এই সাহায্য",
    shortcutTools: "স্পেশালিটি মডিউল + BMI/BSA/eGFR/GCS/TNM ইত্যাদি",
    nkdaExpand: "জানা কোনো ওষুধ অ্যালার্জি নেই (No Known Drug Allergies)",
    nkdaAbbrev: "NKDA",
  },
} as const;

export type MsgKey = keyof typeof STR.en;

export function t(locale: UiLocale, key: MsgKey): string {
  const pack = locale === "bn" ? STR.bn : STR.en;
  return pack[key] || STR.en[key] || key;
}

type LocaleCtx = {
  locale: UiLocale;
  setLocale: (next: UiLocale) => void;
};

const LocaleContext = createContext<LocaleCtx | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<UiLocale>(() => loadLocale());

  useEffect(() => {
    saveLocale(locale);
  }, [locale]);

  const setLocale = useCallback((next: UiLocale) => {
    setLocaleState(saveLocale(next));
  }, []);

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleCtx {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error("useLocale must be used within LocaleProvider");
  }
  return ctx;
}

/** Safe outside provider (defaults to saved locale). */
export function useUiLocale(): UiLocale {
  const ctx = useContext(LocaleContext);
  return ctx?.locale ?? loadLocale();
}

export function useT() {
  const { locale } = useLocale();
  return useCallback((key: MsgKey) => t(locale, key), [locale]);
}

/** Display label for stored clinical flag values (EN chart keys). */
export function flagLabel(locale: UiLocale, value: string): string {
  const map: Record<string, MsgKey> = {
    Pregnancy: "pregnancy",
    Lactation: "lactation",
    CKD: "ckd",
    "Hepatic impairment": "hepatic",
  };
  const key = map[value];
  return key ? t(locale, key) : value;
}
