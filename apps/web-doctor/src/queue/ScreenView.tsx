import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { bnDigits } from "./rules";
import type { PublicPatient, QueuePause, QueueSetup, ScreenData } from "./types";
import "./screen.css";

/**
 * The waiting-room screen: no buttons, only what the waiting room should see.
 * Sized from its own box, so the setup page's preview looks exactly like the TV.
 */
export function ScreenView({ config, chamberName, data, offline }: { config: QueueSetup; chamberName: string; data: ScreenData | null; offline?: boolean }) {
  const { lang, layout, theme } = config;
  const bn = lang !== "en";
  const label = (b: string, e: string) => (
    <>
      {bn && <span lang="bn">{b}</span>}
      {lang !== "bn" && <span lang="en">{e}</span>}
    </>
  );
  const digits = (n: number) => (lang === "bn" ? bnDigits(n) : n);
  const name = (p: PublicPatient) => (bn ? p.nameBn || p.name : p.name || p.nameBn);

  const slides = layout === "slides" ? config.slides.filter((s) => s.on && (s.image || s.title || s.text)) : [];
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (slides.length < 2) return;
    const t = window.setInterval(() => setAt((n) => n + 1), config.slideSeconds * 1000);
    return () => window.clearInterval(t);
  }, [slides.length, config.slideSeconds]);
  const shown = slides.length ? at % slides.length : 0;

  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setClock(new Date()), 5_000);
    return () => window.clearInterval(t);
  }, []);
  const locale = lang === "bn" ? "bn-BD" : "en-GB";

  const now = data?.now;
  const pause = data?.pause && (data.pause.until === null || Date.parse(data.pause.until) > clock.getTime()) ? data.pause : null;
  const doctor = config.doctor;
  const vars = { "--scr-panel": theme.panel, "--scr-accent": theme.accent, "--scr-bg": theme.bg, "--scr-ink": theme.ink } as CSSProperties;

  const queue = (
    <section className="scr-queue">
      {/* The key restarts the highlight each time someone is called. */}
      <div className="scr-now" key={now?.call ?? "none"}>
        <h2>{label("এখন দেখছেন", "Now serving")}</h2>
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
  );

  const card = (
    <section className="scr-doc">
      {doctor.photo && <img className="scr-doc-photo" src={doctor.photo} alt="" />}
      <h3>{doctor.name}</h3>
      {doctor.degrees && <p className="scr-doc-deg">{doctor.degrees}</p>}
      {doctor.specialty && <p className="scr-doc-spec">{doctor.specialty}</p>}
      {doctor.info && <p className="scr-doc-info">{doctor.info}</p>}
    </section>
  );

  const slideShow = (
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
  );

  const main =
    layout === "doctor-left" ? [card, queue] : layout === "doctor-right" ? [queue, card] : layout === "slides" && slides.length ? [queue, slideShow] : [queue];

  return (
    <div className="scr" style={vars}>
      <div className={`scr-in is-${layout}${main.length === 1 ? " is-plain" : ""}`}>
        <header className="scr-top">
          <div className="scr-brand">
            {config.brand && <strong>{config.brand}</strong>}
            <span>{config.heading || chamberName}</span>
          </div>
          <div className="scr-clock">
            <time>{clock.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", hour12: true })}</time>
            <span>{clock.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}</span>
          </div>
          <div className="scr-sponsor">
            {(config.sponsor.logo || config.sponsor.text) && (
              <>
                {config.sponsor.logo && <img src={config.sponsor.logo} alt="" />}
                {config.sponsor.text && <span>{config.sponsor.text}</span>}
              </>
            )}
          </div>
        </header>
        <div className="scr-main">
          {main.map((part, i) => (
            <div key={i} className="scr-part">
              {part}
            </div>
          ))}
          {pause && <PauseBoard pause={pause} label={label} locale={locale} now={clock} />}
        </div>
        {(config.notice || offline) && (
          <footer className="scr-foot">
            <span className="scr-notice">{config.notice}</span>
            {offline && <span className="scr-off">{label("সংযোগ নেই", "No connection")}</span>}
          </footer>
        )}
      </div>
    </div>
  );
}

/** An announcement over the queue, with the time visits start again. */
function PauseBoard({ pause, label, locale, now }: { pause: QueuePause; label: (b: string, e: string) => ReactNode; locale: string; now: Date }) {
  const until = pause.until ? new Date(pause.until) : null;
  const left = until ? Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000)) : null;
  return (
    <div className="scr-pause" role="status">
      <h2>{label("ঘোষণা", "Announcement")}</h2>
      {pause.textBn && <p lang="bn">{pause.textBn}</p>}
      <p>{pause.text}</p>
      {until && (
        <span className="scr-pause-until">
          {label(`আবার শুরু ${until.toLocaleTimeString("bn-BD", { hour: "numeric", minute: "2-digit" })} · ${bnDigits(left!)} মিনিট`, `Back at ${until.toLocaleTimeString(locale === "bn-BD" ? "en-GB" : locale, { hour: "numeric", minute: "2-digit", hour12: true })} · ${left} min`)}
        </span>
      )}
    </div>
  );
}
