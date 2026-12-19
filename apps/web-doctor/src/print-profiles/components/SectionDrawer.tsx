import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useAuth } from "../../lib/auth";
import { clearDoctorSignature, fileToSignatureDataUrl, loadDoctorSignature, saveDoctorSignature } from "../../lib/doctorSignature";
import { useToast } from "../../lib/toast";
import { defaultSectionStyle, MARKERS, pageSizeMm, sectionParts, SIG_LABELS } from "../defaults";
import { columnWidthMm, sectionKindLabel } from "../layout";
import type { BodySection, PartStyle, SectionStyle, SigPart } from "../types";
import { LenInput, NumberInput, Segmented, TextStyleControls, Toggle } from "./fields";
import { RichTextEditor } from "./RichTextEditor";
import type { TabProps } from "./tabs";

/** Parts whose width can be fixed (so they line up). */
const WIDTH_PARTS = new Set(["entity", "note", "generic", "dose", "duration", "remarks"]);

/**
 * Everything about one body section: title, include, column, what happens when
 * it's empty, list style, ℞ instruction layout, and a font/size/style/width
 * for each part (title, entity, note… or medicine name, schedule, duration,
 * remarks). Changes show in the live preview as you make them.
 */
export function SectionDrawer({ cfg, update, section: s, onClose }: TabProps & { section: BodySection; onClose: () => void }) {
  const head = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState<string>("title");
  const st = s.style;
  const isRx = s.kind === "builtin" && s.builtin === "rx";
  const isSignature = s.kind === "builtin" && s.builtin === "signature";
  const isList = s.kind === "builtin" && !isRx && !isSignature && s.builtin !== "followUp";
  const [, pageH] = pageSizeMm(cfg.page);
  const colMm = columnWidthMm(cfg, cfg.body.columns === 1 ? 0 : s.column);
  const parts = sectionParts(s.kind === "builtin" ? { kind: s.kind, builtin: s.builtin } : { kind: s.kind });

  useEffect(() => {
    head.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target as HTMLElement)?.closest?.(".ProseMirror")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, s.id]);

  /** Edits this section in the config. */
  const edit = (fn: (x: BodySection) => void) =>
    update((c) => {
      const x = c.body.sections.find((y) => y.id === s.id);
      if (x) fn(x);
    });
  const setStyle = (patch: Partial<SectionStyle>) => edit((x) => void Object.assign(x.style, patch));
  const setPart = (key: string, p: PartStyle) => edit((x) => void (x.style.parts[key] = p));

  const moveSig = (i: number, dir: -1 | 1) => {
    const order = [...st.sigOrder];
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    setStyle({ sigOrder: order });
  };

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

      <section className="pp-group">
        <h3 className="pp-subhead">Section</h3>
        <div className="pp-row">
          <label className="pp-field pp-grow">
            <span>{isSignature ? "Label under the signature" : "Title"}</span>
            <input className="pp-input" value={s.title} maxLength={60} onChange={(e) => edit((x) => void (x.title = e.target.value))} />
          </label>
          <Toggle label="Include in this profile" checked={s.show} onChange={(v) => edit((x) => void (x.show = v))} />
        </div>
        <div className="pp-row">
          {cfg.body.columns === 2 && (
            <Segmented
              legend="Column"
              value={s.column}
              options={[
                { value: 0, label: "Left" },
                { value: 1, label: "Right" },
              ]}
              onChange={(v) => edit((x) => void (x.column = v))}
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
          {!isSignature && <Toggle label="Line under the title" checked={st.titleRule} onChange={(v) => setStyle({ titleRule: v })} />}
        </div>
        {s.kind === "builtin" && !isSignature && (
          <div className="pp-row">
            <Segmented
              legend="When the prescription has nothing here"
              value={st.emptyLines > 0 ? "lines" : "skip"}
              options={[
                { value: "skip", label: "Leave it out" },
                { value: "lines", label: "Print lines to write on" },
              ]}
              onChange={(v) => setStyle({ emptyLines: v === "lines" ? Math.max(3, st.emptyLines) : 0 })}
            />
            {st.emptyLines > 0 && (
              <label className="pp-field">
                <span>Lines</span>
                <NumberInput value={st.emptyLines} min={1} max={20} label="Number of writing lines" onChange={(n) => setStyle({ emptyLines: n })} />
              </label>
            )}
          </div>
        )}
      </section>

      {isSignature && <SignatureGroup image={st.parts.image} onImage={(p) => setPart("image", p)} colMm={colMm} />}

      {s.kind === "text" && (
        <section className="pp-group">
          <h3 className="pp-subhead">Text</h3>
          <RichTextEditor
            label={`${s.title} text`}
            value={s.html}
            minHeight={90}
            placeholder="Printed on every prescription, e.g. Bring your old reports"
            onChange={(html) => edit((x) => void (x.kind === "text" && (x.html = html)))}
          />
        </section>
      )}

      {s.kind === "space" && (
        <section className="pp-group">
          <h3 className="pp-subhead">Space</h3>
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
        </section>
      )}

      {(isList || isRx) && (
        <section className="pp-group">
          <h3 className="pp-subhead">{isRx ? "Medicine list" : "List"}</h3>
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
          {isList && (
            <div className="pp-row">
              <Segmented
                legend="Note"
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
              <p className="pp-hint pp-grow">
                A line like “Chest pain, 2 days” prints as item “Chest pain” and note “2 days”. Give the item a width below to line notes up.
              </p>
            </div>
          )}
          {isRx && (
            <>
              <div className="pp-row">
                <Segmented
                  legend="Generic name"
                  value={st.genericPlacement}
                  options={[
                    { value: "same", label: "After the brand" },
                    { value: "below", label: "On its own line" },
                  ]}
                  onChange={(v) => setStyle({ genericPlacement: v })}
                  compact
                />
                <Segmented
                  legend="Instructions"
                  value={st.sigLayout}
                  options={[
                    { value: "flow", label: "One line" },
                    { value: "columns", label: "Aligned columns" },
                  ]}
                  onChange={(v) => setStyle({ sigLayout: v })}
                  compact
                />
              </div>
              <div className="pp-row pp-align-start">
                <div className="pp-field">
                  <span>Instruction order</span>
                  <ol className="pp-sig-order">
                    {st.sigOrder.map((k: SigPart, i) => (
                      <li key={k}>
                        {SIG_LABELS[k]}
                        <span>
                          <button type="button" className="pp-icon-btn" aria-label={`Move ${SIG_LABELS[k]} earlier`} disabled={i === 0} onClick={() => moveSig(i, -1)}>
                            ↑
                          </button>
                          <button type="button" className="pp-icon-btn" aria-label={`Move ${SIG_LABELS[k]} later`} disabled={i === st.sigOrder.length - 1} onClick={() => moveSig(i, 1)}>
                            ↓
                          </button>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
                {st.sigLayout === "flow" && (
                  <div className="pp-field">
                    <label>
                      <span>Between parts</span>
                      <input className="pp-input pp-sep-input" value={st.sigSeparator} maxLength={12} onChange={(e) => setStyle({ sigSeparator: e.target.value })} />
                    </label>
                    <Toggle label="Remarks on the same line" checked={st.remarksSameLine} onChange={(v) => setStyle({ remarksSameLine: v })} />
                  </div>
                )}
                {st.sigLayout === "columns" && (
                  <p className="pp-hint pp-grow">Set a width on Schedule, Duration and Remarks below; a part without a width takes the space left.</p>
                )}
              </div>
            </>
          )}
        </section>
      )}

      <section className="pp-group">
        <h3 className="pp-subhead">Fonts, sizes and widths</h3>
        <p className="pp-hint">Empty size or font follows the page. Width is in the column’s mm, px or %.</p>
        <div className="pp-parts">
          {parts.map((pd) => {
            const p = st.parts[pd.key];
            if (!p) return null;
            const isOpen = open === pd.key;
            return (
              <div key={pd.key} className={`pp-part${isOpen ? " is-open" : ""}${p.show ? "" : " is-off"}`}>
                <div className="pp-part-head">
                  <input
                    type="checkbox"
                    checked={p.show}
                    aria-label={`Print ${pd.label}`}
                    onChange={(e) => setPart(pd.key, { ...p, show: e.target.checked })}
                  />
                  <button type="button" className="pp-part-toggle" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : pd.key)}>
                    <strong>{pd.label}</strong>
                    <span className="pp-part-sample" style={sampleStyle(p)}>
                      {pd.key === "title" ? s.title || "Title" : pd.example || pd.label}
                    </span>
                    <span aria-hidden="true">{isOpen ? "▴" : "▾"}</span>
                  </button>
                </div>
                {isOpen && (
                  <div className="pp-part-body">
                    {pd.hint && <p className="pp-hint">{pd.hint}</p>}
                    <TextStyleControls
                      name={pd.label}
                      value={p}
                      onChange={(np) => setPart(pd.key, np)}
                      align={(pd.key === "title" && !isSignature) || (s.kind === "builtin" && s.builtin === "followUp")}
                      width={WIDTH_PARTS.has(pd.key)}
                      refMm={colMm}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="pp-drawer-foot">
        <button
          type="button"
          className="pp-btn"
          onClick={() => setStyle(structuredClone(defaultSectionStyle(s.kind, s.kind === "builtin" ? s.builtin : undefined)))}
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

/** Signature image: upload, where it sits and how wide it prints. Saved on this computer, not in the profile. */
function SignatureGroup({ image, onImage, colMm }: { image: PartStyle; onImage: (p: PartStyle) => void; colMm: number }) {
  const { session } = useAuth();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState(() => loadDoctorSignature()?.dataUrl ?? "");

  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      setSrc(saveDoctorSignature(await fileToSignatureDataUrl(file), session?.doctor?.name).dataUrl);
      toast("Signature saved", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Signature upload failed", "err");
    }
  };

  return (
    <section className="pp-group">
      <h3 className="pp-subhead">Signature</h3>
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
              clearDoctorSignature();
              setSrc("");
            }}
          >
            Remove
          </button>
        )}
        <Toggle label="Print the image" checked={image.show} onChange={(v) => onImage({ ...image, show: v })} />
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
          onChange={(v) => onImage({ ...image, align: v })}
          compact
        />
        <label className="pp-field">
          <span>Image width</span>
          <LenInput value={image.width} refMm={colMm} maxMm={colMm} label="Signature width" nullable onChange={(l) => onImage({ ...image, width: l })} />
        </label>
      </div>
      <p className="pp-hint">Without an image, a line to sign on is printed. The image is shared by all your profiles on this computer.</p>
    </section>
  );
}

/** A small sample of how the part looks, in the part's own style. */
function sampleStyle(p: PartStyle): CSSProperties {
  return {
    fontFamily: p.font || undefined,
    fontWeight: p.bold ? 700 : 400,
    fontStyle: p.italic ? "italic" : "normal",
    textDecoration: p.underline ? "underline" : undefined,
    textTransform: p.uppercase ? "uppercase" : undefined,
    color: p.color || undefined,
  };
}
