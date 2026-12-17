import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useNavigate } from "react-router-dom";
import {
  askHelper,
  clearHelperHistory,
  diagnoseHelper,
  helperContacts,
  helperHistory,
} from "../api/client";
import type {
  HelperAskResult,
  HelperContact,
  HelperFinding,
  HelperMessage,
} from "../api/types";
import { collectClientFindings, listErrors } from "../lib/errorJournal";
import { dictateOnceLocal, localDictateStop, probeLocalStt } from "../lib/localStt";
import { getOrgPublicCached } from "../lib/orgControls";
import { getStatus } from "../sync/engine";
import { useToast } from "../lib/toast";

function speakText(text: string) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const cleaned = text
    .replace(/[•●]/g, "")
    .replace(/\n+/g, ". ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 480);
  const u = new SpeechSynthesisUtterance(cleaned);
  u.rate = 1.02;
  u.pitch = 1;
  window.speechSynthesis.speak(u);
}

function stopSpeaking() {
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}

type Decorated = HelperMessage & {
  steps?: string[];
  libraryHits?: HelperAskResult["libraryHits"];
  suggestions?: string[];
  findings?: HelperFinding[];
  checks?: HelperAskResult["checks"];
};

const QUICK = [
  "Diagnose my system",
  "How do I sync?",
  "Print came out blank",
  "Show a case study",
  "Who is Super Admin?",
];

function decorateFromMeta(m: HelperMessage): Decorated {
  const meta = (m.meta || {}) as Record<string, unknown>;
  return {
    ...m,
    steps: Array.isArray(meta.steps) ? (meta.steps as string[]) : undefined,
    libraryHits: Array.isArray(meta.libraryHits)
      ? (meta.libraryHits as HelperAskResult["libraryHits"])
      : undefined,
    suggestions: Array.isArray(meta.suggestions) ? (meta.suggestions as string[]) : undefined,
    findings: Array.isArray(meta.findings) ? (meta.findings as HelperFinding[]) : undefined,
    checks: Array.isArray(meta.checks) ? (meta.checks as HelperAskResult["checks"]) : undefined,
  };
}

async function polishWithLocalLlm(
  kind: "ask" | "diagnose",
  userText: string,
  apiReply: string,
  extra?: { findings?: HelperFinding[]; checks?: HelperAskResult["checks"] }
): Promise<string> {
  const ask = window.clinicalOSDesktop?.localLlmAsk;
  if (!ask) return apiReply;
  try {
    const st = await window.clinicalOSDesktop?.localAiStatus?.();
    if (!st?.llm?.ready) return apiReply;
    const r = await ask({
      system:
        "You are Clinical OS desktop Helper. Rewrite support answers in short plain English for a busy doctor. " +
        "Lead with the likely cause, then 1–3 concrete next steps. Never invent drug doses or clinical diagnoses. " +
        "If the API already listed technical checks, keep those facts — only clarify wording.",
      user:
        kind === "diagnose"
          ? `Doctor ran system diagnose.\nQuestion: ${userText}\nAPI reply:\n${apiReply}\nFindings JSON:\n${JSON.stringify(
              { findings: extra?.findings || [], checks: extra?.checks || [] }
            ).slice(0, 3500)}`
          : `Doctor asked Helper:\n${userText}\nAPI reply:\n${apiReply}`,
      numPredict: 260,
    });
    if (r.ok && r.text.trim()) return r.text.trim();
  } catch {
    /* keep API text */
  }
  return apiReply;
}

function applyAskResult(
  result: HelperAskResult,
  setMessages: Dispatch<SetStateAction<Decorated[]>>,
  localId: string,
  userText: string,
  voiceReply: boolean,
  setContacts: (c: HelperContact[]) => void,
  setLastSuggestions: (s: string[]) => void
) {
  const decorated: Decorated = {
    ...result.reply,
    steps: result.steps,
    libraryHits: result.libraryHits,
    suggestions: result.suggestions,
    findings: result.findings,
    checks: result.checks,
  };
  setMessages((prev) => {
    const withoutLocal = prev.filter((m) => m.id !== localId);
    return [
      ...withoutLocal,
      {
        id: `${localId}-saved`,
        role: "user",
        content: userText,
        replyMode: voiceReply ? "voice" : "text",
        createdAt: new Date().toISOString(),
      },
      decorated,
    ];
  });
  if (result.contacts?.length) setContacts(result.contacts);
  if (result.suggestions?.length) setLastSuggestions(result.suggestions);
}

export function HelperDock() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"chat" | "contacts">("chat");
  const [voiceReply, setVoiceReply] = useState(false);
  const [listening, setListening] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Decorated[]>([]);
  const [contacts, setContacts] = useState<HelperContact[]>([]);
  const [lastSuggestions, setLastSuggestions] = useState<string[]>(QUICK);
  const listRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!open) {
      stopSpeaking();
      stopListening();
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const [hist, cons] = await Promise.all([helperHistory(), helperContacts()]);
        if (!cancelled) {
          setMessages(hist.map(decorateFromMeta));
          setContacts(cons);
        }
      } catch (err) {
        if (!cancelled) toast(err instanceof Error ? err.message : "Support failed to load", "err");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, toast]);

  useEffect(() => {
    if (!listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, open, tab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT") && draft.trim()) return;
      setOpen(false);
      stopSpeaking();
      stopListening();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, draft]);

  function clientContext() {
    const sync = getStatus();
    const findings = collectClientFindings(sync.message);
    const latest = listErrors(1)[0];
    return {
      clientFindings: findings,
      errorSnippet: latest
        ? `${latest.method || ""} ${latest.path || ""} ${latest.status || ""} ${latest.message}`.trim()
        : sync.lastError || undefined,
    };
  }

  async function runDiagnose() {
    if (!getOrgPublicCached().features.helperDiagnose) {
      toast("System diagnose is locked by Super Admin", "err");
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setDraft("");
    setTab("chat");
    const userText = "Diagnose my system";
    const localId = `local-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: localId,
        role: "user",
        content: userText,
        replyMode: voiceReply ? "voice" : "text",
        createdAt: new Date().toISOString(),
      },
    ]);
    try {
      const ctx = clientContext();
      const result = await diagnoseHelper(voiceReply ? "voice" : "text", {
        ...ctx,
        message: userText,
      });
      const polished = await polishWithLocalLlm("diagnose", userText, result.reply.content, {
        findings: result.findings,
        checks: result.checks,
      });
      result.reply = { ...result.reply, content: polished };
      applyAskResult(
        result,
        setMessages,
        localId,
        userText,
        voiceReply,
        setContacts,
        setLastSuggestions
      );
      if (result.speak || voiceReply) speakText(result.reply.content);
    } catch (err) {
      try {
        const hist = await helperHistory();
        setMessages(hist.map(decorateFromMeta));
      } catch {
        setMessages((prev) => prev.filter((m) => m.id !== localId));
      }
      toast(err instanceof Error ? err.message : "Diagnose failed", "err");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || busyRef.current) return;
    if (/^diagnose my system$/i.test(message)) {
      await runDiagnose();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setDraft("");
    const localId = `local-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: localId,
        role: "user",
        content: message,
        replyMode: voiceReply ? "voice" : "text",
        createdAt: new Date().toISOString(),
      },
    ]);
    try {
      const ctx = clientContext();
      let result: HelperAskResult | null = null;
      try {
        result = await askHelper(message, voiceReply ? "voice" : "text", ctx);
      } catch (apiErr) {
        // Desktop offline / API down: answer with local Qwen when ready.
        const ask = window.clinicalOSDesktop?.localLlmAsk;
        const st = await window.clinicalOSDesktop?.localAiStatus?.();
        if (ask && st?.llm?.ready) {
          const local = await ask({
            system:
              "You are Clinical OS Helper on desktop. Answer product how-to in short plain English. Never invent medical advice.",
            user: message,
            numPredict: 220,
          });
          if (local.ok && local.text.trim()) {
            result = {
              reply: {
                id: `local-llm-${Date.now()}`,
                role: "assistant",
                content: local.text.trim(),
                replyMode: voiceReply ? "voice" : "text",
                createdAt: new Date().toISOString(),
              },
              speak: voiceReply,
              contacts: [],
              libraryHits: [],
              steps: [],
              suggestions: QUICK,
              intent: "local_llm",
            };
          }
        }
        if (!result) throw apiErr;
      }
      if (result.reply?.content) {
        const polished = await polishWithLocalLlm("ask", message, result.reply.content);
        result.reply = { ...result.reply, content: polished };
      }
      applyAskResult(
        result,
        setMessages,
        localId,
        message,
        voiceReply,
        setContacts,
        setLastSuggestions
      );
      if (result.speak || voiceReply) speakText(result.reply.content);
    } catch (err) {
      // Network may have committed the ask — resync history instead of leaving a stale optimistic bubble.
      try {
        const hist = await helperHistory();
        setMessages(hist.map(decorateFromMeta));
      } catch {
        setMessages((prev) => prev.filter((m) => m.id !== localId));
      }
      toast(err instanceof Error ? err.message : "Ask failed", "err");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function openLibraryHit(id: string) {
    setOpen(false);
    navigate(`/library?open=${encodeURIComponent(id)}`);
  }

  function startListening() {
    if (listening || busyRef.current) return;
    void (async () => {
      const inElectron =
        !!window.clinicalOSDesktop || /Electron/i.test(navigator.userAgent || "");
      const desktopDictate = window.clinicalOSDesktop?.dictateOnce;

      // Electron: IPC only — never Chromium Web Speech (network errors).
      if (inElectron && typeof desktopDictate === "function") {
        setListening(true);
        try {
          const result = await desktopDictate({ lang: "en-US", seconds: 12 });
          if (result?.ok && String(result.transcript || "").trim()) {
            void send(String(result.transcript).trim());
          } else if (result?.error) {
            toast(result.error, "err");
          }
        } catch {
          toast("Desktop dictation failed — try again", "err");
        } finally {
          setListening(false);
        }
        return;
      }
      if (inElectron) {
        toast("Desktop dictation bridge missing — restart Clinical OS", "err");
        return;
      }

      // Chrome same PC: local Whisper sidecar when Desktop/STT is running.
      // Mic/device failures fall through to browser Web Speech (do not block).
      let whisperHandled = false;
      if (await probeLocalStt()) {
        setListening(true);
        try {
          const result = await dictateOnceLocal({ lang: "en-US", seconds: 12 });
          const err = String(result.error || "");
          const micFail =
            !!result.fallback ||
            /microphone|device\s*-?\d+|querying device|record failed|audio.?capture|no mic/i.test(
              err
            );
          if (result.ok && result.transcript.trim()) {
            whisperHandled = true;
            void send(result.transcript.trim());
          } else if (!micFail && result.error) {
            whisperHandled = true;
            toast(result.error, "err");
          }
        } catch (ex) {
          const msg = ex instanceof Error ? ex.message : "";
          if (!/microphone|device\s*-?\d+|querying device|record failed|audio.?capture/i.test(msg)) {
            whisperHandled = true;
            toast("Local Whisper interrupted — try again", "err");
          }
        } finally {
          setListening(false);
        }
        if (whisperHandled) return;
      }

      const SR =
        (window as unknown as { SpeechRecognition?: new () => SpeechRecognition }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognition })
          .webkitSpeechRecognition;
      if (!SR) {
        toast("Voice input needs local Whisper or a Chromium browser", "err");
        return;
      }
      setListening(true);
      const rec = new SR();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev: SpeechRecognitionEvent) => {
        const said = ev.results[0]?.[0]?.transcript || "";
        if (said) void send(said);
      };
      rec.onerror = () => {
        setListening(false);
        toast("Microphone interrupted — try again", "err");
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        setListening(false);
        toast("Could not start microphone", "err");
      }
    })();
  }

  function stopListening() {
    try {
      void window.clinicalOSDesktop?.dictateStop?.();
    } catch {
      /* ignore */
    }
    void localDictateStop();
    try {
      recognitionRef.current?.stop();
    } catch {
      /* ignore */
    }
    recognitionRef.current = null;
    setListening(false);
  }

  return (
    <>
      <button
        type="button"
        className={`helper-fab ${open ? "open" : ""}`}
        aria-label={open ? "Close clinical support" : "Open clinical support"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Close" : "Support"}
      </button>

      {open && (
        <aside className="helper-dock" aria-label="Clinical support">
          <header className="helper-head">
            <div>
              <strong>Clinical support</strong>
              <span className="muted">Plain-English help, system checks, Library, contacts</span>
            </div>
            <div className="helper-head-actions">
              <div className="helper-seg" role="tablist" aria-label="Support panels">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "chat"}
                  className={tab === "chat" ? "active" : ""}
                  onClick={() => setTab("chat")}
                >
                  Chat
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "contacts"}
                  className={tab === "contacts" ? "active" : ""}
                  onClick={() => setTab("contacts")}
                >
                  Contacts
                </button>
              </div>
              <button
                type="button"
                className="helper-close"
                aria-label="Close clinical support"
                title="Close"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
          </header>

          {tab === "contacts" ? (
            <div className="helper-contacts">
              {contacts.length === 0 ? (
                <p className="muted">No admin contacts yet.</p>
              ) : (
                contacts.map((c) => (
                  <div key={c.id} className="helper-contact-card">
                    <strong>
                      {c.label}: {c.fullName}
                    </strong>
                    {c.phone && (
                      <a href={`tel:${c.phone}`} className="helper-phone">
                        {c.phone}
                      </a>
                    )}
                    {c.email && <span className="muted">{c.email}</span>}
                  </div>
                ))
              )}
              <p className="muted small">
                Lead with clinic name + screen (Queue / Workbench / Sync / Login).
              </p>
            </div>
          ) : (
            <>
              <div className="helper-messages" ref={listRef}>
                {messages.length === 0 && (
                  <div className="helper-bubble assistant">
                    <p>
                      Ask in plain language — or tap <strong>Diagnose my system</strong> when something
                      fails. I translate technical errors (migrations, GET/POST, sync, login) into simple
                      English and tell you what to do next.
                    </p>
                    <div className="helper-chips">
                      {QUICK.filter(
                        (q) =>
                          q !== "Diagnose my system" ||
                          getOrgPublicCached().features.helperDiagnose
                      ).map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() =>
                            q === "Diagnose my system" ? void runDiagnose() : void send(q)
                          }
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`helper-bubble ${m.role === "user" ? "user" : "assistant"}`}
                  >
                    <div className="helper-bubble-body">{m.content}</div>
                    {m.role === "assistant" && m.checks && m.checks.length > 0 && (
                      <ul className="helper-checks">
                        {m.checks.map((c) => (
                          <li key={c.name} className={c.ok ? "ok" : "bad"}>
                            <strong>{c.ok ? "OK" : "Issue"}</strong> · {c.name}: {c.detail}
                          </li>
                        ))}
                      </ul>
                    )}
                    {m.role === "assistant" && m.findings && m.findings.length > 0 && (
                      <div className="helper-findings">
                        {m.findings.map((f) => (
                          <div key={f.code} className={`helper-finding ${f.severity}`}>
                            <strong>{f.title}</strong>
                            <p>{f.plain}</p>
                            <em>{f.whatToDo}</em>
                          </div>
                        ))}
                      </div>
                    )}
                    {m.role === "assistant" && m.steps && m.steps.length > 0 && (
                      <ol className="helper-steps">
                        {m.steps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                    )}
                    {m.role === "assistant" && m.libraryHits && m.libraryHits.length > 0 && (
                      <div className="helper-hits">
                        {m.libraryHits.map((h) => (
                          <button
                            key={h.id}
                            type="button"
                            className="helper-hit"
                            onClick={() => openLibraryHit(h.id)}
                          >
                            <em>{h.kind.replace("_", " ")}</em>
                            {h.title}
                          </button>
                        ))}
                      </div>
                    )}
                    {m.role === "assistant" && (
                      <button
                        type="button"
                        className="helper-speak"
                        onClick={() => speakText(m.content)}
                      >
                        Speak
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="helper-compose">
                {lastSuggestions.length > 0 && (
                  <div className="helper-chips helper-chips-compose">
                    {lastSuggestions.slice(0, 4).map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={busy}
                        onClick={() => void send(q)}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                )}
                <label className="helper-toggle">
                  <input
                    type="checkbox"
                    checked={voiceReply}
                    onChange={(e) => setVoiceReply(e.target.checked)}
                  />
                  Voice reply
                </label>
                <div className="helper-row">
                  <textarea
                    rows={2}
                    placeholder="e.g. Sync stuck · migration error · Failed to fetch · Diagnose my system"
                    value={draft}
                    disabled={busy}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void send(draft);
                      }
                    }}
                  />
                  <div className="helper-actions">
                    {getOrgPublicCached().features.helperDiagnose ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busy}
                        title="Check database, migrations, and recent errors in plain English"
                        onClick={() => void runDiagnose()}
                      >
                        Diagnose
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => (listening ? stopListening() : startListening())}
                    >
                      {listening ? "Stop mic" : "Mic"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={busy || !draft.trim()}
                      onClick={() => void send(draft)}
                    >
                      {busy ? "…" : "Ask"}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className="helper-clear"
                  disabled={busy}
                  onClick={() => {
                    void (async () => {
                      try {
                        await clearHelperHistory();
                        setMessages([]);
                        setLastSuggestions(QUICK);
                        stopSpeaking();
                        toast("Support chat cleared", "ok");
                      } catch (err) {
                        toast(err instanceof Error ? err.message : "Clear failed", "err");
                      }
                    })();
                  }}
                >
                  Clear chat
                </button>
              </div>
            </>
          )}
        </aside>
      )}
    </>
  );
}

interface SpeechRecognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
