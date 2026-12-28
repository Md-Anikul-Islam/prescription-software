import { useMemo, useState } from "react";
import type { Chamber } from "../../api/types";
import { Modal } from "../../editor/visit/Modal";
import { useDialog } from "../../lib/dialog";
import { RichTextEditor } from "../../print-profiles/components/RichTextEditor";
import { SheetPreview } from "../../print-profiles/components/SheetPreview";
import type { SheetData } from "../../print-profiles/render";
import { ProfileSelect } from "../ProfileSelect";
import { useConfig, type ProfileChoice } from "../pastSheet";
import type { Draft } from "./api";
import { PLACES, type Wording } from "./templates";

/** The text on the left, the paper as it prints on the right. Also edits the doctor's own wording of a type. */
export function CertificateEditor({
  heading,
  start,
  wording,
  profile,
  chamber,
  sheetFor,
  onClose,
  onSave,
}: {
  heading: string;
  start: Draft;
  /** Editing the wording, not one patient's certificate: the preview fills its places. */
  wording?: { fill: (w: Wording) => Wording; onReset?: () => Promise<void> };
  profile: ProfileChoice;
  chamber: Chamber | undefined;
  sheetFor: (chamber: Chamber | undefined, issuedOn: string) => SheetData;
  onClose: () => void;
  onSave: (d: Draft, print: boolean) => Promise<void>;
}) {
  const { confirm } = useDialog();
  const [d, setD] = useState(start);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const cfg = useConfig(profile, chamber);
  const change = (patch: Partial<Draft>) => {
    setTouched(true);
    setD((old) => ({ ...old, ...patch }));
  };
  const ready = !!d.title.trim() && !!d.html.trim() && /^\d{4}-\d{2}-\d{2}$/.test(d.issuedOn);
  const data = useMemo(() => sheetFor(chamber, ready ? d.issuedOn : start.issuedOn), [sheetFor, chamber, ready, d.issuedOn, start.issuedOn]);
  const fill = wording?.fill;
  const certificate = useMemo(() => (fill ? fill({ title: d.title, html: d.html }) : { title: d.title, html: d.html }), [fill, d.title, d.html]);

  const close = async () => {
    if (touched && !(await confirm("Close without saving your changes?", { title: "Not saved", confirmText: "Close without saving", cancelText: "Keep editing", danger: true }))) return;
    onClose();
  };
  const save = async (print: boolean) => {
    if (!ready || saving) return;
    setSaving(true);
    await onSave(d, print);
    setSaving(false);
  };

  return (
    <Modal
      title={heading}
      full
      dismissable={false}
      onClose={() => void close()}
      footer={
        <>
          {wording?.onReset && (
            <button type="button" className="btn btn-ghost pt-foot-left" onClick={() => void wording.onReset?.()}>
              Back to the standard wording
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => void close()}>
            Close
          </button>
          <button type="button" className={wording ? "btn" : "btn btn-secondary"} disabled={!ready || saving} onClick={() => void save(false)}>
            {wording ? "Save my wording" : "Save"}
          </button>
          {!wording && (
            <button type="button" className="btn" disabled={!ready || saving} onClick={() => void save(true)}>
              Save and print
            </button>
          )}
        </>
      }
    >
      <div className="pt-cert">
        <div className="pt-cert-edit">
          <div className="pt-cert-top">
            <label>
              Title
              <input className="pt-input" maxLength={160} value={d.title} onChange={(e) => change({ title: e.target.value })} />
            </label>
            {!wording && (
              <label>
                Date
                <input className="pt-input" type="date" value={d.issuedOn} onChange={(e) => change({ issuedOn: e.target.value })} />
              </label>
            )}
          </div>
          <RichTextEditor label="Certificate text" value={d.html} onChange={(html) => change({ html })} minHeight={340} images={false} fields={wording ? PLACES : []} />
          <p className="pt-muted">
            {wording ? "Words in {{ }} are filled from each patient's record. " : ""}The letterhead, date, signature, your name and BMDC number are added when it prints.
          </p>
        </div>
        <div className="pt-cert-view">
          <ProfileSelect value={profile} />
          {cfg ? <SheetPreview cfg={cfg} data={data} certificate={certificate} asPrinted /> : <p className="pt-muted">Loading print layout…</p>}
        </div>
      </div>
    </Modal>
  );
}
