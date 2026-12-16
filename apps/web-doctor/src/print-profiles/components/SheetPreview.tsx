import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { renderSheet, type SheetData } from "../render";
import type { PrintProfileConfig } from "../types";

const PX_PER_MM = 96 / 25.4;

/**
 * Live preview: the same HTML the printer gets, scaled to fit the panel.
 * With `onSectionClick`, clicking a body section opens it for editing.
 */
export function SheetPreview({
  cfg,
  data,
  highlightId,
  onSectionClick,
  maxScale = 1,
  asPrinted = false,
}: {
  cfg: PrintProfileConfig;
  data: SheetData;
  highlightId?: string | null;
  onSectionClick?: (id: string) => void;
  maxScale?: number;
  /** Leave empty sections out instead of showing placeholders. */
  asPrinted?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const sheet = useMemo(
    () => renderSheet(cfg, data, { preview: true, highlightId: highlightId ?? undefined, noPlaceholders: asPrinted }),
    [cfg, data, highlightId, asPrinted],
  );

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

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
      <div className="pp-preview-stage" style={{ height: sheet.heightMm * PX_PER_MM * scale + pad }}>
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
