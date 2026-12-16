import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { renderSheet, type SheetData } from "../render";
import type { PrintProfileConfig } from "../types";

const PX_PER_MM = 96 / 25.4;

/** Live preview: the same HTML the printer gets, scaled to fit the panel. */
export function SheetPreview({ cfg, data }: { cfg: PrintProfileConfig; data: SheetData }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const sheet = useMemo(() => renderSheet(cfg, data, { preview: true }), [cfg, data]);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const sheetPx = sheet.widthMm * PX_PER_MM;
  const scale = width ? Math.min(1, (width - 24) / sheetPx) : 1;

  return (
    <div className="pp-preview" ref={wrap}>
      <style>{sheet.css}</style>
      <div className="pp-preview-stage" style={{ height: sheet.heightMm * PX_PER_MM * scale + 24 }}>
        <div
          className="pp-preview-paper"
          style={{ transform: `scale(${scale})`, width: sheetPx, minHeight: sheet.heightMm * PX_PER_MM }}
          // Rich text is sanitised in renderSheet (DOMPurify) and values are escaped.
          dangerouslySetInnerHTML={{ __html: sheet.html }}
        />
      </div>
    </div>
  );
}
