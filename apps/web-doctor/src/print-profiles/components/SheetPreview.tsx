import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { layoutPages } from "../pages";
import { renderSheet, type CertificateBody, type SheetData } from "../render";
import type { PrintProfileConfig } from "../types";
import "../print-profiles.css";

const PX_PER_MM = 96 / 25.4;
/** Between two pages, before scaling. */
const PAGE_GAP = 16;

/**
 * Live preview: the same HTML and pages the printer gets, scaled to fit the panel.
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

  // The same pages as print, again once the fonts and images are in.
  const paper = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState(1);
  const [tooLong, setTooLong] = useState(false);
  useLayoutEffect(() => {
    let live = true;
    const layout = () => {
      const el = paper.current;
      if (!live || !el) return;
      // Rich text is sanitised in renderSheet (DOMPurify) and values are escaped.
      el.innerHTML = sheet.html;
      setTooLong(!certificate && !layoutPages(el, sheet.heightMm));
      setPages(el.childElementCount);
    };
    layout();
    const images = [...(paper.current?.querySelectorAll("img") ?? [])].map((i) => i.decode().catch(() => undefined));
    void Promise.all([document.fonts?.ready, ...images]).then(layout);
    return () => {
      live = false;
    };
  }, [sheet, certificate]);

  const sheetPx = sheet.widthMm * PX_PER_MM;
  const pad = maxScale < 1 ? 0 : 24;
  const scale = width ? Math.min(maxScale, (width - pad) / sheetPx) : maxScale;

  // A thumbnail shows the first page.
  const shown = maxScale < 1 ? 1 : pages;
  const heightPx = shown * sheet.heightMm * PX_PER_MM + (shown - 1) * PAGE_GAP;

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
          A part of this is taller than the room on a page, and its end will not print. Make the header, footer or that part smaller, or use a larger paper.
        </p>
      )}
      <div className="pp-preview-stage" style={{ height: heightPx * scale + pad, marginLeft: Math.max(0, (width - pad - sheetPx * scale) / 2) }}>
        <div
          className="pp-preview-paper"
          ref={paper}
          style={{ transform: `scale(${scale})`, width: sheetPx, rowGap: PAGE_GAP }}
          onClick={onSectionClick ? onClick : undefined}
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
