import { useEffect, useRef, useState, type FormEvent } from "react";
import type { IScannerControls } from "@zxing/browser";
import { getPatientByCode } from "../api/client";
import type { Patient } from "../api/types";
import { isPatientBarcode, patientNoFrom } from "../patients/patientCode";
import { QueueDialog } from "../queue/QueueDialog";
import "./scan.css";

/** Why the camera did not open, in words the doctor can act on. */
function cameraProblem(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "The camera is blocked. Allow it for this site in the browser, or type the patient ID.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera found on this device. Type the patient ID instead.";
  if (name === "NotReadableError") return "Another app is using the camera. Close it, or type the patient ID.";
  return "The camera could not start. Type the patient ID instead.";
}

/** Reads the barcode on a printed prescription with the camera, a USB scanner or the keyboard, and finds its patient. */
export function ScanDialog({ onPatient, onClose }: { onPatient: (p: Patient) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<"starting" | "on" | "off">("starting");
  const [problem, setProblem] = useState("");
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [finding, setFinding] = useState(false);
  /** One lookup at a time; a code that failed is not looked up again on every frame. */
  const busy = useRef(false);
  const failed = useRef("");
  const live = useRef(true);

  const find = async (text: string) => {
    if (busy.current) return;
    busy.current = true;
    setFinding(true);
    setMessage("");
    try {
      const p = await getPatientByCode(text);
      if (live.current) onPatient(p);
    } catch (e) {
      failed.current = text;
      if (live.current) setMessage(e instanceof Error ? e.message : "Could not find this patient");
    } finally {
      busy.current = false;
      if (live.current) setFinding(false);
    }
  };
  const latest = useRef(find);
  latest.current = find;

  useEffect(() => {
    live.current = true;
    let stopped = false;
    let controls: IScannerControls | undefined;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamera("off");
        setProblem(window.isSecureContext ? "This browser cannot use the camera. Type the patient ID instead." : "The camera works only on a secure (https) address. Type the patient ID instead.");
        return;
      }
      try {
        // The decoder is large, so it loads only when someone scans.
        const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
        if (stopped || !video.current) return;
        const hints = new Map<number, unknown>([
          [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]],
          [DecodeHintType.TRY_HARDER, true],
        ]);
        const reader = new BrowserMultiFormatOneDReader(hints as ConstructorParameters<typeof BrowserMultiFormatOneDReader>[0], { delayBetweenScanAttempts: 120 });
        const c = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } },
          video.current,
          (result) => {
            const text = result?.getText().trim();
            if (stopped || !text || text === failed.current) return;
            if (isPatientBarcode(text)) void latest.current(text);
            else setMessage("This is not a patient barcode.");
          },
        );
        if (stopped) return c.stop();
        controls = c;
        setCamera("on");
      } catch (e) {
        if (stopped) return;
        setCamera("off");
        setProblem(cameraProblem(e));
      }
    };
    void start();
    return () => {
      stopped = true;
      live.current = false;
      controls?.stop();
    };
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (patientNoFrom(code) === null) return setMessage("Write the ID as printed, e.g. P000123.");
    void find(code.trim());
  };

  return (
    <QueueDialog title="Scan prescription" onClose={onClose}>
      {camera !== "off" ? (
        <div className="scan-view">
          <video ref={video} muted playsInline aria-label="Camera" />
          <span className="scan-guide" aria-hidden="true" />
          {camera === "starting" && <p className="scan-wait">Starting the camera…</p>}
        </div>
      ) : (
        <p className="scan-off">{problem}</p>
      )}
      {camera === "on" && <p className="q-muted">Hold the barcode inside the frame.</p>}
      <form className="scan-form" onSubmit={submit}>
        <input className="q-input" autoFocus value={code} placeholder="Or type the patient ID, e.g. P000123" aria-label="Patient ID" onChange={(e) => (setCode(e.target.value), setMessage(""))} />
        <button type="submit" className="btn" disabled={finding || !code.trim()}>
          {finding ? "Finding…" : "Find"}
        </button>
      </form>
      {message && (
        <p className="q-error" role="alert">
          {message}
        </p>
      )}
    </QueueDialog>
  );
}
