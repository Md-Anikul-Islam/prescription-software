import type { Suggestion } from "../shared/recentTerms";

/** Bilingual advice; the Bangla line prints, the English one helps search (Banglish works too). */
export const ADV_COMMON: Suggestion[] = [
  ["Rest and drink plenty of water", "বিশ্রাম নিন ও প্রচুর পানি পান করুন", "bisram pani"],
  ["Avoid oily and spicy food", "তেল-মশলাযুক্ত খাবার এড়িয়ে চলুন", "tel mosla"],
  ["Take low-salt diet", "কম লবণ খাবেন", "kom lobon"],
  ["Walk 30 minutes daily", "প্রতিদিন ৩০ মিনিট হাঁটবেন", "hatben"],
  ["Avoid sugar and sweets", "চিনি ও মিষ্টি জাতীয় খাবার খাবেন না", "chini misti"],
  ["Stop smoking", "ধূমপান বন্ধ করুন", "dhumpan"],
  ["Check blood pressure regularly", "নিয়মিত রক্তচাপ মাপবেন", "roktochap"],
  ["Check blood sugar regularly", "নিয়মিত রক্তের সুগার মাপবেন", "sugar"],
  ["Sponge the body with water for fever", "জ্বর হলে পানি দিয়ে শরীর মুছে দিন", "jor"],
  ["Warm saline gargle", "কুসুম গরম লবণ পানি দিয়ে গার্গল করুন", "gargle"],
  ["Take oral saline after every loose stool", "প্রতিবার পাতলা পায়খানার পর খাবার স্যালাইন খাবেন", "saline"],
  ["Come back immediately if condition worsens", "অবস্থার অবনতি হলে দ্রুত যোগাযোগ করুন", "jogajog"],
  ["Do not take medicine without advice", "পরামর্শ ছাড়া কোনো ওষুধ খাবেন না", "oshudh"],
  ["Sleep 7–8 hours", "৭–৮ ঘণ্টা ঘুমাবেন", "ghum"],
].map(([label, labelBn, hint]) => ({ label, labelBn, hint }));
