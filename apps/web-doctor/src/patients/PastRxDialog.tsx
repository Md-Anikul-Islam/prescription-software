import { useEffect, useMemo, useState } from "react";
import type { ChartPrescription } from "../api/client";
import type { Patient } from "../api/types";
import { profileConfig } from "../editor/visit/actions";
import { Modal } from "../editor/visit/Modal";
import { legacyText, printData } from "../editor/visit/output";
import { contentAsWritten, shortDate } from "../editor/visit/pastVisit";
import { useAuth } from "../lib/auth";
import { useLocale } from "../lib/i18n";
import { getOrgPublicCached } from "../lib/orgControls";
import { useToast } from "../lib/toast";
import { SheetPreview } from "../print-profiles/components/SheetPreview";
import { printWithProfile } from "../print-profiles/print";
import type { PrintProfileConfig } from "../print-profiles/types";
import { dayOf } from "./timeline";

/**
 * A saved prescription. The doctor's own is shown as it prints, and can be
 * printed again. Another doctor's is shown as plain text only: it must not
 * come out on this doctor's letterhead.
 */
export function PastRxDialog({ rx, patient, onClose }: { rx: ChartPrescription; patient: Patient; onClose: () => void }) {
  const { session } = useAuth();
  const { locale } = useLocale();
  const { toast } = useToast();
  const [cfg, setCfg] = useState<PrintProfileConfig | null>(null);
  const mine = rx.doctor.id === session?.doctor?.id;
  const chambers = session?.chambers ?? [];
  const chamber = chambers.find((c) => c.id === rx.chamberId) ?? chambers.find((c) => c.id === session?.activeChamberId) ?? chambers[0];
  const day = dayOf(rx.authoredOn);
  const content = useMemo(() => contentAsWritten(rx), [rx]);
  const data = useMemo(
    () => {
      const d = printData({
        content,
        patient,
        doctor: session?.doctor,
        chamber,
        queueRow: null,
        saved: { id: rx.id, authoredOn: rx.authoredOn, verifyCode: rx.verifyCode, shareToken: rx.shareToken },
        today: day,
        locale,
      });
      // The pad rewrites old short forms ("SOS" as "Every 6 hours as needed"): print what was written.
      if (rx.content?.schemaVersion !== 2) d.medications.forEach((m, i) => (m.frequency = rx.lines[i]?.frequency ?? m.frequency));
      return d;
    },
    [content, patient, session?.doctor, chamber, rx, day, locale],
  );

  useEffect(() => {
    if (!mine) return;
    let live = true;
    void profileConfig(chamber?.id ?? null, chamber?.paperDefault).then((c) => live && setCfg(c));
    return () => {
      live = false;
    };
  }, [mine, chamber?.id, chamber?.paperDefault]);

  const print = async () => {
    if (!cfg) return;
    if (!getOrgPublicCached().features.print) {
      toast("Printing is locked by the administrator", "err");
      return;
    }
    try {
      await printWithProfile(cfg, data);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Print failed", "err");
    }
  };

  return (
    <Modal
      title={`Prescription · ${shortDate(rx.authoredOn)}`}
      wide
      onClose={onClose}
      footer={
        <>
          <span className="rxe-muted">{mine ? `Verify code ${rx.verifyCode ?? "—"}` : `Written by ${rx.doctor.fullName}`}</span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          {mine && (
            <button type="button" className="btn" disabled={!cfg} onClick={() => void print()}>
              Print
            </button>
          )}
        </>
      }
    >
      {mine ? (
        <div className="rxe-preview-sheet pt-sheet">{cfg ? <SheetPreview cfg={cfg} data={data} asPrinted /> : <p className="pt-muted">Loading print layout…</p>}</div>
      ) : (
        <PlainRx rx={rx} text={legacyText(content, day)} />
      )}
    </Modal>
  );
}

function PlainRx({ rx, text }: { rx: ChartPrescription; text: ReturnType<typeof legacyText> }) {
  const parts: Array<[string, string[]]> = [
    ["Chief complaint", text.chiefComplaint.split("\n")],
    ["History", text.history.split("\n")],
    ["On examination", text.onExamination.split("\n")],
    ["Investigation", text.investigations],
    ["Diagnosis", text.diagnosis.split("\n")],
    ["Rx", rx.lines.map((l) => [[l.brand, l.strength].filter(Boolean).join(" "), l.dose, l.frequency, l.duration, l.note].filter(Boolean).join(" · "))],
    ["Advice", (text.adviceBn || text.advice).split("\n")],
  ];
  return (
    <div className="pt-plain">
      {parts
        .map(([title, lines]) => [title, lines.filter((l) => l.trim())] as const)
        .filter(([, lines]) => lines.length)
        .map(([title, lines]) => (
          <section key={title}>
            <h3>{title}</h3>
            <ul>
              {lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}
