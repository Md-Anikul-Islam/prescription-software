import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { getDialog } from "../lib/dialog";
import { useToast } from "../lib/toast";
import { announce, hasBanglaVoice } from "./announce";
import { getSetup, newScreenLink, openLiveScreen, saveSetup, screenUrl } from "./api";
import { publicName } from "./rules";
import { ScreenView } from "./ScreenView";
import { slideImage } from "./slideImage";
import { useQueue } from "./store";
import { DEFAULT_THEME, LAYOUTS, sameTheme, THEMES } from "./themes";
import { MAX_SLIDES, type QueueSetup, type QueueSlide, type ScreenData, type ScreenDoctor, type ScreenTheme, type SetupResult } from "./types";
import "./queue.css";

const SAMPLE = [
  { serial: 6, name: "Rahima Begum", nameBn: "রহিমা বেগম" },
  { serial: 7, name: "Karim Uddin", nameBn: "করিম উদ্দিন" },
  { serial: 9, name: "Salma Khatun", nameBn: "সালমা খাতুন" },
  { serial: 8, name: "Jamal Hossain", nameBn: "জামাল হোসেন" },
  { serial: 10, name: "Nasrin Akter", nameBn: "নাসরিন আক্তার" },
  { serial: 11, name: "Abdul Malek", nameBn: "আব্দুল মালেক" },
  { serial: 12, name: "Rubel Mia", nameBn: "রুবেল মিয়া" },
];

/** Unsaved edits per chamber, kept when the doctor leaves the page and comes back. */
const drafts = new Map<string, QueueSetup>();

/** What the waiting room sees and hears, per chamber: slides, names, language and voice. */
export function QueueSetupPage() {
  const { chamberId } = useQueue();
  const { session } = useAuth();
  const chamberName = session?.chambers.find((c) => c.id === chamberId)?.name ?? "";
  const [loaded, setLoaded] = useState<SetupResult | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!chamberId) return;
    let live = true;
    setLoaded(null);
    setError("");
    getSetup(chamberId)
      .then((s) => live && setLoaded(s))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the setup"));
    return () => {
      live = false;
    };
  }, [chamberId, attempt]);

  if (!chamberId || !loaded) {
    return (
      <div className="q">
        <h1>Screen and voice setup</h1>
        {error ? (
          <p className="q-error" role="alert">
            {error}{" "}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </p>
        ) : (
          <p className="q-muted">{chamberId ? "Loading…" : "Add a chamber first."}</p>
        )}
      </div>
    );
  }
  const doctor = session?.doctor;
  const chamber = session?.chambers.find((c) => c.id === chamberId);
  const profile: ScreenDoctor = {
    photo: doctor?.avatarUrl ?? "",
    name: doctor?.name ?? "",
    degrees: doctor?.qualification ?? "",
    specialty: doctor?.specialty && doctor.specialty !== "general" ? doctor.specialty : "",
    info: [doctor?.bmdc && `BMDC ${doctor.bmdc}`, chamber?.name, chamber?.hours].filter(Boolean).join("\n"),
  };
  // No doctor card saved yet: start from the doctor's profile (also what the TV shows until it is saved).
  const initial = loaded.config.doctor.name ? loaded : { ...loaded, config: { ...loaded.config, doctor: profile } };
  return <SetupForm key={chamberId} chamberId={chamberId} chamberName={chamberName} initial={initial} profile={profile} />;
}

function SetupForm({ chamberId, chamberName, initial, profile }: { chamberId: string; chamberName: string; initial: SetupResult; profile: ScreenDoctor }) {
  const { toast } = useToast();
  const [saved, setSaved] = useState(initial);
  const [c, setC] = useState<QueueSetup>(() => drafts.get(chamberId) ?? initial.config);
  const [saving, setSaving] = useState(false);
  const [bangla, setBangla] = useState<boolean | null>(null);
  const dirty = JSON.stringify(c) !== JSON.stringify(saved.config);

  useEffect(() => void hasBanglaVoice().then(setBangla), []);

  useEffect(() => {
    if (dirty) drafts.set(chamberId, c);
    else drafts.delete(chamberId);
  }, [dirty, c, chamberId]);

  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [dirty]);

  const put = (p: Partial<QueueSetup>) => setC((x) => ({ ...x, ...p }));
  const voice = (p: Partial<QueueSetup["voice"]>) => setC((x) => ({ ...x, voice: { ...x.voice, ...p } }));
  const doctor = (p: Partial<ScreenDoctor>) => setC((x) => ({ ...x, doctor: { ...x.doctor, ...p } }));
  const theme = (p: Partial<ScreenTheme>) => setC((x) => ({ ...x, theme: { ...x.theme, ...p } }));
  const sponsor = (p: Partial<QueueSetup["sponsor"]>) => setC((x) => ({ ...x, sponsor: { ...x.sponsor, ...p } }));

  const save = async () => {
    setSaving(true);
    try {
      const s = await saveSetup(chamberId, c);
      setSaved(s);
      setC(s.config);
      toast("Setup saved. Open screens update in a few seconds.", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save", "err");
    } finally {
      setSaving(false);
    }
  };

  const people = SAMPLE.map((p) => ({ serial: p.serial, name: publicName(p.name, c.names), nameBn: publicName(p.nameBn, c.names) }));
  const sample: ScreenData = { version: "", now: { ...people[0], call: "sample" }, next: people.slice(1), waiting: 6 };

  // A packaged desktop app runs from a file, which a TV cannot open.
  const shareable = window.location.protocol.startsWith("http");
  const link = screenUrl(saved.screenKey);

  const copy = async () => {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(link);
      else {
        // No clipboard API on a plain http network address: copy through a selected field.
        const field = document.createElement("textarea");
        field.value = link;
        document.body.append(field);
        field.select();
        const ok = document.execCommand("copy");
        field.remove();
        if (!ok) throw new Error();
      }
      toast("Screen link copied", "ok");
    } catch {
      toast("Could not copy the link. Select it in the box and copy.", "err");
    }
  };

  const renew = async () => {
    const ok = await getDialog().confirm("Screens that use the current link will stop showing the queue. Open the new link on them afterwards.", {
      title: "Make a new link?",
      confirmText: "Make new link",
    });
    if (!ok) return;
    try {
      const s = await newScreenLink(chamberId);
      setSaved((x) => ({ ...x, screenKey: s.screenKey }));
      toast("New screen link ready", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not make a new link", "err");
    }
  };

  return (
    <div className="q q-setup">
      <header className="q-head">
        <div>
          <Link to="/queue" className="q-back">
            ← Queue
          </Link>
          <h1>Screen and voice setup</h1>
          <p className="q-muted">{chamberName}</p>
        </div>
        <div className="q-tools">
          {dirty && <span className="q-muted">Not saved yet</span>}
          <button
            type="button"
            className="btn btn-secondary"
            title={dirty ? "Shows the saved setup. Save first to see your changes there." : "Opens the waiting-room screen in a new tab"}
            onClick={() => void openLiveScreen(chamberId, saved.screenKey)}
          >
            Live preview ↗
          </button>
          <button type="button" className="btn" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save setup"}
          </button>
        </div>
      </header>

      <div className="qs">
        <div className="qs-form">
          <section className="q-card qs-card">
            <h2>Layout and colours</h2>
            <div className="qs-layouts" role="radiogroup" aria-label="Layout">
              {LAYOUTS.map((l) => (
                <button key={l.id} type="button" role="radio" aria-checked={c.layout === l.id} className={`qs-layout${c.layout === l.id ? " is-on" : ""}`} onClick={() => put({ layout: l.id })}>
                  <LayoutSketch id={l.id} />
                  <strong>{l.name}</strong>
                  <small>{l.hint}</small>
                </button>
              ))}
            </div>
            <div className="qs-themes" role="radiogroup" aria-label="Colours">
              {THEMES.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={sameTheme(c.theme, t.theme)} className={`qs-theme${sameTheme(c.theme, t.theme) ? " is-on" : ""}`} onClick={() => put({ theme: t.theme })}>
                  <span className="qs-swatch" style={{ background: `linear-gradient(90deg, ${t.theme.bg} 0 34%, ${t.theme.panel} 34% 78%, ${t.theme.accent} 78%)` }} />
                  {t.name}
                </button>
              ))}
            </div>
            <div className="qs-colors">
              <ColorPick label="Queue panel" value={c.theme.panel} onChange={(panel) => theme({ panel })} />
              <ColorPick label="Highlight" value={c.theme.accent} onChange={(accent) => theme({ accent })} />
              <ColorPick label="Background" value={c.theme.bg} onChange={(bg) => theme({ bg })} />
              <ColorPick label="Text" value={c.theme.ink} onChange={(ink) => theme({ ink })} />
              {!sameTheme(c.theme, DEFAULT_THEME) && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => put({ theme: DEFAULT_THEME })}>
                  Reset to default
                </button>
              )}
            </div>
          </section>

          {(c.layout === "doctor-left" || c.layout === "doctor-right") && (
            <section className="q-card qs-card">
              <h2>Doctor details</h2>
              <div className="qs-doc">
                <ImagePick label="Photo" round value={c.doctor.photo} onChange={(photo) => doctor({ photo })} />
                <div className="qs-doc-fields">
                  <label className="qs-field">
                    Name
                    <input className="q-input" maxLength={80} value={c.doctor.name} onChange={(e) => doctor({ name: e.target.value })} />
                  </label>
                  <label className="qs-field">
                    Degrees
                    <input className="q-input" maxLength={160} value={c.doctor.degrees} placeholder="e.g. MBBS, FCPS (Medicine)" onChange={(e) => doctor({ degrees: e.target.value })} />
                  </label>
                  <label className="qs-field">
                    Specialty
                    <input className="q-input" maxLength={120} value={c.doctor.specialty} placeholder="e.g. Medicine specialist" onChange={(e) => doctor({ specialty: e.target.value })} />
                  </label>
                </div>
              </div>
              <label className="qs-field">
                More lines
                <textarea className="q-input" rows={3} maxLength={400} value={c.doctor.info} placeholder={"BMDC number, chamber, visiting hours"} onChange={(e) => doctor({ info: e.target.value })} />
              </label>
              <div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => put({ doctor: profile })}>
                  Fill from my profile
                </button>
              </div>
            </section>
          )}

          <section className="q-card qs-card">
            <h2>Top of the screen</h2>
            <label className="qs-field">
              Software name (top left)
              <input className="q-input" maxLength={40} value={c.brand} placeholder="Left empty, nothing is shown" onChange={(e) => put({ brand: e.target.value })} />
            </label>
            <label className="qs-field">
              Line under it
              <input className="q-input" maxLength={80} value={c.heading} placeholder={chamberName} onChange={(e) => put({ heading: e.target.value })} />
            </label>
            <div className="qs-doc">
              <ImagePick label="Sponsor logo" value={c.sponsor.logo} onChange={(logo) => sponsor({ logo })} />
              <label className="qs-field qs-doc-fields">
                Sponsor (top right)
                <input className="q-input" maxLength={80} value={c.sponsor.text} placeholder="e.g. Sponsored by ABC Pharma" onChange={(e) => sponsor({ text: e.target.value })} />
              </label>
            </div>
            <p className="q-muted">The clock sits in the middle, in large numbers.</p>
          </section>

          {c.layout === "slides" && <Slides slides={c.slides} onChange={(f) => setC((x) => ({ ...x, slides: f(x.slides) }))} />}

          <section className="q-card qs-card">
            <h2>Screen</h2>
            <Row label="Language" hint="For the screen and the voice">
              <Choice value={c.lang} onChange={(lang) => put({ lang })} options={[["bn", "বাংলা"], ["en", "English"], ["both", "Both"]]} />
            </Row>
            <Row label="Patient names" hint="For the screen and the voice">
              <Choice value={c.names} onChange={(names) => put({ names })} options={[["full", "Full name"], ["short", "Rahima B."], ["none", "Serial only"]]} />
            </Row>
            <Row label="Patients shown as next">
              <Choice value={String(c.nextCount)} onChange={(n) => put({ nextCount: Number(n) })} options={["2", "3", "4", "5", "6"].map((n) => [n, n])} />
            </Row>
            {c.layout === "slides" && (
              <Row label="Change slide every">
                <Choice value={String(c.slideSeconds)} onChange={(n) => put({ slideSeconds: Number(n) })} options={["5", "10", "20", "30"].map((n) => [n, `${n} s`])} />
              </Row>
            )}
            <label className="qs-field">
              Notice at the bottom
              <input className="q-input" maxLength={200} value={c.notice} placeholder="e.g. Please keep your phone silent" onChange={(e) => put({ notice: e.target.value })} />
            </label>
          </section>

          <section className="q-card qs-card">
            <h2>Voice</h2>
            <Switch label="Read calls aloud" on={c.voice.on} onChange={(on) => voice({ on })} />
            {c.voice.on && (
              <>
                <Row label="Play from">
                  <Choice value={c.voice.where} onChange={(where) => voice({ where })} options={[["doctor", "Doctor's computer"], ["screen", "Waiting-room screen"], ["both", "Both"]]} />
                </Row>
                <Switch label="Chime before the call" on={c.voice.chime} onChange={(chime) => voice({ chime })} />
                <Row label="Read each call">
                  <Choice value={String(c.voice.repeat)} onChange={(n) => voice({ repeat: Number(n) })} options={[["1", "Once"], ["2", "Twice"], ["3", "3 times"]]} />
                </Row>
                <Row label="Speed">
                  <Choice value={c.voice.rate < 0.85 ? "0.75" : c.voice.rate > 0.97 ? "1.05" : "0.9"} onChange={(n) => voice({ rate: Number(n) })} options={[["0.75", "Slow"], ["0.9", "Normal"], ["1.05", "Fast"]]} />
                </Row>
                <p className="q-muted">
                  In the texts, {"{serial}"} becomes the number and {"{name}"} the patient.
                </p>
                {c.lang !== "en" && <Words lang="bn" label="Call in Bangla" value={c.voice.textBn} onChange={(textBn) => voice({ textBn })} />}
                {c.lang !== "bn" && <Words lang="en" label="Call in English" value={c.voice.textEn} onChange={(textEn) => voice({ textEn })} />}
                <Switch label="Also tell the next patient to be ready" on={c.voice.next} onChange={(next) => voice({ next })} />
                {c.voice.next && c.lang !== "en" && <Words lang="bn" label="Next patient in Bangla" value={c.voice.nextBn} onChange={(nextBn) => voice({ nextBn })} />}
                {c.voice.next && c.lang !== "bn" && <Words lang="en" label="Next patient in English" value={c.voice.nextEn} onChange={(nextEn) => voice({ nextEn })} />}
                {c.lang !== "en" && bangla === false && (
                  <p className="qs-warn">
                    This computer has no Bangla voice, so calls here are read in English. Open the app or the screen in Microsoft Edge, or add a Bangla voice in the computer's language settings.
                  </p>
                )}
                <div>
                  <button type="button" className="btn btn-secondary" onClick={() => void announce(c.voice, c.lang, people[0], people[1])}>
                    Play a test call
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="q-card qs-card">
            <h2>Calling</h2>
            <Switch label="Call the next patient when a visit is done" hint="Right after you save a prescription or press Done. Off: you press Call next when you are ready." on={c.autoCall} onChange={(autoCall) => put({ autoCall })} />
          </section>
        </div>

        <aside className="qs-side">
          <div className="qs-preview" aria-label="Preview of the waiting-room screen">
            <ScreenView config={c} chamberName={chamberName} data={sample} />
          </div>
          <p className="q-muted">Live preview with sample patients. The screen has no buttons: calling and announcements are on the Queue page.</p>
          <section className="q-card qs-card">
            <h2>Waiting-room screen</h2>
            <p className="q-muted">
              {shareable
                ? "Open this link on the TV or a second monitor. It needs no login and shows only serials and the names you allow."
                : "Open the screen, then drag its window to the TV or second monitor. It shows only serials and the names you allow."}
            </p>
            {shareable && <input className="q-input" readOnly value={link} aria-label="Screen link" onFocus={(e) => e.target.select()} />}
            <div className="qs-btns">
              <button type="button" className="btn" onClick={() => window.open(link, "cos-waiting-room", "width=1280,height=720")}>
                Open screen
              </button>
              {shareable && (
                <button type="button" className="btn btn-secondary" onClick={() => void copy()}>
                  Copy link
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => void renew()}>
                Make a new link
              </button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Slides({ slides, onChange }: { slides: QueueSlide[]; onChange: (f: (s: QueueSlide[]) => QueueSlide[]) => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const add = () => onChange((s) => [...s, { id: crypto.randomUUID?.() ?? `s${Date.now()}`, image: "", title: "", text: "", fit: "cover", on: true }]);
  return (
    <section className="q-card qs-card">
      <h2>
        Slides <span className="q-muted">{slides.length ? `${slides.length} of ${MAX_SLIDES}` : ""}</span>
      </h2>
      {!slides.length && <p className="q-muted">Health tips, chamber hours or services, each with an image, a title and a description. Without slides the screen shows only the queue.</p>}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (!over || active.id === over.id) return;
          onChange((s) => arrayMove(s, s.findIndex((x) => x.id === active.id), s.findIndex((x) => x.id === over.id)));
        }}
      >
        <SortableContext items={slides.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ul className="qs-slides">
            {slides.map((s, i) => (
              <SlideCard
                key={s.id}
                slide={s}
                n={i + 1}
                onChange={(p) => onChange((all) => all.map((x) => (x.id === s.id ? { ...x, ...p } : x)))}
                onRemove={() => onChange((all) => all.filter((x) => x.id !== s.id))}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {slides.length < MAX_SLIDES && (
        <div>
          <button type="button" className="btn btn-secondary" onClick={add}>
            + Add slide
          </button>
        </div>
      )}
    </section>
  );
}

function SlideCard({ slide, n, onChange, onRemove }: { slide: QueueSlide; n: number; onChange: (p: Partial<QueueSlide>) => void; onRemove: () => void }) {
  const { toast } = useToast();
  const s = useSortable({ id: slide.id });
  const file = useRef<HTMLInputElement>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    try {
      onChange({ image: await slideImage(f) });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not use this image", "err");
    }
  };
  return (
    <li ref={s.setNodeRef} className={`qs-slide${slide.on ? "" : " is-off"}`} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition, zIndex: s.isDragging ? 2 : undefined }}>
      <button type="button" className="q-grip" ref={s.setActivatorNodeRef} {...s.attributes} {...s.listeners} aria-label={`Move slide ${n}`}>
        <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" fill="currentColor">
          {[3, 8, 13].flatMap((y) => [2.5, 7.5].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.3" />))}
        </svg>
      </button>
      <button
        type="button"
        className="qs-image"
        aria-label={slide.image ? `Change image of slide ${n}` : `Add image to slide ${n}`}
        onClick={() => file.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void pick(e.dataTransfer.files[0]);
        }}
      >
        {slide.image ? <img src={slide.image} alt="" style={{ objectFit: slide.fit }} /> : "+ Image"}
      </button>
      <input
        ref={file}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="qs-words">
        <input className="q-input" maxLength={120} value={slide.title} placeholder="Title" aria-label={`Title of slide ${n}`} onChange={(e) => onChange({ title: e.target.value })} />
        <textarea className="q-input" rows={2} maxLength={400} value={slide.text} placeholder="Description" aria-label={`Description of slide ${n}`} onChange={(e) => onChange({ text: e.target.value })} />
        <div className="qs-slide-foot">
          <label>
            <input type="checkbox" checked={slide.on} onChange={(e) => onChange({ on: e.target.checked })} /> Show
          </label>
          {slide.image && (
            <>
              <label>
                <input type="checkbox" checked={slide.fit === "contain"} onChange={(e) => onChange({ fit: e.target.checked ? "contain" : "cover" })} /> Show the whole image
              </label>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange({ image: "" })}>
                Remove image
              </button>
            </>
          )}
          <button type="button" className="btn btn-ghost btn-sm qs-del" onClick={onRemove}>
            Delete slide
          </button>
        </div>
      </div>
    </li>
  );
}

const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="qs-row">
    <span>
      {label}
      {hint && <small>{hint}</small>}
    </span>
    {children}
  </div>
);

function Choice<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <span className="hdr-seg" role="group">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} className={v === value ? "is-on" : ""} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </span>
  );
}

const Switch = ({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) => (
  <label className="qs-row">
    <span>
      {label}
      {hint && <small>{hint}</small>}
    </span>
    <input type="checkbox" role="switch" className="hdr-switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
  </label>
);

const Words = ({ lang, label, value, onChange }: { lang: "en" | "bn"; label: string; value: string; onChange: (v: string) => void }) => (
  <label className="qs-field">
    {label}
    <textarea className="q-input" rows={2} lang={lang} maxLength={200} value={value} onChange={(e) => onChange(e.target.value)} />
  </label>
);

/** A tiny drawing of a layout, for its picker. */
function LayoutSketch({ id }: { id: QueueSetup["layout"] }) {
  const parts = id === "doctor-left" ? ["doc", "queue"] : id === "doctor-right" ? ["queue", "doc"] : id === "slides" ? ["queue", "slide"] : ["queue"];
  return (
    <span className="qs-sketch" aria-hidden="true">
      <i className="qs-sketch-top" />
      <span>
        {parts.map((p, i) => (
          <i key={i} className={`qs-sketch-${p}`} />
        ))}
      </span>
    </span>
  );
}

function ColorPick({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="qs-color">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      {label}
    </label>
  );
}

/** A picture kept in the setup: the doctor's photo or a sponsor's logo. */
function ImagePick({ label, value, round, onChange }: { label: string; value: string; round?: boolean; onChange: (v: string) => void }) {
  const { toast } = useToast();
  const file = useRef<HTMLInputElement>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    try {
      onChange(await slideImage(f));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not use this image", "err");
    }
  };
  return (
    <div className="qs-pic">
      <button
        type="button"
        className={`qs-image${round ? " is-round" : ""}`}
        aria-label={value ? `Change ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
        onClick={() => file.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void pick(e.dataTransfer.files[0]);
        }}
      >
        {value ? <img src={value} alt="" style={{ objectFit: round ? "cover" : "contain" }} /> : `+ ${label}`}
      </button>
      <input
        ref={file}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {value && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange("")}>
          Remove
        </button>
      )}
    </div>
  );
}
