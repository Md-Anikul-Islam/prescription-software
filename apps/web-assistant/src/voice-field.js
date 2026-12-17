/**
 * Field-level headset dictation for assistant desk forms.
 * Focus a field (or click its Mic), speak, transcript is applied to that control.
 *
 * Engine policy (assistant only): always Chrome/Edge Web Speech —
 * - Web: in-browser SpeechRecognition (Chrome/Edge tab)
 * - Desktop: IPC → real Chrome/Edge helper (Electron Web Speech is unusable)
 * Doctor clinical Mic may still use Whisper; assistant intake does not.
 */

import { localDictateStop } from "./local-stt.js";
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

function normalizeSex(transcript) {
  const t = String(transcript || "")
    .toLowerCase()
    .trim()
    .replace(/[.,!?;:]+$/g, "");
  if (!t) return null;
  if (
    /\b(female|woman|girl|lady|mehela|mahila|মহিলা|নারী|মেয়ে|মেয়ে)\b/.test(t) ||
    /^f$/.test(t)
  ) {
    return "female";
  }
  if (
    (/\b(male|man|boy|gentleman|purush|পুরুষ)\b/.test(t) || /^m$/.test(t)) &&
    !/\bfemale\b/.test(t)
  ) {
    return "male";
  }
  if (/\b(other|others|non[-\s]?binary|prefer not|unspecified|অন্যান্য)\b/.test(t)) {
    return "others";
  }
  return null;
}

function extractNumber(transcript) {
  const m = String(transcript).replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? m[0] : null;
}

export function applyTranscriptToControl(el, transcript) {
  const engineRaw = String(transcript || "").trim();
  const asName = dictateModeForControl(el) === "name";
  const raw = repairSpeechTranscript(engineRaw, { asName });
  if (!el || !raw) return false;
  // Remember what the mic produced (pre-repair) so “Save spelling” can teach from one Name field.
  if (el.tagName !== "SELECT" && el.type !== "number") {
    el.dataset.voiceLastHeard = engineRaw;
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
let stopRequested = false;

let usingLocalHttp = false;

function stopActive() {
  stopRequested = true;
  try {
    void window.clinicalOSDesktop?.dictateStop?.();
  } catch {
    /* ignore */
  }
  if (usingLocalHttp) {
    void localDictateStop();
    usingLocalHttp = false;
  }
  try {
    activeRec?.abort?.();
    activeRec?.stop();
  } catch {
    /* ignore */
  }
  activeRec = null;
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

  usingLocalHttp = false;
  stopRequested = false;
  activeBtn = btn;
  // Placeholder so a second Mic click stops (IPC) instead of restarting.
  activeRec = { stop: () => void window.clinicalOSDesktop?.dictateStop?.() };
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
      seconds: 7,
      mode: "chrome",
    });
    if (stopRequested) return true;
    if (!result?.ok || !String(result.transcript || "").trim()) {
      showVoiceMsg(result?.error || "No speech heard — click Mic and speak again");
      return true;
    }
    const repaired = repairSpeechTranscript(result.transcript, {
      asName: fieldMode === "name",
    });
    const ok = applyTranscriptToControl(el, repaired);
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
    stopActive();
  }
  return true;
}

export async function startDictationFor(el, btn) {
  if (!el) return;

  if (activeBtn === btn && (activeRec || usingLocalHttp)) {
    stopActive();
    return;
  }
  stopActive();
  stopRequested = false;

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

  const rec = new SR();
  rec.lang = loadDictationLang();
  rec.continuous = false;
  rec.interimResults = false;
  rec.maxAlternatives = 3;
  rec.onresult = (ev) => {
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
    const ok = applyTranscriptToControl(el, repaired);
    if (!ok) {
      showVoiceMsg(
        el.name === "sex"
          ? `Heard “${repaired || "…"}” — say Male, Female, or Others`
          : `Could not apply “${repaired || "…"}” to this field`
      );
    }
  };
  rec.onerror = (ev) => {
    const code = String(ev?.error || "");
    stopActive();
    if (code === "not-allowed" || code === "service-not-allowed") {
      showVoiceMsg("Microphone permission blocked. Allow mic access and try again.");
    } else if (code === "audio-capture") {
      showVoiceMsg("Microphone unavailable. Check Windows Privacy → Microphone.");
    } else if (code === "network") {
      showVoiceMsg(
        "Browser speech needs network — use Clinical OS desktop Mic, or check your connection."
      );
    } else if (code && code !== "aborted" && code !== "no-speech") {
      showVoiceMsg("Dictation error — try again.");
    }
  };
  rec.onend = () => {
    if (!stopRequested) stopActive();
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
  if (el.id === "chamber" || el.id === "patient") return; // pickers, not free dictation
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
