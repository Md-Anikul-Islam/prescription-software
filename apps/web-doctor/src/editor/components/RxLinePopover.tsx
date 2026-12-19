import { observer } from "mobx-react-lite";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { MedicineCard } from "../sections/medicine/Editor/MedicineCard";
import { useEditor } from "../store/context";

const GAP = 6;
const MAX_W = 760;

/**
 * One medicine's card in place on the pad, in a popover under its line
 * (DigitalRx). Fixed-positioned in a portal so the pad's clipping does not cut
 * it; follows the line on scroll and resize. A click outside or Esc closes it.
 */
export const RxLinePopover = observer(function RxLinePopover({ anchor, index }: { anchor: RefObject<HTMLElement | null>; index: number }) {
  const { doc, ui } = useEditor();
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      if (!a) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(Math.max(a.width, 560), MAX_W, vw - 24);
      const left = Math.max(12, Math.min(a.left, vw - width - 12));
      const h = box.current?.offsetHeight ?? 260;
      // Open upward only when there is no room below and more room above.
      const up = a.bottom + GAP + h > vh - 12 && a.top > vh - a.bottom;
      setPos({ top: up ? a.top - GAP - h : a.bottom + GAP, left, width, up });
    };
    place();
    const raf = requestAnimationFrame(place); // again once the card has its height
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [anchor, index, doc.content.rx.length]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || anchor.current?.contains(t)) return;
      // Dialogs opened from the card (none today) and toasts do not close it.
      if (t instanceof Element && t.closest(".rxe-modal-root, .toast-host")) return;
      ui.closeRxLine();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") ui.closeRxLine();
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [anchor, ui]);

  if (!doc.content.rx[index]) return null;
  return createPortal(
    <div
      ref={box}
      className={`rxe-linepop${pos?.up ? " is-up" : ""}`}
      role="dialog"
      aria-label="Edit medicine"
      style={pos ? { top: pos.top, left: pos.left, width: pos.width } : { visibility: "hidden" }}
    >
      <MedicineCard doc={doc} index={index} onRemoved={ui.closeRxLine} />
    </div>,
    document.body,
  );
});
