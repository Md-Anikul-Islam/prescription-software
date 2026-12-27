/**
 * Field-level headset dictation for assistant desk forms.
 * Focus a field (or click its Mic), speak, transcript is applied to that control.
 *
 * Engine policy (assistant only): always Chrome/Edge Web Speech —
 * - Web: in-browser SpeechRecognition (Chrome/Edge tab)
 * - Desktop: IPC → real Chrome/Edge helper (Electron Web Speech is unusable)
 * Only doctor medicine search uses Whisper; assistant intake does not.
 */

import {
  dictateModeForControl,
  repairSpeechTranscript,
  teachNameFix,
} from "./speech-repair.js";

export { teachNameFix, repairSpeechTranscript, dictateModeForControl };

const DICT_LANG_KEY = "cos.assistant.dictationLang";

export function loadDictationLang() {
  const v = String(localStorage.getItem(DICT_LANG_KEY) || "en-US");
  return v.toLowerCase().startsWith("bn") ? "bn-BD" : "en-US";
}

export function saveDictationLang(lang) {
  const next = String(lang || "").toLowerCase().startsWith("bn") ? "bn-BD" : "en-US";
  localStorage.setItem(DICT_LANG_KEY, next);
  return next;
}

export function toggleDictationLang(current) {
  return saveDictationLang(String(current || "").toLowerCase().startsWith("bn") ? "en-US" : "bn-BD");
}

function dictationLangLabel(lang) {
  return String(lang || "").toLowerCase().startsWith("bn") ? "BN" : "EN";
}

function syncMicLabels(root = document) {
  const lang = loadDictationLang();
  const tag = dictationLangLabel(lang);
  root.querySelectorAll(".voice-mic").forEach((btn) => {
    if (btn.classList.contains("listening")) return;
    btn.textContent = `Mic·${tag}`;
    btn.title = `Dictate with headset / mic · Shift+click EN/বাংলা (${lang})`;
  });
}

function speechCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

/** Non-blocking toast (replaces window.alert for mic / dictation messages). */
function showVoiceMsg(message, kind = "err") {
  const text = String(message || "").trim();
  if (!text) return;
  let host = document.getElementById("cos-voice-toast-host");
  if (!host) {
    host = document.createElement("div");
    host.id = "cos-voice-toast-host";
    host.setAttribute("aria-live", "polite");
    host.style.cssText =
      "position:fixed;z-index:99999;right:16px;bottom:16px;display:flex;flex-direction:column;gap:8px;max-width:min(420px,calc(100vw - 32px));pointer-events:none;";
    document.body.appendChild(host);
  }
  const el = document.createElement("div");
  el.className = `cos-voice-toast cos-voice-toast-${kind}`;
  el.textContent = text;
  el.style.cssText =
    kind === "ok"
      ? "pointer-events:auto;background:#0b5f4b;color:#fff;padding:12px 14px;border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.22);font:600 0.9rem/1.35 system-ui,sans-serif;"
      : "pointer-events:auto;background:#7a1f1f;color:#fff;padding:12px 14px;border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.22);font:600 0.9rem/1.35 system-ui,sans-serif;";
  host.appendChild(el);
  window.setTimeout(() => {
    el.remove();
    if (host && !host.childElementCount) host.remove();
  }, 5200);
}

const VOICE_OFFLINE_MESSAGE = "No internet connection. Your device must be connected to the internet to use voice input.";
const ONLINE_PROBES = ["https://www.gstatic.com/generate_204", "https://www.cloudflare.com/cdn-cgi/trace"];
let onlineAt = 0;

function alertVoiceOffline() {
  onlineAt = 0;
  window.alert(VOICE_OFFLINE_MESSAGE);
}

/** False, after an alert, when the device cannot reach the internet. */
async function requireVoiceOnline() {
  if (!navigator.onLine) {
    alertVoiceOffline();
    return false;
  }
  if (Date.now() - onlineAt < 30000) return true;
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 2500);
  try {
    // A LAN without internet still reports navigator.onLine.
    await Promise.any(ONLINE_PROBES.map((u) => fetch(`${u}?t=${Date.now()}`, { mode: "no-cors", cache: "no-store", signal: ctrl.signal })));
    onlineAt = Date.now();
    return true;
  } catch {
    alertVoiceOffline();
    return false;
  } finally {
    window.clearTimeout(timer);
    ctrl.abort();
  }
}

function normalizeSex(transcript) {
  const t = String(transcript || "")
    .toLowerCase()
    .trim()
    .replace(/[.,!?;:]+$/g, "");
  if (!t) return null;
  if (
    /\b(female|woman|girl|lady|mehela|mahila)\b/.test(t) ||
    /মহিলা|নারী|মেয়ে|মেয়ে/.test(t) ||
    /^f$/.test(t)
  ) {
    return "female";
  }
  if (
    (/\b(male|man|boy|gentleman|purush)\b/.test(t) || /পুরুষ|ছেলে/.test(t) || /^m$/.test(t)) &&
    !/\bfemale\b/.test(t)
  ) {
    return "male";
  }
  if (/\b(other|others|non[-\s]?binary|prefer not|unspecified)\b/.test(t) || /অন্যান্য/.test(t)) {
    return "others";
  }
  return null;
}

const DIGIT_WORDS = {
  zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4",
  five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  শূন্য: "0", এক: "1", দুই: "2", তিন: "3", চার: "4",
  পাঁচ: "5", ছয়: "6", ছয়: "6", সাত: "7", আট: "8", নয়: "9", নয়: "9",
};

/** Chrome bn-BD writes Bangla digits; forms store ASCII digits. */
function asciiDigits(transcript) {
  return String(transcript || "")
    .replace(/[০-৯]/g, (ch) => String("০১২৩৪৫৬৭৮৯".indexOf(ch)))
    .split(/\s+/)
    .map((w) => DIGIT_WORDS[w.toLowerCase().replace(/[.,।]+$/, "")] ?? w)
    .join(" ");
}

function extractNumber(transcript) {
  const t = asciiDigits(transcript).replace(/,/g, "");
  // "3 5" spoken digit by digit
  const spaced = t.match(/(?:^|\s)(\d(?:\s+\d)+)(?:\s|$|[.।])/);
  if (spaced) return spaced[1].replace(/\s+/g, "");
  const m = t.match(/\d+(?:\.\d+)?/);
  return m ? m[0] : null;
}

function extractPhone(transcript) {
  const t = asciiDigits(transcript);
  const digits = t.replace(/\D/g, "");
  if (!digits) return null;
  return /^\s*(\+|plus\b)/i.test(t) ? `+${digits}` : digits;
}

function extractBp(transcript) {
  const nums = asciiDigits(transcript).match(/\d{2,3}/g);
  return nums && nums.length >= 2 ? `${nums[0]}/${nums[1]}` : null;
}

function setControlValue(el, value) {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

export function applyTranscriptToControl(el, transcript) {
  const engineRaw = String(transcript || "")
    .trim()
    .replace(/[.।]+$/, "")
    .trim();
  const asName = dictateModeForControl(el) === "name";
  const raw = repairSpeechTranscript(engineRaw, { asName });
  if (!el || !raw) return false;
  // Remember what the mic produced (pre-repair) so “Save spelling” can teach from one Name field.
  if (el.tagName !== "SELECT" && el.type !== "number") {
    const before = el.value?.trim();
    const prevHeard = el.dataset.voiceLastHeard;
    el.dataset.voiceLastHeard = before && prevHeard ? `${prevHeard} ${engineRaw}` : engineRaw;
  }

  if (el.name === "phone" || el.type === "tel") {
    const phone = extractPhone(engineRaw);
    return phone ? setControlValue(el, phone) : false;
  }
  if (el.name === "bp") {
    const bp = extractBp(engineRaw);
    return bp ? setControlValue(el, bp) : false;
  }
  if (el.id === "pq") {
    // Search box: a new spoken query replaces the previous one.
    const digits = asciiDigits(engineRaw);
    return setControlValue(el, /^[\d\s+-]+$/.test(digits) ? extractPhone(digits) : raw);
  }

  if (el.tagName === "SELECT") {
    const sex = el.name === "sex" || el.dataset.voiceMode === "sex" ? normalizeSex(raw) : null;
    if (sex) {
      const opt = [...el.options].find((o) => o.value.toLowerCase() === sex);
      if (opt) {
        el.value = opt.value;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }
    }
    const lower = raw.toLowerCase().replace(/[.,!?;:]+$/g, "");
    const byText = [...el.options].find(
      (o) =>
        o.value.toLowerCase() === lower ||
        o.textContent.trim().toLowerCase() === lower ||
        o.textContent.trim().toLowerCase().startsWith(lower)
    );
    if (byText) {
      el.value = byText.value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    return false;
  }

  if (
    el.type === "number" ||
    el.name === "ageYears" ||
    el.name === "feeBdt" ||
    el.name === "pulse"
  ) {
    const n = extractNumber(raw);
    if (!n) return false;
    el.value = n;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  const next = el.value?.trim() ? `${el.value.trim()} ${raw}` : raw;
  el.value = next;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

let activeRec = null;
let activeBtn = null;
let session = 0;

function stopActive() {
  session += 1;
  const rec = activeRec;
  activeRec = null;
  try {
    if (rec?.abort) rec.abort();
    else rec?.stop();
  } catch {
    /* ignore */
  }
  if (activeBtn) {
    activeBtn.classList.remove("listening");
    activeBtn.setAttribute("aria-pressed", "false");
    activeBtn.title = "Dictate with headset / mic";
    activeBtn = null;
  }
}

async function ensureMicPermission() {
  if (!navigator.mediaDevices?.getUserMedia) return true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return true;
  } catch {
    return false;
  }
}

function isElectronShell() {
  return !!window.clinicalOSDesktop || /Electron/i.test(navigator.userAgent || "");
}

async function startDesktopDictation(el, btn) {
  const dictate = window.clinicalOSDesktop?.dictateOnce;
  if (typeof dictate !== "function") return false;

  const mine = session;
  activeBtn = btn;
  // Placeholder so a second Mic click stops (IPC) instead of restarting.
  const handle = { stop: () => void window.clinicalOSDesktop?.dictateStop?.() };
  activeRec = handle;
  btn.classList.add("listening");
  btn.setAttribute("aria-pressed", "true");
  const wantBn = String(loadDictationLang() || "").toLowerCase().startsWith("bn");
  btn.title = wantBn
    ? "Listening (Chrome/Edge · বাংলা)… click to stop"
    : "Listening (Chrome/Edge · English)… click to stop";
  el.focus();

  try {
    const fieldMode = dictateModeForControl(el);
    // Always Chrome/Edge helper — assistant never uses Whisper.
    const result = await dictate({
      lang: loadDictationLang(),
      seconds: 10,
      mode: "chrome",
    });
    const heard = String(result?.transcript || "").trim();
    // Stopping keeps what was heard; only an empty capture is silent.
    if (mine !== session && !heard) return true;
    if (!result?.ok || !heard) {
      if (/internet connection/i.test(result?.error || "")) alertVoiceOffline();
      else showVoiceMsg(result?.error || "No speech heard — click Mic and speak again");
      return true;
    }
    const repaired = repairSpeechTranscript(heard, {
      asName: fieldMode === "name",
    });
    const ok = applyTranscriptToControl(el, heard);
    if (!ok) {
      showVoiceMsg(
        el.name === "sex"
          ? `Heard “${repaired}” — say Male, Female, or Others`
          : `Could not apply “${repaired}” to this field`
      );
    }
  } catch (ex) {
    showVoiceMsg(ex instanceof Error ? ex.message : "Desktop dictation failed");
  } finally {
    if (activeRec === handle) {
      activeRec = null;
      stopActive();
    }
  }
  return true;
}

export async function startDictationFor(el, btn) {
  if (!el) return;

  if (activeBtn === btn && activeRec) {
    stopActive();
    return;
  }
  stopActive();
  const mine = session;
  if (!(await requireVoiceOnline()) || mine !== session) return;

  // Electron: IPC → real Chrome/Edge helper (in-app Web Speech → network errors).
  if (isElectronShell()) {
    if (await startDesktopDictation(el, btn)) return;
    showVoiceMsg(
      "Desktop dictation bridge missing — fully quit Clinical OS and start the assistant desktop panel again."
    );
    return;
  }

  // Web assistant: Chrome/Edge in-browser Web Speech only (no Whisper sidecar).
  const SR = speechCtor();
  if (!SR) {
    showVoiceMsg(
      "Voice dictation needs Chrome or Edge (Web Speech). Open this panel in Chrome/Edge, or use the Clinical OS desktop assistant."
    );
    return;
  }

  const micOk = await ensureMicPermission();
  if (!micOk) {
    showVoiceMsg(
      "Microphone permission blocked. Allow the mic for this browser/app under Windows Privacy → Microphone, then try again."
    );
    return;
  }
  if (mine !== session) return;

  const rec = new SR();
  rec.lang = loadDictationLang();
  rec.continuous = false;
  rec.interimResults = false;
  rec.maxAlternatives = 3;
  rec.onresult = (ev) => {
    if (activeRec !== rec) return;
    let best = "";
    let bestScore = -1;
    const row = ev.results?.[0];
    if (row) {
      for (let i = 0; i < row.length; i++) {
        const alt = row[i];
        const conf = typeof alt.confidence === "number" ? alt.confidence : 0.7;
        if (conf > bestScore) {
          bestScore = conf;
          best = alt.transcript || "";
        }
      }
    }
    const repaired = repairSpeechTranscript(best);
    const ok = applyTranscriptToControl(el, best);
    if (!ok) {
      showVoiceMsg(
        el.name === "sex"
          ? `Heard “${repaired || "…"}” — say Male, Female, or Others`
          : `Could not apply “${repaired || "…"}” to this field`
      );
    }
  };
  rec.onerror = (ev) => {
    if (activeRec !== rec) return;
    const code = String(ev?.error || "");
    stopActive();
    if (code === "not-allowed" || code === "service-not-allowed") {
      showVoiceMsg("Microphone permission blocked. Allow mic access and try again.");
    } else if (code === "audio-capture") {
      showVoiceMsg("Microphone unavailable. Check Windows Privacy → Microphone.");
    } else if (code === "network") {
      alertVoiceOffline();
    } else if (code === "no-speech") {
      showVoiceMsg("No speech heard — click Mic and speak again");
    } else if (code && code !== "aborted") {
      showVoiceMsg("Dictation error — try again.");
    }
  };
  rec.onend = () => {
    if (activeRec === rec) stopActive();
  };

  activeRec = rec;
  activeBtn = btn;
  btn.classList.add("listening");
  btn.setAttribute("aria-pressed", "true");
  btn.title = String(loadDictationLang() || "")
    .toLowerCase()
    .startsWith("bn")
    ? "Listening (Chrome/Edge · বাংলা)… click to stop"
    : "Listening (Chrome/Edge · English)… click to stop";
  el.focus();
  try {
    rec.start();
  } catch {
    stopActive();
    showVoiceMsg("Could not start microphone. Check headset permissions.");
  }
}

function wrapControl(el) {
  if (el.dataset.voiceReady === "1") return;
  if (el.type === "password" || el.type === "hidden" || el.type === "checkbox") return;
  if (["chamber", "patient", "pos-doctor", "ui-locale"].includes(el.id)) return; // pickers, not free dictation
  if (["date", "time", "datetime-local", "file", "radio", "range", "color"].includes(el.type)) return;
  // Sex is dropdown-only — no Mic anywhere in the product.
  if (el.name === "sex" || el.dataset.voiceMode === "sex") {
    el.dataset.voiceReady = "1";
    return;
  }

  const host = el.closest("label.field") || el.parentElement;
  if (!host) {
    el.dataset.voiceReady = "1";
    return;
  }
  if (host.querySelector(":scope > .voice-mic, :scope > .field-head .voice-mic")) {
    el.dataset.voiceReady = "1";
    return;
  }

  el.dataset.voiceReady = "1";
  host.classList.add("voice-field");

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "voice-mic";
  const tag = dictationLangLabel(loadDictationLang());
  btn.textContent = `Mic·${tag}`;
  btn.title = `Dictate with headset / mic · Shift+click EN/বাংলা`;
  btn.setAttribute("aria-label", "Dictate into this field");
  btn.setAttribute("aria-pressed", "false");
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) {
      toggleDictationLang(loadDictationLang());
      syncMicLabels(document);
      return;
    }
    void startDictationFor(el, btn);
  });

  const span = host.querySelector(":scope > span");
  if (span) {
    const head = document.createElement("div");
    head.className = "field-head";
    span.replaceWith(head);
    head.appendChild(span);
    head.appendChild(btn);
  } else {
    host.insertBefore(btn, el);
  }

  el.addEventListener("keydown", (e) => {
    if (e.altKey && (e.key === "m" || e.key === "M")) {
      e.preventDefault();
      void startDictationFor(el, btn);
    }
  });
}

function wrapDeskFields(root = document) {
  root
    .querySelectorAll(
      "#desk input:not([type=password]):not([type=hidden]):not([type=checkbox]), #desk textarea, #desk select"
    )
    .forEach((el) => wrapControl(el));
  syncMicLabels(root);
}

export function enableVoiceFields(root = document) {
  const canDictate = !!speechCtor() || isElectronShell();
  const tip = document.getElementById("voice-tip");
  if (tip) tip.hidden = canDictate;
  if (canDictate) wrapDeskFields(root);
}
