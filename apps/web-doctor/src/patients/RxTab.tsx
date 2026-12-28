import { useMemo, useState } from "react";
import type { ChartPrescription, PatientChart } from "../api/client";
import type { Patient } from "../api/types";
import { legacyText } from "../editor/visit/output";
import { contentAsWritten, shortDate } from "../editor/visit/pastVisit";
import { useAuth } from "../lib/auth";
import { useLocale } from "../lib/i18n";
import { SheetPreview } from "../print-profiles/components/SheetPreview";
import { ProfileSelect } from "./ProfileSelect";
import { pastSheet, useChamberOf, useConfig, usePrintSheet, useProfileChoice, type ProfileChoice } from "./pastSheet";
import { dayOf, followUpState } from "./timeline";

/** Every prescription in one row; an open row shows the paper as it prints. */
export function RxTab({ chart, doctorId, onFollowUp }: { chart: PatientChart; doctorId: string; onFollowUp: (rx: ChartPrescription) => void }) {
  const { session } = useAuth();
  const { locale } = useLocale();
  const chamberOf = useChamberOf();
  const profile = useProfileChoice();
  const print = usePrintSheet();
  const [open, setOpen] = useState(chart.prescriptions[0]?.id ?? "");
  const today = dayOf(new Date().toISOString());

  if (!chart.prescriptions.length) return <p className="pt-empty">No prescriptions yet.</p>;

  const printRx = async (rx: ChartPrescription) => {
    const chamber = chamberOf(rx.chamberId);
    await print(await profile.configFor(chamber), pastSheet(rx, chart.patient, session?.doctor, chamber, locale));
  };

  return (
    <div className="pt-pane">
      <ProfileSelect value={profile} />
      <ul className="pt-rxs">
        {chart.prescriptions.map((rx) => {
          const mine = rx.doctor.id === doctorId;
          const on = open === rx.id;
          const first = (s: string) => s.split("\n").filter(Boolean).join(", ");
          const fu = chart.followUps.find((f) => f.prescriptionId === rx.id);
          const state = fu ? followUpState(fu, today) : null;
          return (
            <li key={rx.id} className={on ? "is-open" : ""}>
              <div className="pt-rx-row">
                <button type="button" className="pt-rx-open" aria-expanded={on} onClick={() => setOpen(on ? "" : rx.id)}>
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m6 3 5 5-5 5" />
                  </svg>
                  <span className="pt-rx-date">{shortDate(rx.authoredOn)}</span>
                  <span className="pt-rx-dx">
                    <strong>{first(rx.diagnosis) || first(rx.chiefComplaint) || "No diagnosis written"}</strong>
                    <small>
                      {[
                        mine ? "" : rx.doctor.fullName,
                        rx.chamber?.name,
                        `${rx.lines.length} ${rx.lines.length === 1 ? "medicine" : "medicines"}`,
                        fu && state ? `Follow-up ${shortDate(`${fu.date}T00:00:00`)}, ${state.text}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                </button>
                {mine && (
                  <span className="pt-rx-do">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void printRx(rx)}>
                      Print
                    </button>
                    <button type="button" className="btn btn-sm" title="Start a new prescription from this one" onClick={() => onFollowUp(rx)}>
                      Follow-up
                    </button>
                  </span>
                )}
              </div>
              {on && (mine ? <Sheet rx={rx} patient={chart.patient} profile={profile} /> : <PlainRx rx={rx} />)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Sheet({ rx, patient, profile }: { rx: ChartPrescription; patient: Patient; profile: ProfileChoice }) {
  const { session } = useAuth();
  const { locale } = useLocale();
  const chamber = useChamberOf()(rx.chamberId);
  const cfg = useConfig(profile, chamber);
  const data = useMemo(() => pastSheet(rx, patient, session?.doctor, chamber, locale), [rx, patient, session?.doctor, chamber, locale]);
  return <div className="pt-sheet">{cfg ? <SheetPreview cfg={cfg} data={data} asPrinted /> : <p className="pt-muted">Loading print layout…</p>}</div>;
}

/** Another doctor's prescription: text only, so it never comes out on this doctor's letterhead. */
function PlainRx({ rx }: { rx: ChartPrescription }) {
  const text = useMemo(() => legacyText(contentAsWritten(rx), dayOf(rx.authoredOn)), [rx]);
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
