import { useEffect, useId, useRef, useState } from "react";
import { tipText, type SectionTipId } from "../lib/sectionTips";

type Props = {
  tipId: SectionTipId;
  locale: "en" | "bn";
};

/** Speech-bubble “i” — click for EN/BN how-to for this section. */
export function SectionTip({ tipId, locale }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const panelId = useId();
  const text = tipText(tipId, locale);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [locale, tipId]);

  return (
    <span className="section-tip" ref={rootRef}>
      <button
        type="button"
        className={`section-tip-btn ${open ? "is-open" : ""}`}
        aria-label={locale === "bn" ? "নির্দেশনা" : "Instructions"}
        aria-expanded={open}
        aria-controls={panelId}
        title={locale === "bn" ? "কীভাবে ব্যবহার করবেন" : "How to use"}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <span className="section-tip-bubble" aria-hidden="true">
          <span className="section-tip-i">i</span>
        </span>
      </button>
      {open ? (
        <div
          id={panelId}
          className="section-tip-pop"
          role="dialog"
          aria-label={locale === "bn" ? "নির্দেশনা" : "Instructions"}
        >
          <p className="section-tip-text">{text}</p>
        </div>
      ) : null}
    </span>
  );
}
