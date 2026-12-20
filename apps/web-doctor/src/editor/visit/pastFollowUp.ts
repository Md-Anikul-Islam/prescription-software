type FuContent = { date?: string; days?: number; texts: string[] };

/** Date `days` after `fromIso`, as yyyy-mm-dd. */
function addDays(fromIso: string, days: number): string {
  const [y, m, d] = fromIso.split("-").map(Number);
  const t = new Date(y, m - 1, d + days);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}

type PastFollowUpRx = { followUpDate: string; authoredOn: string };

/** Clinic calendar day (Bangladesh, UTC+6) for a stored authoredOn. */
function clinicDayOf(authoredOn: string, fallback: string): string {
  const t = Date.parse(authoredOn);
  if (!Number.isFinite(t)) return /^\d{4}-\d{2}-\d{2}/.exec(authoredOn)?.[0] || fallback;
  return new Date(t + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Whole days from `fromIso` to `toIso`. Null when either date is not yyyy-mm-dd. */
function daysBetween(fromIso: string, toIso: string): number | null {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(fromIso);
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(toIso);
  if (!a || !b) return null;
  const from = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const to = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.round((to - from) / 86400000);
}

/**
 * Follow-up for a repeated visit: keep the day count from today, and keep
 * texts when there is no day count (including a same-day follow-up).
 */
export function followUpFromPast(rx: PastFollowUpRx, fu: FuContent | null | undefined, today: string): FuContent | null {
  if (fu && (fu.days != null || fu.date || (fu.texts && fu.texts.length))) {
    if (fu.days != null) return { days: fu.days, date: addDays(today, fu.days), texts: fu.texts ?? [] };
    if (fu.date) {
      const from = clinicDayOf(rx.authoredOn || today, today);
      const interval = daysBetween(from, fu.date);
      if (interval != null && interval >= 0) return { days: interval, date: addDays(today, interval), texts: fu.texts ?? [] };
    }
    if (fu.texts?.length) return { texts: fu.texts };
  }
  const raw = (rx.followUpDate || "").trim();
  if (!raw) return null;
  const iso = /^\d{4}-\d{2}-\d{2}/.exec(raw)?.[0];
  if (iso) {
    const from = clinicDayOf(rx.authoredOn || today, today);
    const days = daysBetween(from, iso);
    if (days != null && days >= 0) return { days, date: addDays(today, days), texts: [] };
    return { date: today, days: 0, texts: [] };
  }
  const counted = /(\d+)\s*(days?|দিন)/i.exec(raw);
  if (counted) {
    const days = Number(counted[1]);
    return { days, date: addDays(today, days), texts: [] };
  }
  return { texts: [raw] };
}
