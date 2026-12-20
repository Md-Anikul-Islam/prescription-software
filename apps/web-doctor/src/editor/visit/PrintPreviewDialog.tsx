import { observer } from "mobx-react-lite";
import { useEffect, useMemo, useState } from "react";
import { SheetPreview } from "../../print-profiles/components/SheetPreview";
import type { PrintProfileConfig } from "../../print-profiles/types";
import { useEditor } from "../store/context";
import { profileConfig, useChamber, useVisitActions } from "./actions";
import { Modal } from "./Modal";

/** The prescription exactly as it will print, with the chamber's default print profile. */
export const PrintPreviewDialog = observer(function PrintPreviewDialog() {
  const { visit, doc } = useEditor();
  const { chamberId, chamber } = useChamber();
  const paper = chamber?.paperDefault;
  const { sheet, saveAndPrint, print, isSavedNow } = useVisitActions();
  const [cfg, setCfg] = useState<PrintProfileConfig | null>(null);
  const savedNow = isSavedNow();
  // Recompute when the content changes; the dialog is open over a frozen editor anyway.
  const data = useMemo(() => sheet(savedNow ? visit.saved : null), [sheet, savedNow, visit.saved, doc.content]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    void profileConfig(chamberId, paper).then((c) => live && setCfg(c));
    return () => {
      live = false;
    };
  }, [chamberId, paper]);

  return (
    <Modal
      title="Print preview"
      wide
      onClose={visit.close}
      footer={
        <>
          <span className="rxe-muted">
            {savedNow ? `Saved · verify code ${visit.saved?.verifyCode ?? "—"}` : "Not saved yet: the verify code and QR are added when you save."}
          </span>
          <button type="button" className="rxe-btn" onClick={visit.close}>
            Back to editing
          </button>
          {savedNow ? (
            <button type="button" className="rxe-btn is-primary" onClick={() => void print(visit.saved)}>
              Print again
            </button>
          ) : (
            <button type="button" className="rxe-btn is-primary" disabled={visit.busy === "save"} onClick={() => void saveAndPrint()}>
              {visit.busy === "save" ? "Saving…" : "Save & Print"}
            </button>
          )}
        </>
      }
    >
      <div className="rxe-preview-sheet">{cfg ? <SheetPreview cfg={cfg} data={data} asPrinted /> : <p className="rxe-muted">Loading print layout…</p>}</div>
    </Modal>
  );
});
