import { useState } from "react";
import { createPortal } from "react-dom";
import type { Patient } from "../api/types";
import { ScanDialog } from "./ScanDialog";
import "./scan.css";

/** Opens the scanner; `onPatient` gets the patient whose barcode was read. */
export function ScanButton({ onPatient }: { onPatient: (p: Patient) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-secondary scan-btn" title="Scan the barcode on a printed prescription" onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 8v8M10.5 8v8M13.5 8v8M17 8v8" />
        </svg>
        Scan
      </button>
      {/* In the page body: the button stands in a search form, and the dialog has a form of its own. */}
      {open &&
        createPortal(
          <ScanDialog
            onClose={() => setOpen(false)}
            onPatient={(p) => {
              setOpen(false);
              onPatient(p);
            }}
          />,
          document.body,
        )}
    </>
  );
}
