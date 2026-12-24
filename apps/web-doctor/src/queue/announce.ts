import { announcement } from "./rules";
import type { PublicPatient, QueueSetup } from "./types";

/**
 * Speaks calls with the voices of this browser or computer: no internet
 * account or audio files needed. Bangla depends on the computer having a
 * Bangla voice; without one, English is spoken instead.
 */

const synth = () => (typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null);

let loading: Promise<SpeechSynthesisVoice[]> | null = null;

/** Chrome fills the voice list a moment after the page opens. */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const s = synth();
  if (!s) return Promise.resolve([]);
  if (s.getVoices().length) return Promise.resolve(s.getVoices());
  loading ??= new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(t);
      s.removeEventListener("voiceschanged", done);
      loading = null;
      resolve(s.getVoices());
    };
    const t = window.setTimeout(done, 1500);
    s.addEventListener("voiceschanged", done);
  });
  return loading;
}

function pickVoice(voices: SpeechSynthesisVoice[], lang: "en" | "bn"): SpeechSynthesisVoice | undefined {
  const want = lang === "bn" ? ["bn-bd", "bn-in", "bn"] : ["en-in", "en-gb", "en-us", "en"];
  const code = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-").toLowerCase();
  for (const w of want) {
    const hits = voices.filter((v) => code(v).startsWith(w));
    if (hits.length) return hits.find((v) => /natural|google|premium|enhanced/i.test(v.name)) ?? hits.find((v) => v.default) ?? hits[0];
  }
  return undefined;
}

export const hasBanglaVoice = async () => !!pickVoice(await loadVoices(), "bn");

/** Two soft notes, so people look up before the number is read. */
async function chime() {
  const Ctx = window.AudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  try {
    if (ctx.state === "suspended") await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]);
    if (ctx.state !== "running") return;
    [659.25, 523.25].forEach((hz, i) => {
      const at = ctx.currentTime + i * 0.38;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.35, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.95);
    });
    await new Promise((r) => setTimeout(r, 1200));
  } finally {
    void ctx.close();
  }
}

const spokenName = (p: PublicPatient, lang: "en" | "bn") => (lang === "bn" ? p.nameBn || p.name : p.name || p.nameBn).trim();

/** Splits a call so the name is read on its own, slower: voices rush through names they do not know. */
function withSlowName(text: string, name: string): Array<{ text: string; slow?: boolean }> {
  const at = name ? text.indexOf(name) : -1;
  if (at < 0) return [{ text }];
  const before = text.slice(0, at).trim();
  const after = text.slice(at + name.length).replace(/^[\s,]+/, "").trim();
  return [...(before ? [{ text: before }] : []), { text: name, slow: true }, ...(after && !/^[.।!?]$/.test(after) ? [{ text: after }] : [])];
}

// Chrome drops an utterance that nothing refers to, and the call stops half way.
let speaking: SpeechSynthesisUtterance[] = [];
let turn = 0;

/** Announces a call. A newer call replaces one still being read. */
export async function announce(voice: QueueSetup["voice"], lang: QueueSetup["lang"], now: PublicPatient, next?: PublicPatient | null) {
  const mine = ++turn;
  const s = synth();
  s?.cancel();
  const voices = await loadVoices();
  if (mine === turn && voice.chime) await chime().catch(() => undefined);
  if (mine !== turn || !s) return;

  const bn = pickVoice(voices, "bn");
  const en = pickVoice(voices, "en");
  const langs: Array<"en" | "bn"> = lang === "both" ? (bn ? ["bn", "en"] : ["en"]) : lang === "bn" && bn ? ["bn"] : ["en"];

  const lines: Array<{ text: string; lang: "en" | "bn"; slow?: boolean }> = [];
  const add = (template: string, p: PublicPatient, l: "en" | "bn") => lines.push(...withSlowName(announcement(template, p, l), spokenName(p, l)).map((x) => ({ ...x, lang: l })));
  for (let i = 0; i < voice.repeat; i += 1) {
    for (const l of langs) add(l === "bn" ? voice.textBn : voice.textEn, now, l);
  }
  if (voice.next && next) {
    for (const l of langs) add(l === "bn" ? voice.nextBn : voice.nextEn, next, l);
  }
  speaking = lines.map((line) => {
    const u = new SpeechSynthesisUtterance(line.text);
    const v = line.lang === "bn" ? bn : en;
    if (v) u.voice = v;
    u.lang = v?.lang ?? (line.lang === "bn" ? "bn-BD" : "en-US");
    u.rate = line.slow ? Math.max(0.6, voice.rate * 0.8) : voice.rate;
    return u;
  });
  for (const u of speaking) s.speak(u);
}

/** Reads an announcement (not a call) in the screen's languages: Bangla text in Bangla, the rest in English. */
export async function announceText(voice: QueueSetup["voice"], lang: QueueSetup["lang"], text: string, textBn = "") {
  const mine = ++turn;
  const s = synth();
  s?.cancel();
  const voices = await loadVoices();
  if (mine === turn && voice.chime) await chime().catch(() => undefined);
  if (mine !== turn || !s) return;
  const bn = pickVoice(voices, "bn");
  const en = pickVoice(voices, "en");
  const isBangla = (t: string) => /[\u0980-\u09ff]/.test(t);
  const lines: Array<{ text: string; lang: "en" | "bn" }> = [];
  if (lang !== "en" && bn) {
    const b = textBn || (isBangla(text) ? text : "");
    if (b) lines.push({ text: b, lang: "bn" });
  }
  if (lang !== "bn" || !bn) {
    if (text && !isBangla(text)) lines.push({ text, lang: "en" });
  }
  speaking = lines.map((line) => {
    const u = new SpeechSynthesisUtterance(line.text);
    const v = line.lang === "bn" ? bn : en;
    if (v) u.voice = v;
    u.lang = v?.lang ?? (line.lang === "bn" ? "bn-BD" : "en-US");
    u.rate = voice.rate;
    return u;
  });
  for (const u of speaking) s.speak(u);
}
