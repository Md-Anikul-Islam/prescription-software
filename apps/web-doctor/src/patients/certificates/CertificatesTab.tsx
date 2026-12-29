import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { PatientChart } from "../../api/client";
import type { Chamber } from "../../api/types";
import { emptyContent } from "../../editor/content";
import { legacyText, printData } from "../../editor/visit/output";
import { contentAsWritten, shortDate } from "../../editor/visit/pastVisit";
import { useAuth } from "../../lib/auth";
import { useDialog } from "../../lib/dialog";
import { useLocale } from "../../lib/i18n";
import { useToast } from "../../lib/toast";
import { patientCode } from "../patientCode";
import { ProfileSelect } from "../ProfileSelect";
import { useChamberOf, usePrintSheet, useProfileChoice } from "../pastSheet";
import { dayOf } from "../timeline";
import { deleteCertificate, listCertificates, listWordings, resetWording, saveCertificate, saveWording, type Certificate, type Draft } from "./api";
import { CERTIFICATE_TYPES, fillWording, STANDARD, TYPE_LABELS, type CertificateType, type Facts, type Wording } from "./templates";

// TipTap is large: loaded when a certificate is opened.
const CertificateEditor = lazy(() => import("./CertificateEditor").then((m) => ({ default: m.CertificateEditor })));

const dmy = (day: string) => day.split("-").reverse().join("/");
const list = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function factsOf(chart: PatientChart, doctorId: string, today: string): Facts {
  const p = chart.patient;
  // The last one that says something: a paper with only a history has nothing to certify.
  const rx = chart.prescriptions.find((r) => r.doctor.id === doctorId && (r.diagnosis.trim() || r.lines.length));
  const t = rx ? legacyText(contentAsWritten(rx), dayOf(rx.authoredOn)) : null;
  return {
    name: p.name,
    age: p.ageYears,
    sex: p.sex,
    address: p.address,
    phone: p.phone,
    code: patientCode(p.patientNo),
    date: dmy(today),
    diagnosis: list(t?.diagnosis ?? ""),
    complaints: list(t?.chiefComplaint ?? ""),
    investigations: t?.investigations ?? [],
    medicines: rx?.lines.map((l) => [[l.brand, l.strength].filter(Boolean).join(" "), l.dose, l.frequency, l.duration].filter(Boolean).join(", ")) ?? [],
    conditions: p.conditions,
    allergies: p.allergies,
  };
}

/** Certificates written for this patient: choose a type, edit the filled text, save and print. */
export function CertificatesTab({ chart, doctorId, onCount }: { chart: PatientChart; doctorId: string; onCount: (n: number) => void }) {
  const { session } = useAuth();
  const { locale } = useLocale();
  const { toast } = useToast();
  const { confirm } = useDialog();
  const patient = chart.patient;
  const chamberOf = useChamberOf();
  const profile = useProfileChoice();
  const printSheet = usePrintSheet();
  const [rows, setRows] = useState<Certificate[] | null>(null);
  const [own, setOwn] = useState<Partial<Record<CertificateType, Wording>>>({});
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [wording, setWording] = useState<CertificateType | null>(null);

  const load = useCallback(() => {
    setError("");
    Promise.all([listCertificates(patient.id), listWordings()])
      .then(([certs, mine]) => {
        setRows(certs);
        setOwn(Object.fromEntries(mine.map((w) => [w.type, { title: w.title, html: w.html }])));
      })
      .catch((e) => setError(message(e, "Could not load the certificates")));
  }, [patient.id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (rows) onCount(rows.length);
  }, [rows, onCount]);

  const today = dayOf(new Date().toISOString());
  const facts = useMemo(() => factsOf(chart, doctorId, today), [chart, doctorId, today]);

  /** Letterhead, doctor and patient for a certificate; its own text comes from the draft. */
  const sheetFor = useCallback(
    (chamber: Chamber | undefined, issuedOn: string) =>
      printData({ content: emptyContent(), patient, doctor: session?.doctor, chamber, queueRow: null, saved: { id: "certificate", authoredOn: issuedOn }, today: issuedOn, locale }),
    [patient, session?.doctor, locale],
  );
  const print = async (c: Draft) => {
    const chamber = chamberOf(c.chamberId);
    await printSheet(await profile.configFor(chamber), sheetFor(chamber, c.issuedOn), { certificate: c });
  };

  const save = async (d: Draft): Promise<boolean> => {
    try {
      const c = await saveCertificate(patient.id, d);
      setRows((old) => (d.id ? (old ?? []).map((x) => (x.id === c.id ? c : x)) : [c, ...(old ?? [])]));
      toast("Certificate saved", "ok");
      return true;
    } catch (e) {
      toast(message(e, "Could not save"), "err");
      return false;
    }
  };
  const remove = async (c: Certificate) => {
    if (!(await confirm(`Delete “${c.title}” of ${shortDate(`${c.issuedOn}T00:00:00`)}?`, { title: "Delete certificate", confirmText: "Delete", danger: true }))) return;
    try {
      await deleteCertificate(c.id);
      setRows((old) => old?.filter((x) => x.id !== c.id) ?? null);
    } catch (e) {
      toast(message(e, "Could not delete"), "err");
    }
  };

  const start = (type: CertificateType) => {
    const w = fillWording(own[type] ?? STANDARD[type], facts);
    setDraft({ type, ...w, issuedOn: today, chamberId: chamberOf(null)?.id ?? null });
  };

  if (error) {
    return (
      <p className="pt-pane pt-error" role="alert">
        {error}{" "}
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          Try again
        </button>
      </p>
    );
  }
  if (!rows) return <p className="pt-pane pt-muted">Loading…</p>;

  return (
    <div className="pt-pane">
      <div className="pt-cert-new" role="group" aria-label="Write a certificate">
        {CERTIFICATE_TYPES.map((t) => (
          <button key={t} type="button" className="btn btn-secondary" onClick={() => start(t)}>
            + {TYPE_LABELS[t]}
          </button>
        ))}
        <ProfileSelect value={profile} />
      </div>

      {rows.length === 0 && <p className="pt-empty">No certificates yet. Choose a type above: the patient's details are filled in for you to edit.</p>}
      {rows.length > 0 && (
        <ul className="pt-files">
          {rows.map((c) => (
            <li key={c.id}>
              <span className="pt-file-main">
                <button type="button" className="pt-link" onClick={() => setDraft(c)}>
                  {c.title}
                </button>
                <small>
                  {TYPE_LABELS[c.type]} · {shortDate(`${c.issuedOn}T00:00:00`)}
                </small>
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDraft(c)}>
                Edit
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void print(c)}>
                Print
              </button>
              <button type="button" className="btn btn-ghost btn-sm pt-del" aria-label={`Delete ${c.title}`} onClick={() => void remove(c)}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="pt-wordings">
        <span className="pt-muted">Change my wording for</span>
        {CERTIFICATE_TYPES.map((t) => (
          <button key={t} type="button" className="pt-link" onClick={() => setWording(t)}>
            {TYPE_LABELS[t]}
            {own[t] && " (mine)"}
          </button>
        ))}
      </p>

      <Suspense fallback={null}>
        {draft && (
          <CertificateEditor
            heading={`${TYPE_LABELS[draft.type]} certificate · ${patient.name}`}
            start={draft}
            profile={profile}
            chamber={chamberOf(draft.chamberId)}
            sheetFor={sheetFor}
            onClose={() => setDraft(null)}
            onSave={async (d, thenPrint) => {
              if (!(await save(d))) return;
              setDraft(null);
              if (thenPrint) await print(d);
            }}
          />
        )}
        {wording && (
          <CertificateEditor
            heading={`My wording · ${TYPE_LABELS[wording]} certificate`}
            start={{ type: wording, ...(own[wording] ?? STANDARD[wording]), issuedOn: today }}
            wording={{
              fill: (w) => fillWording(w, facts),
              onReset: own[wording]
                ? async () => {
                    try {
                      await resetWording(wording);
                      setOwn(({ [wording]: _, ...rest }) => rest);
                      setWording(null);
                    } catch (e) {
                      toast(message(e, "Could not reset"), "err");
                    }
                  }
                : undefined,
            }}
            profile={profile}
            chamber={chamberOf(null)}
            sheetFor={sheetFor}
            onClose={() => setWording(null)}
            onSave={async (d) => {
              try {
                await saveWording(wording, d);
                setOwn((o) => ({ ...o, [wording]: { title: d.title.trim(), html: d.html } }));
                setWording(null);
                toast("Your wording is saved for new certificates", "ok");
              } catch (e) {
                toast(message(e, "Could not save"), "err");
              }
            }}
          />
        )}
      </Suspense>
    </div>
  );
}
