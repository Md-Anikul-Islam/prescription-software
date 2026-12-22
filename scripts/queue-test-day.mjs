#!/usr/bin/env node
/**
 * Fills today's queue of one chamber for a waiting-room screen test, and turns
 * the screen's voice on. Safe to run again: patients already on today's queue
 * are skipped.
 *
 *   node scripts/queue-test-day.mjs [--api http://127.0.0.1:3001] [--web http://192.168.x.y:5180] [--chamber "Green Life"]
 */

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const API = arg("api", "http://127.0.0.1:3001").replace(/\/$/, "");
const WEB = arg("web", "http://127.0.0.1:5177").replace(/\/$/, "");
const CHAMBER = arg("chamber", "Green Life");

const PATIENTS = [
  ["Rahima Begum", "রহিমা বেগম", 42, "F"],
  ["Karim Uddin", "করিম উদ্দিন", 55, "M"],
  ["Salma Khatun", "সালমা খাতুন", 31, "F"],
  ["Jamal Hossain", "জামাল হোসেন", 48, "M"],
  ["Nasrin Akter", "নাসরিন আক্তার", 27, "F"],
  ["Abdul Malek", "আব্দুল মালেক", 63, "M"],
  ["Rubel Mia", "রুবেল মিয়া", 35, "M"],
  ["Fatema Khanam", "ফাতেমা খানম", 39, "F"],
  ["Mizanur Rahman", "মিজানুর রহমান", 51, "M"],
  ["Shirin Sultana", "শিরিন সুলতানা", 29, "F"],
  ["Habibur Rahman", "হাবিবুর রহমান", 60, "M"],
  ["Taslima Nasreen", "তাসলিমা নাসরিন", 44, "F"],
  ["Anwar Hossain", "আনোয়ার হোসেন", 57, "M"],
  ["Moushumi Akter", "মৌসুমী আক্তার", 24, "F"],
  ["Shafiqul Islam", "শফিকুল ইসলাম", 46, "M"],
].map(([name, nameBn, ageYears, sex], i) => ({ name, nameBn, ageYears, sex, phone: `0170010${String(i + 1).padStart(4, "0")}` }));

const SLIDES = [
  { title: "Chamber hours", text: "Saturday to Thursday, 5 pm to 9 pm. Friday closed." },
  { title: "স্বাস্থ্য পরামর্শ", text: "প্রতিদিন অন্তত ৮ গ্লাস পানি পান করুন এবং ৩০ মিনিট হাঁটুন।" },
  { title: "Please keep your report file ready", text: "Show old prescriptions and test reports to the doctor." },
];

let token = "";
async function call(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`${init.method || "GET"} ${path} → ${res.status} ${body}`);
  return body ? JSON.parse(body) : null;
}

const login = await call("/auth/login", {
  method: "POST",
  body: JSON.stringify({ email: "ayesha.rahman@clinicalos.demo", password: "Doctor123!" }),
});
token = login.accessToken;
console.log(`Signed in as ${login.user.fullName}`);

const chambers = await call("/chambers");
const chamber = chambers.find((c) => c.name.toLowerCase().includes(CHAMBER.toLowerCase())) ?? chambers[0];
console.log(`Chamber: ${chamber.name}`);

const today = await call(`/queue?chamberId=${chamber.id}`);
const onQueue = new Set(today.filter((r) => r.status === "waiting" || r.status === "current").map((r) => r.patientId));

let added = 0;
for (const p of PATIENTS) {
  const found = await call(`/patients?q=${p.phone}&take=5`);
  const patient =
    found.items.find((x) => x.phone === p.phone) ??
    (await call("/patients", { method: "POST", body: JSON.stringify({ ...p, chamberId: chamber.id }) }));
  if (onQueue.has(patient.id)) continue;
  const row = await call("/queue", { method: "POST", body: JSON.stringify({ chamberId: chamber.id, patientId: patient.id }) });
  added += 1;
  console.log(`  serial ${row.serial} · ${p.name}`);
}
console.log(`${added} patients added to today's queue`);

const setup = await call(`/queue/setup?chamberId=${chamber.id}`);
const config = {
  ...setup.config,
  lang: "both",
  names: "full",
  nextCount: 5,
  autoCall: true,
  notice: setup.config.notice || "Please keep your phone silent",
  voice: { ...setup.config.voice, on: true, where: "screen", chime: true, repeat: 2, next: true },
  slides: setup.config.slides.length
    ? setup.config.slides
    : SLIDES.map((s, i) => ({ id: `test-${i + 1}`, image: "", fit: "cover", on: true, ...s })),
};
const saved = await call("/queue/setup", { method: "PUT", body: JSON.stringify({ chamberId: chamber.id, config }) });

console.log("");
console.log(`Doctor panel : ${WEB}/#/login`);
console.log(`TV screen    : ${WEB}/#/screen/${saved.screenKey}`);
