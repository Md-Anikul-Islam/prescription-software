import { useRef, type ChangeEvent, type RefObject } from "react";

/**
 * How every section's search box behaves (as DigitalRx): text starts with a
 * capital letter; after a pick the box keeps the focus and its text, selected,
 * so typing the next one replaces it.
 */

/** "fever" → "Fever". Only the first letter changes; Bangla stays as it is. */
export const capitalFirst = (text: string): string => text.replace(/^\s*[a-z]/, (s) => s.toUpperCase());

/** The text of a change event with its first letter capital, the caret left where it was. */
export function readTyped(e: ChangeEvent<HTMLInputElement>): string {
  const el = e.currentTarget;
  // A keyboard that is still composing (Avro, accents) must not have its text changed.
  if ((e.nativeEvent as InputEvent).isComposing) return el.value;
  const next = capitalFirst(el.value);
  if (next !== el.value) {
    const at = el.selectionStart;
    el.value = next;
    el.setSelectionRange(at, at);
  }
  return next;
}

/** Puts the focus in the box with its text selected, once the pick has rendered. */
export function focusSelected(input: RefObject<HTMLInputElement | null>) {
  window.setTimeout(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, 0);
}

/** Clicking into the box selects the search left in it; a click while typing only moves the caret. */
export function useSelectOnClick(input: RefObject<HTMLInputElement | null>) {
  const entering = useRef(false);
  return {
    onMouseDown: () => {
      entering.current = document.activeElement !== input.current;
    },
    onFocus: () => {
      if (!entering.current) return;
      entering.current = false;
      // The click places the caret after the focus event.
      requestAnimationFrame(() => input.current?.select());
    },
  };
}
