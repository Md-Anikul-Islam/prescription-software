import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../../lib/auth";
import { clearDoctorSignature, fileToSignatureDataUrl, loadDoctorSignature, saveDoctorSignature } from "../../lib/doctorSignature";
import { useToast } from "../../lib/toast";
import { adminHost } from "../host";
import { defaultSectionStyle, MARKERS, pageSizeMm, sectionParts, SIG_LABELS } from "../defaults";
import { columnWidthMm, sectionKindLabel } from "../layout";
import { hasTitleRule, partFamily, resolveParts, TITLE_RULE } from "../style";
import type { BodySection, ElementStyle, Len, PartStyle, SectionStyle, SigPart } from "../types";
import { LenInput, NumberInput, Segmented, Toggle } from "./fields";
import { RichTextEditor } from "./RichTextEditor";
import { StyleEditor, type StyleTarget } from "./StyleEditor";
import type { TabProps } from "./tabs";

const SIG_PARTS: SigPart[] = ["dose", "duration", "remarks"];

/**
 * One body section, as a row of tabs: Section, Title, List, Item, Note (℞: Medicine
 * name, Generic name, Instructions). Each tab holds that part's own settings and,
 * under them, its style. Parts follow "Style for all sections" until changed here.
 * Changes show in the live preview as you make them.
 */
export function SectionDrawer({
  cfg,
  update,
  section: s,
  onClose,
  onPart,
}: TabProps & { section: BodySection; onClose: () => void; onPart: (key: string | null) => void }) {
  const head = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<string>("section");
  const [hover, setHover] = useState<string | null>(null);
  const st = s.style;
  const builtin = s.kind === "builtin" ? s.builtin : undefined;
  const isRx = builtin === "rx";
  const isSignature = builtin === "signature";
  const isOwnList = s.kind === "list";
  const isList = isOwnList || (!!builtin && !isRx && !isSignature && builtin !== "followUp");
  const [, pageH] = pageSizeMm(cfg.page);
  const colMm = columnWidthMm(cfg, cfg.body.columns === 1 ? 0 : s.column);
  const kind = builtin ? { kind: s.kind, builtin } : { kind: s.kind };
  const resolved = resolveParts(cfg, s);

  // The part being styled is marked in the preview.
  const marked = hover ?? selected;
  useEffect(() => {
    onPart(marked);
    return () => onPart(null);
  }, [marked, onPart]);

  // The parent passes a new onClose on every render; read it through a ref so the
  // effects below run only when another section opens. Otherwise every keystroke
  // re-ran the focus effect and pulled focus off the input being typed in.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Focus the heading once, when a section opens.
  useEffect(() => {
    head.current?.focus();
  }, [s.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target as HTMLElement)?.closest?.(".ProseMirror")) closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Edits this section in the config. */
  const edit = (fn: (x: BodySection) => void) =>
    update((c) => {
      const x = c.body.sections.find((y) => y.id === s.id);
      if (x) fn(x);
    });
  const setStyle = (patch: Partial<SectionStyle>) => edit((x) => void Object.assign(x.style, patch));
  /** The Instructions tab styles schedule, duration and remarks together. */
  const keysOf = (key: string) => (key === "instructions" ? SIG_PARTS : [key]);
  const setPartStyle = (key: string, patch: Partial<ElementStyle>) =>
    edit((x) => {
      for (const k of keysOf(key)) {
        const p = x.style.parts[k];
        if (p) p.style = { ...p.style, ...patch };
      }
    });
  const setPart = (key: string, patch: { show?: boolean; width?: Len | null }) => edit((x) => void Object.assign(x.style.parts[key] ?? {}, patch));
  const titleRule = !!resolved.title && hasTitleRule(resolved.title);

  const moveSig = (i: number, dir: -1 | 1) => {
    const order = [...st.sigOrder];
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    setStyle({ sigOrder: order });
  };

  // --- Each tab's own settings --------------------------------------------------

  const sectionTab = (
    <>
      <div className="pp-row">
        <Toggle label="Include in this profile" checked={s.show} onChange={(v) => edit((x) => void (x.show = v))} />
        {cfg.body.columns === 2 && (
          <Segmented
            legend="Column"
            value={s.column}
            options={[
              { value: 0, label: "Left" },
              { value: 1, label: "Right" },
            ]}
            onChange={(v) => edit((x) => void (x.column = v))}
            compact
          />
        )}
        {isSignature && (
          <label className="pp-field">
            <span>Space before</span>
            <LenInput value={st.spaceBefore} refMm={pageH} maxMm={50} label="Space before the signature" onChange={(l) => setStyle({ spaceBefore: l ?? { v: 0, u: "mm" } })} />
          </label>
        )}
        <label className="pp-field">
          <span>Space after</span>
          <LenInput value={st.spaceAfter} refMm={pageH} maxMm={40} label="Space after the section" onChange={(l) => setStyle({ spaceAfter: l ?? { v: 0, u: "mm" } })} />
        </label>
      </div>
      {(builtin || isOwnList) && !isSignature && (
        <div className="pp-row">
          <Segmented
            legend="When the prescription has nothing here"
            value={st.emptyLines > 0 ? "lines" : "skip"}
            options={[
              { value: "skip", label: "Leave it out" },
              { value: "lines", label: "Print lines to write on" },
            ]}
            onChange={(v) => setStyle({ emptyLines: v === "lines" ? Math.max(3, st.emptyLines) : 0 })}
            compact
          />
          {st.emptyLines > 0 && (
            <label className="pp-field">
              <span>Lines</span>
              <NumberInput value={st.emptyLines} min={1} max={20} label="Number of writing lines" onChange={(n) => setStyle({ emptyLines: n })} />
            </label>
          )}
        </div>
      )}
    </>
  );

  const titleTab = (
    <div className="pp-row">
      <label className="pp-field pp-grow">
        <span>{isSignature ? "Label under the signature" : "Title"}</span>
        <input className="pp-input" value={s.title} maxLength={60} onChange={(e) => edit((x) => void (x.title = e.target.value))} />
      </label>
      {!isSignature && (
        <Toggle label="Line under the title" checked={titleRule} onChange={(v) => setPartStyle("title", v ? TITLE_RULE : { border: null, padding: null })} />
      )}
    </div>
  );

  const listTab = (
    <div className="pp-row">
      <Segmented legend={isRx ? "Numbering" : "Marker"} value={st.marker} options={MARKERS} onChange={(v) => setStyle({ marker: v })} compact />
      {isList && (
        <Segmented
          legend="Items"
          value={st.itemLayout}
          options={[
            { value: "stacked", label: "One per line" },
            { value: "inline", label: "Run on" },
          ]}
          onChange={(v) => setStyle({ itemLayout: v })}
          compact
        />
      )}
      {st.itemLayout === "inline" && isList ? (
        <label className="pp-field">
          <span>Between items</span>
          <input className="pp-input pp-sep-input" value={st.itemSeparator} maxLength={12} onChange={(e) => setStyle({ itemSeparator: e.target.value })} />
        </label>
      ) : (
        <label className="pp-field">
          <span>Gap between {isRx ? "medicines" : "items"}</span>
          <LenInput value={st.itemGap} refMm={pageH} maxMm={20} label="Gap between items" onChange={(l) => setStyle({ itemGap: l ?? { v: 0, u: "mm" } })} />
        </label>
      )}
    </div>
  );

  const noteTab = (
    <div className="pp-row">
      <Segmented
        legend="Place"
        value={st.notePlacement}
        options={[
          { value: "same", label: "Same line" },
          { value: "below", label: "Below" },
        ]}
        onChange={(v) => setStyle({ notePlacement: v })}
        compact
      />
      {st.notePlacement === "same" && (
        <label className="pp-field">
          <span>Between item and note</span>
          <input className="pp-input pp-sep-input" value={st.noteSeparator} maxLength={12} onChange={(e) => setStyle({ noteSeparator: e.target.value })} />
        </label>
      )}
      <p className="pp-hint pp-grow">“Chest pain, 2 days” prints as item “Chest pain” and note “2 days”.</p>
    </div>
  );

  const genericTab = (
    <Segmented
      legend="Place"
      value={st.genericPlacement}
      options={[
        { value: "same", label: "After the brand" },
        { value: "below", label: "On its own line" },
      ]}
      onChange={(v) => setStyle({ genericPlacement: v })}
      compact
    />
  );

  const sigTotal = st.sigOrder.reduce((a, k) => a + (st.parts[k]?.show && st.parts[k]?.width?.u === "pct" ? st.parts[k].width!.v : 0), 0);
  const instructionsTab = isRx && (
    <div className="pp-field">
      <span>One row under each medicine: order, print and width</span>
      <ol className="pp-sig-rows">
        {st.sigOrder.map((k, i) => {
          const p = st.parts[k];
          return (
            <li key={k} className={p.show ? "" : "is-off"}>
              <input type="checkbox" checked={p.show} aria-label={`Print ${SIG_LABELS[k]}`} onChange={(e) => setPart(k, { show: e.target.checked })} />
              <strong>{SIG_LABELS[k]}</strong>
              <LenInput value={p.width} refMm={colMm} maxMm={colMm} label={`${SIG_LABELS[k]} width`} onChange={(l) => setPart(k, { width: l })} />
              <span className="pp-sig-move">
                <button type="button" className="pp-icon-btn" aria-label={`Move ${SIG_LABELS[k]} earlier`} disabled={i === 0} onClick={() => moveSig(i, -1)}>
                  ←
                </button>
                <button type="button" className="pp-icon-btn" aria-label={`Move ${SIG_LABELS[k]} later`} disabled={i === st.sigOrder.length - 1} onClick={() => moveSig(i, 1)}>
                  →
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="pp-hint">
        % widths are shares of the row{sigTotal && Math.round(sigTotal) !== 100 ? ` (now ${Math.round(sigTotal)}%, scaled to fit)` : ""}; mm, px and in are fixed.
      </p>
    </div>
  );

  // --- Tabs for this kind of section ---------------------------------------------

  const defs = sectionParts(kind);
  const tab = (key: string, extra?: ReactNode, more: Partial<StyleTarget> = {}): StyleTarget => {
    const d = defs.find((x) => x.key === key);
    return { key, label: d?.label ?? key, hint: d?.hint, kind: d?.kind, canHide: !!d && d.kind !== "box", extra, ...more };
  };

  let targets: StyleTarget[];
  if (isRx) {
    targets = [
      tab("section", sectionTab),
      tab("title", titleTab, { align: true }),
      tab("list", listTab),
      tab("entity", undefined, { width: true }),
      tab("generic", genericTab),
      { key: "instructions", label: "Instructions", extra: instructionsTab },
    ];
  } else if (isSignature) {
    targets = [
      tab("section", sectionTab),
      {
        key: "image",
        label: "Signature",
        styled: false,
        extra: (
          <SignatureGroup
            image={resolved.image}
            onImage={(p) => {
              const { align, ...rest } = p;
              if (align) setPartStyle("image", { align });
              if (Object.keys(rest).length) setPart("image", rest);
            }}
            colMm={colMm}
            stored={cfg.signature ?? ""}
            onStored={(url) =>
              update((c) => {
                if (url) c.signature = url;
                else delete c.signature;
              })
            }
          />
        ),
      },
      tab("title", titleTab),
    ];
  } else if (s.kind === "text") {
    targets = [
      tab("section", sectionTab),
      tab("title", titleTab, { align: true }),
      {
        key: "text",
        label: "Text",
        styled: false,
        extra: (
          <RichTextEditor
            label={`${s.title} text`}
            value={s.html}
            minHeight={90}
            placeholder="Printed on every prescription, e.g. Bring your old reports"
            onChange={(html) => edit((x) => void (x.kind === "text" && (x.html = html)))}
          />
        ),
      },
    ];
  } else if (s.kind === "space") {
    targets = [
      tab("section", sectionTab),
      tab("title", titleTab, { align: true }),
      {
        key: "space",
        label: "Space",
        styled: false,
        extra: (
          <div className="pp-row">
            <label className="pp-field">
              <span>Height</span>
              <LenInput
                value={s.height}
                refMm={pageH}
                maxMm={300}
                label="Space height"
                onChange={(l) => edit((x) => void (x.kind === "space" && (x.height = l ?? { v: 0, u: "mm" })))}
              />
            </label>
            <Toggle label="Ruled lines" checked={s.ruled} onChange={(v) => edit((x) => void (x.kind === "space" && (x.ruled = v)))} />
          </div>
        ),
      },
    ];
  } else if (builtin === "followUp") {
    targets = [tab("section", sectionTab), tab("title", titleTab, { align: true }), tab("entity", undefined, { align: true })];
  } else {
    targets = [
      tab("section", sectionTab),
      tab("title", titleTab, { align: true }),
      tab("list", listTab),
      tab("entity", undefined, { width: true }),
      tab("note", noteTab, { width: true }),
    ];
  }

  const value = (key: string): PartStyle | undefined => (key === "instructions" ? resolved.dose : resolved[key]);
  const changed = (key: string) => keysOf(key).some((k) => Object.keys(st.parts[k]?.style ?? {}).length > 0);

  return (
    <div className="pp-drawer" role="region" aria-labelledby="pp-drawer-title">
      <div className="pp-drawer-head">
        <button type="button" className="pp-link-btn" onClick={onClose}>
          ← All sections
        </button>
        <h2 id="pp-drawer-title" ref={head} tabIndex={-1}>
          {s.title || "(no title)"} <span className="pp-muted">· {sectionKindLabel(s)}</span>
        </h2>
        <button type="button" className="pp-btn is-primary is-small" onClick={onClose}>
          Done
        </button>
      </div>

      <StyleEditor
        targets={targets}
        selected={targets.some((t) => t.key === selected) ? selected : targets[0].key}
        onSelect={setSelected}
        value={value}
        changed={changed}
        onChange={setPartStyle}
        onShow={(k, show) => setPart(k, { show })}
        onWidth={(k, width) => setPart(k, { width })}
        onReset={(k) =>
          edit((x) => {
            for (const key of keysOf(k)) if (x.style.parts[key]) x.style.parts[key].style = {};
          })
        }
        resetLabel={partFamily(kind, selected) ? "Use the style for all sections" : "Reset style"}
        onHover={setHover}
        refMm={colMm}
        inheritFont={selected === "section" ? "Same as page" : "Same as section"}
      />
      <p className="pp-hint">
        Parts follow <strong>Style for all sections</strong> (Body tab) until you change them here; a dot marks a tab this section changes.
      </p>

      <div className="pp-drawer-foot">
        <button
          type="button"
          className="pp-btn"
          onClick={() => setStyle(structuredClone(defaultSectionStyle(s.kind, builtin)))}
        >
          Reset this section’s style
        </button>
        {s.kind !== "builtin" && (
          <button
            type="button"
            className="pp-btn is-danger"
            onClick={() => {
              if (!window.confirm(`Delete the section "${s.title}"?`)) return;
              update((c) => void (c.body.sections = c.body.sections.filter((x) => x.id !== s.id)));
              onClose();
            }}
          >
            Delete section
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Signature image: upload, where it sits and how wide it prints. Saved on this
 * computer; one uploaded by an admin is kept in the profile so it reaches the doctor.
 */
function SignatureGroup({
  image,
  onImage,
  colMm,
  stored,
  onStored,
}: {
  image: PartStyle;
  onImage: (p: { show?: boolean; width?: Len | null; align?: PartStyle["align"] }) => void;
  colMm: number;
  stored: string;
  onStored: (url: string) => void;
}) {
  const { session } = useAuth();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [local, setSrc] = useState(() => loadDoctorSignature()?.dataUrl ?? "");
  const inProfile = !!adminHost() || !!stored;
  const src = inProfile ? stored : local;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (inProfile) {
        onStored(await fileToSignatureDataUrl(file));
        toast("Signature added. Save the profile to keep it.", "ok");
        return;
      }
      setSrc(saveDoctorSignature(await fileToSignatureDataUrl(file), session?.doctor?.name).dataUrl);
      toast("Signature saved", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Signature upload failed", "err");
    }
  };

  return (
    <div className="pp-se-extra">
      <div className="pp-row">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            void upload(f);
          }}
        />
        {src && <img className="pp-sign-thumb" src={src} alt="Your signature" />}
        <button type="button" className="pp-btn is-small" onClick={() => input.current?.click()}>
          {src ? "Change signature" : "Upload signature"}
        </button>
        {src && (
          <button
            type="button"
            className="pp-link-btn"
            onClick={() => {
              if (inProfile) {
                onStored("");
                return;
              }
              clearDoctorSignature();
              setSrc("");
            }}
          >
            Remove
          </button>
        )}
        <Toggle label="Print the image" checked={image.show} onChange={(v) => onImage({ show: v })} />
      </div>
      <div className="pp-row">
        <Segmented
          legend="Position"
          value={image.align}
          options={[
            { value: "left", label: "Left" },
            { value: "center", label: "Centre" },
            { value: "right", label: "Right" },
          ]}
          onChange={(v) => onImage({ align: v })}
          compact
        />
        <label className="pp-field">
          <span>Image width</span>
          <LenInput value={image.width} refMm={colMm} maxMm={colMm} label="Signature width" nullable onChange={(l) => onImage({ width: l })} />
        </label>
      </div>
      <p className="pp-hint">
        {adminHost()
          ? "This image is saved with this profile and prints on every computer the doctor uses. Without one, the signature saved on the doctor's own computer is used, or a line to sign on."
          : stored
            ? "This image is saved with this profile. Remove it to use the signature on this computer."
            : "Without an image, a line to sign on is printed. The image is shared by all your profiles on this computer."}
      </p>
    </div>
  );
}
