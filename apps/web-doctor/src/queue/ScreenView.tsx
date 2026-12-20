import { useEffect, useState } from "react";
import { bnDigits } from "./rules";
import type { PublicPatient, QueueSetup, ScreenData } from "./types";
import "./screen.css";

/**
 * The waiting-room screen. Sized from its own box, so the setup page's small
 * preview looks exactly like the TV.
 */
export function ScreenView({ config, chamberName, data, offline }: { config: QueueSetup; chamberName: string; data: ScreenData | null; offline?: boolean }) {
  const { lang } = config;
  const bn = lang !== "en";
  const label = (b: string, e: string) => (
    <>
      {bn && <span lang="bn">{b}</span>}
      {lang !== "bn" && <span lang="en">{e}</span>}
    </>
  );
  const digits = (n: number) => (lang === "bn" ? bnDigits(n) : n);
  const name = (p: PublicPatient) => (bn ? p.nameBn || p.name : p.name || p.nameBn);

  const slides = config.slides.filter((s) => s.on && (s.image || s.title || s.text));
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (slides.length < 2) return;
    const t = window.setInterval(() => setAt((n) => n + 1), config.slideSeconds * 1000);
    return () => window.clearInterval(t);
  }, [slides.length, config.slideSeconds]);
  const shown = slides.length ? at % slides.length : 0;

  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setClock(new Date()), 10_000);
    return () => window.clearInterval(t);
  }, []);

  const now = data?.now;
  return (
    <div className="scr">
      <div className={`scr-in${slides.length ? "" : " is-plain"}`}>
        <section className="scr-queue">
          {/* The key restarts the highlight each time someone is called. */}
          <div className="scr-now" key={now?.call ?? "none"}>
            <h2>{label("এখন চলছে", "Now serving")}</h2>
            <strong className="scr-serial">{now ? digits(now.serial) : "–"}</strong>
            <span className="scr-name">{now ? name(now) : ""}</span>
          </div>
          <div className="scr-next">
            <h2>{label("এরপর", "Next")}</h2>
            <ol>
              {data?.next.slice(0, config.nextCount).map((p) => (
                <li key={p.serial}>
                  <b>{digits(p.serial)}</b>
                  <span>{name(p)}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
        {slides.length > 0 && (
          <section className="scr-slides">
            {slides.map((s, i) => (
              <article key={s.id} className={`scr-slide${i === shown ? " is-on" : ""}${s.image ? "" : " is-text"}`} aria-hidden={i !== shown}>
                {s.image && <img src={s.image} alt="" style={{ objectFit: s.fit }} />}
                {(s.title || s.text) && (
                  <div className="scr-words">
                    {s.title && <h3>{s.title}</h3>}
                    {s.text && <p>{s.text}</p>}
                  </div>
                )}
              </article>
            ))}
          </section>
        )}
        <footer className="scr-foot">
          <strong>{config.heading || chamberName}</strong>
          <span className="scr-notice">{config.notice}</span>
          {offline && <span className="scr-off">{label("সংযোগ নেই", "No connection")}</span>}
          <time>{clock.toLocaleTimeString(lang === "bn" ? "bn-BD" : "en-GB", { hour: "numeric", minute: "2-digit", hour12: true })}</time>
        </footer>
      </div>
    </div>
  );
}
