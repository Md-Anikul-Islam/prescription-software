/** Plain-language frequency for pharmacy verify (EN · BN). */

const FREQ_OPTIONS = [
  { value: "Once daily", labelEn: "Once daily", labelBn: "দিনে ১ বার", aliases: ["OD", "od", "1x daily", "once a day", "daily"] },
  { value: "Twice daily", labelEn: "Twice daily", labelBn: "দিনে ২ বার", aliases: ["BID", "BD", "bd", "2x daily", "twice a day"] },
  { value: "Three times daily", labelEn: "Three times daily", labelBn: "দিনে ৩ বার", aliases: ["TID", "TDS", "tds", "3x daily"] },
  { value: "Four times daily", labelEn: "Four times daily", labelBn: "দিনে ৪ বার", aliases: ["QID", "QDS", "qds", "4x daily"] },
  { value: "Every 6 hours as needed", labelEn: "Every 6 hours as needed", labelBn: "প্রয়োজনে প্রতি ৬ ঘণ্টায়", aliases: ["q6h PRN", "Q6H PRN", "PRN q6h", "SOS", "PRN"] },
  { value: "Every 8 hours", labelEn: "Every 8 hours", labelBn: "প্রতি ৮ ঘণ্টায়", aliases: ["q8h", "Q8H"] },
  { value: "At bedtime", labelEn: "At bedtime", labelBn: "ঘুমানোর সময়", aliases: ["HS", "QHS", "night", "OD night"] },
  { value: "Immediately (one dose)", labelEn: "Immediately (one dose)", labelBn: "এখনই (এক ডোজ)", aliases: ["STAT", "stat"] },
];

export function normalizeFrequency(raw) {
  const t = String(raw || "").trim();
  if (!t) return "";
  const lower = t.toLowerCase();
  const hit = FREQ_OPTIONS.find(
    (o) =>
      o.value.toLowerCase() === lower ||
      o.labelBn === t ||
      o.aliases.some((a) => a.toLowerCase() === lower)
  );
  return hit?.value || t;
}

export function formatFrequency(raw, locale = "both") {
  const value = normalizeFrequency(raw);
  if (!value) return "";
  const opt = FREQ_OPTIONS.find((o) => o.value === value);
  if (!opt) return String(raw || "").trim();
  if (locale === "en") return opt.labelEn;
  if (locale === "bn") return opt.labelBn;
  return `${opt.labelEn} · ${opt.labelBn}`;
}

export function formatDuration(raw, locale = "both") {
  const text = String(raw || "").trim();
  const m = text.match(/^(\d+)\s*d(?:ays?)?$/i) || text.match(/^(\d+)$/);
  if (!m) return text;
  const n = Math.max(1, Number(m[1]) || 1);
  const en = n === 1 ? "1 day" : `${n} days`;
  const bn = `${n} দিন`;
  if (locale === "en") return en;
  if (locale === "bn") return bn;
  if (/দিন/.test(text) && /day/i.test(text)) return text;
  return `${en} · ${bn}`;
}
