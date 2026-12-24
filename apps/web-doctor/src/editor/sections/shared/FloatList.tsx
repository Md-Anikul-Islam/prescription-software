import { useLayoutEffect, useRef, type HTMLAttributes, type RefObject } from "react";

const GAP = 4;

/**
 * A list under its input (above it when there is no room), in the browser's
 * top layer, so the scrolling panel does not cut it off.
 */
export function FloatList({ anchor, className = "", ...rest }: HTMLAttributes<HTMLUListElement> & { anchor: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLUListElement>(null);

  // Every render: typing changes how tall the list is.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.showPopover && !el.matches(":popover-open")) el.showPopover();
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      if (!a) return;
      el.style.minWidth = `${a.width}px`;
      const { offsetHeight: h, offsetWidth: w } = el;
      const up = a.bottom + GAP + h > window.innerHeight && a.top - GAP - h > 0;
      el.style.top = `${up ? a.top - GAP - h : a.bottom + GAP}px`;
      el.style.left = `${Math.max(GAP, Math.min(a.left, window.innerWidth - w - GAP))}px`;
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  });

  // mousedown must not take the focus from the input: its blur closes the list.
  return <ul ref={ref} {...{ popover: "manual" }} role="listbox" className={`rxe-suggest rxe-float ${className}`} onMouseDown={(e) => e.preventDefault()} {...rest} />;
}
