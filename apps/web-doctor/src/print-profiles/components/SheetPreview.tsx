import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { fitPictures } from "../fit";
import { renderSheet, type CertificateBody, type SheetData } from "../render";
import type { PrintProfileConfig } from "../types";
import "../print-profiles.css";

const PX_PER_MM = 96 / 25.4;

/**
 * Live preview: the same HTML the printer gets, scaled to fit the panel.
 * With `onSectionClick`, clicking a body section opens it for editing.
 */
export function SheetPreview({
  cfg,
  data,
  highlightId,
  highlightPart,
  onSectionClick,
  maxScale = 1,
  asPrinted = false,
  certificate,
}: {
  cfg: PrintProfileConfig;
  data: SheetData;
  highlightId?: string | null;
  /** A part (title, note…) to mark: in the highlighted section, or in every section. */
  highlightPart?: string | null;
  onSectionClick?: (id: string) => void;
  maxScale?: number;
  /** Leave empty sections out instead of showing placeholders. */
  asPrinted?: boolean;
  /** A certificate on this letterhead, in place of the prescription. */
  certificate?: CertificateBody;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const sheet = useMemo(
    () => renderSheet(cfg, data, { preview: true, highlightId: highlightId ?? undefined, noPlaceholders: asPrinted, certificate }),
    [cfg, data, highlightId, asPrinted, certificate],
  );

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // The same fitting as print, again once the fonts are in. A certificate may take more pages.
  const [tooLong, setTooLong] = useState(false);
  useLayoutEffect(() => {
    let live = true;
    const fit = () => {
      if (live && wrap.current) setTooLong(!certificate && !fitPictures(wrap.current, sheet.heightMm));
    };
    fit();
    void document.fonts?.ready.then(fit);
    return () => {
      live = false;
    };
  }, [sheet, certificate]);

  const sheetPx = sheet.widthMm * PX_PER_MM;
  const pad = maxScale < 1 ? 0 : 24;
  const scale = width ? Math.min(maxScale, (width - pad) / sheetPx) : maxScale;

  const onClick = (e: MouseEvent) => {
    const el = (e.target as HTMLElement).closest?.("[data-section]");
    const id = el?.getAttribute("data-section");
    if (id && onSectionClick) onSectionClick(id);
  };

  return (
    <div className={`pp-preview${onSectionClick ? " is-clickable" : ""}`} ref={wrap}>
      <style>{sheet.css}</style>
      {highlightPart && <style>{partHighlightCss(highlightPart, highlightId)}</style>}
      {asPrinted && tooLong && (
        <p className="pp-too-long" role="alert">
          This is longer than one page. What is past the end will not print: shorten it, or use a larger paper.
        </p>
      )}
      <div className="pp-preview-stage" style={{ height: sheet.heightMm * PX_PER_MM * scale + pad, marginLeft: Math.max(0, (width - pad - sheetPx * scale) / 2) }}>
        <div
          className="pp-preview-paper"
          style={{ transform: `scale(${scale})`, width: sheetPx, minHeight: sheet.heightMm * PX_PER_MM }}
          onClick={onSectionClick ? onClick : undefined}
          // Rich text is sanitised in renderSheet (DOMPurify) and values are escaped.
          dangerouslySetInnerHTML={{ __html: sheet.html }}
        />
      </div>
    </div>
  );
}

/** Marks one part in the preview while it is being styled. */
function partHighlightCss(part: string, sectionId?: string | null): string {
  const p = CSS.escape(part);
  const sec = sectionId ? `.pp-section[data-section="${CSS.escape(sectionId)}"]` : ".pp-section";
  const sel = part === "section" ? `${sec}[data-part="section"]` : `${sec} [data-part="${p}"]`;
  return `.pp-preview ${sel} { outline: 1.5px solid #f2994a !important; outline-offset: 0.3mm; background-color: rgba(242, 153, 74, 0.14) !important; }`;
}
