/** Assistant desk UI strings — EN / বাংলা */

export const LOCALE_KEY = "cos.assistant.locale";

export function loadLocale() {
  const v = String(localStorage.getItem(LOCALE_KEY) || "en").toLowerCase();
  return v === "bn" ? "bn" : "en";
}

export function saveLocale(locale) {
  const v = locale === "bn" ? "bn" : "en";
  localStorage.setItem(LOCALE_KEY, v);
  return v;
}

const STR = {
  en: {
    brand: "Clinical OS · Assistant",
    brandSub: "Queue · serial · vitals · fees — no full chart",
    logout: "Log out",
    logoutTitle: "Sign out of assistant desk",
    signIn: "Sign in",
    email: "Email",
    password: "Password",
    enterDesk: "Enter chamber desk",
    chamber: "Chamber",
    refreshQueue: "Refresh queue",
    refreshTip:
      "Reload today’s queue for the selected chamber from the server. Use after another desk adds patients, or if the list looks stale.",
    chamberTip: "Pick the chamber desk you are working. Queue and new serials belong to this chamber only.",
    register: "Register patient",
    registerTip:
      "Creates the patient and assigns today’s serial for this chamber. The doctor queue updates within a few seconds.",
    voiceTip:
      "Click Mic on a field (or Alt+M while focused), speak with your headset — name, age, sex, phone, vitals, etc. fill in automatically. Shift+click Mic to switch English / বাংলা. If the name spelling is wrong, edit Name, then Save spelling.",
    voiceTipError:
      "Voice dictation needs Chrome or Edge (or the Clinical OS desktop assistant). Check Windows Privacy → Microphone if it fails.",
    name: "Name",
    phone: "Phone",
    age: "Age",
    sex: "Sex",
    sexMale: "Male",
    sexFemale: "Female",
    sexOthers: "Others",
    saveSpelling: "Save spelling",
    createPatient: "Create patient",
    addToQueue: "Add to queue",
    addTip:
      "Search any existing patient by name or phone (including prior visits), set fee and vitals, then Assign serial onto today’s waiting list for this chamber.",
    patientSearch: "Patient search",
    patient: "Patient",
    fee: "Fee (BDT)",
    bp: "BP",
    pulse: "Pulse",
    assignSerial: "Assign serial",
    patientFiles: "Reports, scans and old prescriptions of the selected patient:",
    todaysQueue: "Today’s queue",
    queueTip:
      "Patients checked in today for this chamber. Current = with doctor now; Done = finished. Refresh after changes from another desk.",
    thSerial: "#",
    thPatient: "Patient",
    thPhone: "Phone",
    thFee: "Fee",
    thStatus: "Status",
    btnCurrent: "Current",
    btnDone: "Done",
    language: "Language",
    langEn: "English",
    langBn: "বাংলা",
    action: "Action",
    go: "Go",
    posTitle: "Visit-fee accounts",
    posDoctor: "Doctor",
    posToday: "Today’s till",
    posClose: "Close chamber day",
    posInvoice: "Invoice",
    posFee: "Visit fee (BDT)",
    posTendered: "Cash received (BDT)",
    posChange: "Change to patient",
    posCollect: "Collect and print invoice",
    posPaid: "Already paid",
    posUnpaid: "Unpaid",
    posOpen: "Open",
    posPick: "Pick a patient",
    posDayClosed: "Chamber day is closed. Totals are stored for the doctor.",
    posDoctorCollects: "The doctor collects visit fees. This till is view-only.",
    posAssistantCollects: "You collect visit fees. Enter cash received; change is calculated.",
    posCloseConfirm: "Close today’s chamber day and store the visit-fee total?",
  },
  bn: {
    brand: "ক্লিনিক্যাল ওএস · সহকারী",
    brandSub: "কিউ · সিরিয়াল · ভাইটালস · ফি — পূর্ণ চার্ট নেই",
    logout: "লগ আউট",
    logoutTitle: "সহকারী ডেস্ক থেকে সাইন আউট",
    signIn: "সাইন ইন",
    email: "ইমেইল",
    password: "পাসওয়ার্ড",
    enterDesk: "চেম্বার ডেস্কে প্রবেশ",
    chamber: "চেম্বার",
    refreshQueue: "কিউ রিফ্রেশ",
    refreshTip:
      "নির্বাচিত চেম্বারের আজকের কিউ সার্ভার থেকে আবার লোড করে। অন্য ডেস্ক রোগী যোগ করলে বা তালিকা পুরনো মনে হলে চাপুন।",
    chamberTip: "যে চেম্বারে কাজ করছেন সেটি বেছে নিন। কিউ ও নতুন সিরিয়াল শুধু এই চেম্বারের।",
    register: "রোগী নিবন্ধন",
    registerTip:
      "রোগী তৈরি করে এই চেম্বারে আজকের সিরিয়াল দেয়। ডাক্তারের কিউ কয়েক সেকেন্ডে আপডেট হয়।",
    voiceTip:
      "ফিল্ডে Mic (বা Alt+M) চাপুন, হেডসেটে বলুন — নাম, বয়স, লিঙ্গ, ফোন, ভাইটালস ভরে যাবে। Shift+ক্লিক করে ইংরেজি / বাংলা বদলান। নাম ভুল হলে ঠিক করে Save spelling চাপুন।",
    voiceTipError:
      "ভয়েস ডিকটেশনে Chrome বা Edge লাগে (বা Clinical OS ডেস্কটপ অ্যাসিস্ট্যান্ট)। ব্যর্থ হলে Windows Privacy → Microphone দেখুন।",
    name: "নাম",
    phone: "ফোন",
    age: "বয়স",
    sex: "লিঙ্গ",
    sexMale: "পুরুষ",
    sexFemale: "মহিলা",
    sexOthers: "অন্যান্য",
    saveSpelling: "বানান সংরক্ষণ",
    createPatient: "রোগী তৈরি",
    addToQueue: "কিউতে যোগ",
    addTip:
      "নাম বা ফোন দিয়ে যেকোনো আগের রোগী খুঁজুন (আগের ভিজিটসহ), ফি ও ভাইটালস দিন, Assign serial চাপলে আজকের অপেক্ষমাণ তালিকায় যাবে।",
    patientSearch: "রোগী খোঁজা",
    patient: "রোগী",
    fee: "ফি (টাকা)",
    bp: "রক্তচাপ",
    pulse: "নাড়ি",
    assignSerial: "সিরিয়াল দিন",
    patientFiles: "নির্বাচিত রোগীর রিপোর্ট, স্ক্যান ও পুরোনো প্রেসক্রিপশন:",
    todaysQueue: "আজকের কিউ",
    queueTip:
      "এই চেম্বারে আজ চেক-ইন করা রোগী। Current = ডাক্তারের কাছে; Done = শেষ। অন্য ডেস্ক থেকে পরিবর্তন হলে Refresh করুন।",
    thSerial: "#",
    thPatient: "রোগী",
    thPhone: "ফোন",
    thFee: "ফি",
    thStatus: "স্ট্যাটাস",
    btnCurrent: "বর্তমান",
    btnDone: "শেষ",
    language: "ভাষা",
    langEn: "English",
    langBn: "বাংলা",
    action: "অ্যাকশন",
    go: "যাও",
    posTitle: "ভিজিট ফি হিসাব",
    posDoctor: "ডাক্তার",
    posToday: "আজকের তহবিল",
    posClose: "চেম্বার দিন বন্ধ",
    posInvoice: "ইনভয়েস",
    posFee: "ভিজিট ফি (টাকা)",
    posTendered: "গৃহীত নগদ (টাকা)",
    posChange: "রোগীর ফেরত",
    posCollect: "আদায় করে ইনভয়েস ছাপুন",
    posPaid: "পরিশোধিত",
    posUnpaid: "বাকি",
    posOpen: "খুলুন",
    posPick: "রোগী বাছুন",
    posDayClosed: "চেম্বার দিন বন্ধ। মোট ডাক্তারের হিসাবে জমা আছে।",
    posDoctorCollects: "ভিজিট ফি ডাক্তার আদায় করেন। এই তহবিল শুধু দেখা যাবে।",
    posAssistantCollects: "আপনি ভিজিট ফি আদায় করবেন। গৃহীত নগদ লিখুন; ফেরত হিসাব হবে।",
    posCloseConfirm: "আজকের চেম্বার দিন বন্ধ করে ভিজিট ফির মোট জমা করবেন?",
  },
};

export function t(locale, key) {
  const pack = STR[locale === "bn" ? "bn" : "en"] || STR.en;
  return pack[key] || STR.en[key] || key;
}

export function applyUiLocale(locale) {
  const L = locale === "bn" ? "bn" : "en";
  document.documentElement.lang = L === "bn" ? "bn" : "en";
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (!key) return;
    const val = t(L, key);
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      if (el.hasAttribute("data-i18n-placeholder")) el.placeholder = val;
    } else if (el.tagName === "OPTION") {
      el.textContent = val;
    } else {
      el.textContent = val;
    }
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    if (key) el.title = t(L, key);
  });
  const langSel = document.getElementById("ui-locale");
  if (langSel) langSel.value = L;
}
