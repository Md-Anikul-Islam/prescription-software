import { useState } from "react";
import { DictationMic } from "../../../../components/DictationMic";
import { useLocale } from "../../../../lib/i18n";
import type { SectionEditorProps } from "../../types";
import { newAdvice } from "../model";

const BANGLA = /[ঀ-৿]/;

/** Dictated advice, one item per sentence ("।", ".", "?", "!" or a new line). */
export function adviceLines(text: string): string[] {
  return text
    .split(/[\n।.?!]+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 1);
}

/**
 * Speak the advice (E-09): what is heard lands in a box to check and correct,
 * then each sentence is added as an advice line. Bangla prints as spoken.
 */
export function DictateAdvice({ doc, ui }: SectionEditorProps) {
  const { locale } = useLocale();
  const [text, setText] = useState("");
  const lines = adviceLines(text);

  const add = () => {
    let last = -1;
    for (const l of lines) last = doc.addItem("adv", BANGLA.test(l) ? newAdvice(l, l) : newAdvice(l));
    setText("");
    if (last >= 0) ui.open("adv", "list", last);
  };

  return (
    <div className="rxe-dictate">
      <div className="rxe-dictate-row">
        <DictationMic
          value={text}
          onTranscript={setText}
          label="Dictate advice"
          sttMode="clinical"
          preferLang={locale === "bn" ? "bn-BD" : "en-US"}
        />
        {!text && (
          <span className="rxe-muted">
            Speak the advice (same Mic stack as Workbench: EN Whisper / BN Chrome). Shift+click switches Bangla / English.
          </span>
        )}
      </div>
      {text && (
        <>
          <textarea
            className="rxe-input"
            rows={3}
            value={text}
            aria-label="Dictated advice"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && lines.length) {
                e.preventDefault();
                e.stopPropagation();
                add();
              }
            }}
          />
          <div className="rxe-dictate-row">
            <button type="button" className="rxe-btn is-primary" disabled={!lines.length} onClick={add}>
              Add {lines.length} advice line{lines.length === 1 ? "" : "s"}
            </button>
            <button type="button" className="rxe-link" onClick={() => setText("")}>
              Clear
            </button>
          </div>
        </>
      )}
    </div>
  );
}
