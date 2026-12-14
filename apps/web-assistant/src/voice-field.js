/**
 * Field-level headset dictation for assistant desk forms.
 * Mic accepts English or বাংলা automatically — no language toggle.
 */

import { repairSpeechTranscript, teachNameFix } from "./speech-repair.js";

export { teachNameFix, repairSpeechTranscript };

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
  const raw = repairSpeechTranscript(engineRaw);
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

let activeRecs = [];
let activeBtn = null;
let stopRequested = false;

function stopActive() {
  stopRequested = true;
  for (const rec of activeRecs) {
    try {
      rec.abort?.();
      rec.stop();
    } catch {
      /* ignore */
    }
  }
  activeRecs = [];
  if (activeBtn) {
    activeBtn.classList.remove("listening");
    activeBtn.setAttribute("aria-pressed", "false");
    activeBtn.title =
      activeBtn.dataset.voiceSex === "1"
        ? "Dictate sex — say Male/Female/Others (পুরুষ/মহিলা/অন্যান্য)"
        : "Dictate — speak English or বাংলা";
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

function applyHeard(el, transcript) {
  const repaired = repairSpeechTranscript(transcript);
  const ok = applyTranscriptToControl(el, repaired);
  if (!ok) {
    window.alert(
      el.name === "sex"
        ? `Heard “${repaired}” — say Male, Female, or Others`
        : `Could not apply “${repaired}” to this field`
    );
  }
}

async function startDesktopDictation(el, btn) {
  const dictate = window.clinicalOSDesktop?.dictateOnce;
  if (typeof dictate !== "function") return false;

  stopRequested = false;
  activeBtn = btn;
  btn.classList.add("listening");
  btn.setAttribute("aria-pressed", "true");
  btn.title = "Listening… click to stop";
  el.focus();

  try {
    const result = await dictate({ lang: "auto", seconds: 10 });
    if (stopRequested) return true;
    if (!result?.ok || !String(result.transcript || "").trim()) {
      window.alert(result?.error || "No speech heard — click Mic and speak again");
      return true;
    }
    applyHeard(el, result.transcript);
  } catch (ex) {
    window.alert(ex instanceof Error ? ex.message : "Desktop dictation failed");
  } finally {
    stopActive();
  }
  return true;
}

export async function startDictationFor(el, btn) {
  if (!el) return;

  if (activeBtn === btn && activeRecs.length) {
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

  const SR = speechCtor();
  if (!SR) {
    window.alert(
      "Voice dictation needs a microphone. Use the desktop app or a Chromium browser, and allow mic access."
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

  activeBtn = btn;
  btn.classList.add("listening");
  btn.setAttribute("aria-pressed", "true");
  btn.title = "Listening… click to stop";
  el.focus();

  let best = "";
  let bestScore = -1;
  let finished = false;

  function consider(t, c) {
    const score = (typeof c === "number" ? c : 0.7) + Math.min(0.2, t.length / 80);
    if (t && score > bestScore) {
      bestScore = score;
      best = t;
    }
  }

  function finishOnce() {
    if (finished || stopRequested) return;
    finished = true;
    const transcript = best;
    stopActive();
    if (!transcript.trim()) {
      window.alert("No speech heard — click Mic and speak again");
      return;
    }
    applyHeard(el, transcript);
  }

  const langs = ["en-US", "bn-BD"];
  for (const lang of langs) {
    const rec = new SR();
    activeRecs.push(rec);
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.onresult = (ev) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const row = ev.results[i];
        for (let j = 0; j < row.length; j++) {
          const alt = row[j];
          if (!alt) continue;
          const t = String(alt.transcript || "").trim();
          const c = typeof alt.confidence === "number" ? alt.confidence : 0.7;
          if (t) consider(t, c);
        }
        if (row.isFinal && best) {
          for (const r of activeRecs) {
            try {
              r.stop();
            } catch {
              /* ignore */
            }
          }
          finishOnce();
        }
      }
    };
    rec.onerror = (ev) => {
      const code = String(ev?.error || "");
      if (code === "aborted" || code === "no-speech") return;
      if (code === "not-allowed" || code === "service-not-allowed") {
        stopActive();
        window.alert("Microphone permission blocked. Allow mic access and try again.");
      } else if (code === "audio-capture") {
        stopActive();
        window.alert("Microphone unavailable. Check Windows Privacy → Microphone.");
      } else if (code === "network") {
        stopActive();
        window.alert(
          "Browser speech needs network — use Clinical OS desktop Mic, or open assistant in Chrome."
        );
      }
    };
    try {
      rec.start();
    } catch {
      /* one engine may fail; other can still work */
    }
  }

  window.setTimeout(() => {
    if (!finished && !stopRequested) finishOnce();
  }, 10_000);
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
  btn.textContent = "Mic";
  btn.title =
    el.name === "sex"
      ? "Dictate sex — say Male/Female/Others (পুরুষ/মহিলা/অন্যান্য)"
      : "Dictate — speak English or বাংলা";
  btn.setAttribute("aria-label", el.name === "sex" ? "Dictate sex" : "Dictate into this field");
  btn.setAttribute("aria-pressed", "false");
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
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

export function enableVoiceFields(root = document) {
  const canDictate = !!speechCtor() || isElectronShell();
  if (!canDictate) {
    const tip = document.getElementById("voice-tip");
    if (tip) tip.hidden = false;
    return;
  }
  root
    .querySelectorAll(
      "#desk input:not([type=password]):not([type=hidden]):not([type=checkbox]), #desk textarea, #desk select"
    )
    .forEach((el) => wrapControl(el));
}
