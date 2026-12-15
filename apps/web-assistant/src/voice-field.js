/**
 * Field-level headset dictation for assistant desk forms.
 * Focus a field (or click its Mic), speak, transcript is applied to that control.
 */

import { dictateOnceLocal, localDictateStop, probeLocalStt } from "./local-stt.js";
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
    const base =
      btn.dataset.voiceSex === "1"
        ? "Dictate sex — say Male/Female/Others (পুরুষ/মহিলা/অন্যান্য)"
        : "Dictate with headset / mic";
    btn.title = `${base} · Shift+click EN/বাংলা (${lang})`;
  });
}

function speechCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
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
    : "Listening (Whisper + Ollama)… click to stop";
  el.focus();

  try {
    const mode = dictateModeForControl(el);
    const result = await dictate({ lang: loadDictationLang(), seconds: 12, mode });
    if (stopRequested) return true;
    if (!result?.ok || !String(result.transcript || "").trim()) {
      window.alert(result?.error || "No speech heard — click Mic and speak again");
      return true;
    }
    const repaired = repairSpeechTranscript(result.transcript, {
      asName: mode === "name",
    });
    const ok = applyTranscriptToControl(el, repaired);
    if (!ok) {
      window.alert(
        el.name === "sex"
          ? `Heard “${repaired}” — say Male, Female, or Others`
          : `Could not apply “${repaired}” to this field`
      );
    }
  } catch (ex) {
    window.alert(ex instanceof Error ? ex.message : "Desktop dictation failed");
  } finally {
    stopActive();
  }
  return true;
}

async function startLocalHttpDictation(el, btn) {
  // Bangla: use Chrome/Edge Web Speech only — skip local Whisper.
  if (String(loadDictationLang() || "").toLowerCase().startsWith("bn")) return false;
  if (!(await probeLocalStt(true))) return false;

  usingLocalHttp = true;
  stopRequested = false;
  activeBtn = btn;
  activeRec = { stop: () => void localDictateStop() };
  btn.classList.add("listening");
  btn.setAttribute("aria-pressed", "true");
  btn.title = "Listening (Whisper)… click to stop";
  el.focus();

  try {
    const mode = dictateModeForControl(el);
    const result = await dictateOnceLocal({
      lang: loadDictationLang(),
      seconds: 12,
      mode,
    });
    if (stopRequested) return true;
    if (!result?.ok || !String(result.transcript || "").trim()) {
      window.alert(result?.error || "No speech heard — click Mic and speak again");
      return true;
    }
    const repaired = repairSpeechTranscript(result.transcript, {
      asName: mode === "name",
    });
    const ok = applyTranscriptToControl(el, repaired);
    if (!ok) {
      window.alert(
        el.name === "sex"
          ? `Heard “${repaired}” — say Male, Female, or Others`
          : `Could not apply “${repaired}” to this field`
      );
    }
  } catch (ex) {
    window.alert(ex instanceof Error ? ex.message : "Local Whisper dictation failed");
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

  // Electron: never use Chromium Web Speech (Google STT → network / “Dictation error”).
  if (isElectronShell()) {
    if (await startDesktopDictation(el, btn)) return;
    window.alert(
      "Desktop dictation bridge missing — fully quit Clinical OS and start the assistant desktop panel again."
    );
    return;
  }

  // Chrome/Edge on same PC: local Whisper when Desktop or start-local-stt.ps1 is running.
  if (await startLocalHttpDictation(el, btn)) return;

  const SR = speechCtor();
  if (!SR) {
    window.alert(
      "Voice dictation needs local Whisper (Desktop or start-local-stt.ps1), Chrome/Edge, or the Clinical OS desktop app."
    );
    return;
  }

  const micOk = await ensureMicPermission();
  if (!micOk) {
    window.alert(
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
      window.alert(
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
      window.alert("Microphone permission blocked. Allow mic access and try again.");
    } else if (code === "audio-capture") {
      window.alert("Microphone unavailable. Check Windows Privacy → Microphone.");
    } else if (code === "network") {
      window.alert(
        "Browser speech needs network — use Clinical OS desktop Mic, or open assistant in Chrome."
      );
    } else if (code && code !== "aborted" && code !== "no-speech") {
      window.alert("Dictation error — try again.");
    }
  };
  rec.onend = () => {
    if (!stopRequested) stopActive();
  };

  activeRec = rec;
  activeBtn = btn;
  btn.classList.add("listening");
  btn.setAttribute("aria-pressed", "true");
  btn.title = "Listening… click to stop";
  el.focus();
  try {
    rec.start();
  } catch {
    stopActive();
    window.alert("Could not start microphone. Check headset permissions.");
  }
}

function wrapControl(el) {
  if (el.dataset.voiceReady === "1") return;
  if (el.type === "password" || el.type === "hidden" || el.type === "checkbox") return;
  if (el.id === "chamber" || el.id === "patient") return; // pickers, not free dictation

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
  if (el.name === "sex") el.dataset.voiceMode = "sex";
  host.classList.add("voice-field");

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "voice-mic";
  if (el.name === "sex") btn.dataset.voiceSex = "1";
  const tag = dictationLangLabel(loadDictationLang());
  btn.textContent = `Mic·${tag}`;
  btn.title =
    el.name === "sex"
      ? `Dictate sex — Male/Female/Others · Shift+click EN/বাংলা`
      : `Dictate with headset / mic · Shift+click EN/বাংলা`;
  btn.setAttribute("aria-label", el.name === "sex" ? "Dictate sex" : "Dictate into this field");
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
  void (async () => {
    const tryEnable = async (forceProbe) => {
      const localOk = await probeLocalStt(forceProbe);
      const canDictate = !!speechCtor() || isElectronShell() || localOk;
      if (!canDictate) {
        const tip = document.getElementById("voice-tip");
        if (tip) tip.hidden = false;
        return false;
      }
      const tip = document.getElementById("voice-tip");
      if (tip) tip.hidden = true;
      wrapDeskFields(root);
      return true;
    };

    // Electron / Web Speech: wrap immediately. Local STT may warm up after Desktop boot.
    if (!!(speechCtor() || isElectronShell())) {
      wrapDeskFields(root);
    } else if (!(await tryEnable(false))) {
      let tries = 0;
      const id = window.setInterval(() => {
        void tryEnable(true).then((ok) => {
          tries += 1;
          if (ok || tries >= 20) window.clearInterval(id);
        });
      }, 3000);
    } else {
      /* local STT already up */
    }
  })();
}
