import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { announce, announceText } from "./announce";
import { getScreen, getScreenSetup } from "./api";
import { ScreenView } from "./ScreenView";
import { isFreshCall } from "./rules";
import type { QueueSetup, ScreenData } from "./types";

const EVERY_MS = 3000;

/** The waiting-room TV, opened by its link. Keeps showing the last queue when the connection drops. */
export function ScreenPage() {
  const { key = "" } = useParams();
  const [setup, setSetup] = useState<{ chamberName: string; version: string; config: QueueSetup } | null>(null);
  const [data, setData] = useState<ScreenData | null>(null);
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const lastCall = useRef<string | null | undefined>(undefined);
  const lastPause = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    document.title = "Waiting room";
    let live = true;
    let timer = 0;
    let mine: typeof setup = null;
    const pull = async () => {
      try {
        const d = await getScreen(key);
        if (mine?.version !== d.version) {
          mine = await getScreenSetup(key);
          if (live) setSetup(mine);
        }
        if (!live) return;
        setData(d);
        setError("");
        const call = d.now?.call ?? null;
        const before = lastCall.current;
        // Only new, recent calls: after a long break in the connection the patient in the room was called long ago.
        if (call && before !== undefined && call !== before && isFreshCall(d.now?.calledAt, d.serverTime)) {
          const { voice, lang } = mine!.config;
          if (voice.on && voice.where !== "doctor") void announce(voice, lang, d.now!, d.next[0]);
        }
        if (call || before === undefined) lastCall.current = call;
        // A new announcement is read once, as the voice setup allows.
        const p = d.pause ?? null;
        const pauseKey = p?.startedAt ?? null;
        if (p && lastPause.current !== undefined && pauseKey !== lastPause.current && p.speak && isFreshCall(p.startedAt, d.serverTime)) {
          const { voice, lang } = mine!.config;
          if (voice.on && voice.where !== "doctor") void announceText(voice, lang, p.text, p.textBn);
        }
        lastPause.current = pauseKey;
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "No connection");
      } finally {
        if (live) timer = window.setTimeout(pull, EVERY_MS);
      }
    };
    void pull();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [key]);

  // Keep the TV awake. The browser drops the lock when the tab is hidden, so ask again.
  useEffect(() => {
    const stay = () => {
      if (document.visibilityState === "visible") void navigator.wakeLock?.request("screen").catch(() => undefined);
    };
    stay();
    document.addEventListener("visibilitychange", stay);
    return () => document.removeEventListener("visibilitychange", stay);
  }, []);

  if (!setup) {
    return (
      <div className="scr-page scr-wait">
        <p>{error || "Loading…"}</p>
        {error && <p>Ask the doctor for a new screen link if this does not go away.</p>}
      </div>
    );
  }

  return (
    <div className="scr-page">
      <ScreenView config={setup.config} chamberName={setup.chamberName} data={data} offline={!!error} />
      {!started && (
        <button
          type="button"
          className="scr-start"
          onClick={() => {
            // Browsers allow sound only after a press on the page.
            const { voice, lang } = setup.config;
            setStarted(true);
            void document.documentElement.requestFullscreen?.().catch(() => undefined);
            if (voice.on && voice.where !== "doctor" && window.speechSynthesis) {
              void announce({ ...voice, repeat: 1, next: false, textEn: "Sound is on.", textBn: "শব্দ চালু আছে।" }, lang, { serial: 0, name: "", nameBn: "" });
            }
          }}
        >
          <span>{setup.config.voice.on && setup.config.voice.where !== "doctor" ? "Click anywhere for full screen and sound" : "Click anywhere for full screen"}</span>
        </button>
      )}
    </div>
  );
}
