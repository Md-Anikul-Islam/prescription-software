import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { shortDate } from "../editor/visit/pastVisit";
import { useDialog } from "../lib/dialog";
import { useToast } from "../lib/toast";
import { Modal } from "../editor/visit/Modal";
import { attachmentBlob, canView, deleteAttachment, KIND_LABELS, listAttachments, MAX_FILE_BYTES, sizeText, uploadAttachment, type Attachment, type AttachmentKind } from "./attachments";

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

async function download(a: Attachment) {
  const url = URL.createObjectURL(await attachmentBlob(a.id));
  const link = document.createElement("a");
  link.href = url;
  link.download = a.fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The patient's files: reports, scans, old prescriptions. Uploaded here or by an assistant. */
export function AttachmentsTab({ patientId, onCount }: { patientId: string; onCount: (n: number) => void }) {
  const { toast } = useToast();
  const { confirm } = useDialog();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Attachment[] | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<AttachmentKind>("report");
  const [sending, setSending] = useState("");
  const [over, setOver] = useState(false);
  const [viewing, setViewing] = useState<Attachment | null>(null);

  const load = useCallback(() => {
    setError("");
    listAttachments(patientId)
      .then(setRows)
      .catch((e) => setError(message(e, "Could not load the attachments")));
  }, [patientId]);
  useEffect(load, [load]);
  useEffect(() => {
    if (rows) onCount(rows.length);
  }, [rows, onCount]);

  const add = async (files: File[]) => {
    if (sending) return;
    for (const [i, f] of files.entries()) {
      setSending(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : "Uploading…");
      try {
        if (f.size > MAX_FILE_BYTES) throw new Error("larger than 20 MB");
        const row = await uploadAttachment(patientId, f, kind);
        setRows((old) => [row, ...(old ?? [])]);
      } catch (e) {
        toast(`${f.name}: ${message(e, "upload failed")}`, "err");
      }
    }
    setSending("");
    if (input.current) input.current.value = "";
  };

  const remove = async (a: Attachment) => {
    if (!(await confirm(`Delete “${a.title}”? It cannot be brought back.`, { title: "Delete attachment", confirmText: "Delete", danger: true }))) return;
    try {
      await deleteAttachment(a.id);
      setRows((old) => old?.filter((x) => x.id !== a.id) ?? null);
    } catch (e) {
      toast(message(e, "Could not delete"), "err");
    }
  };
  const save = (a: Attachment) => void download(a).catch((e) => toast(message(e, "Could not download"), "err"));

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void add([...e.dataTransfer.files]);
  };

  return (
    <div className="pt-pane">
      <div className={`pt-drop${over ? " is-over" : ""}`} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
        <select className="pt-select" aria-label="Kind of file" value={kind} onChange={(e) => setKind(e.target.value as AttachmentKind)}>
          {Object.entries(KIND_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <button type="button" className="btn" disabled={!!sending} onClick={() => input.current?.click()}>
          {sending || "Upload files"}
        </button>
        <span className="pt-muted">or drop them here. Photos, PDF or office files, up to 20 MB each.</span>
        <input ref={input} type="file" multiple hidden onChange={(e) => void add([...(e.target.files ?? [])])} />
      </div>

      {error && (
        <p className="pt-error" role="alert">
          {error}{" "}
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
            Try again
          </button>
        </p>
      )}
      {!rows && !error && <p className="pt-muted">Loading…</p>}
      {rows?.length === 0 && <p className="pt-empty">No attachments yet.</p>}
      {!!rows?.length && (
        <ul className="pt-files">
          {rows.map((a) => (
            <li key={a.id}>
              <span className={`pt-file-type is-${a.mime.startsWith("image/") ? "image" : a.mime === "application/pdf" ? "pdf" : "file"}`} aria-hidden="true">
                {(a.fileName.split(".").pop() || "file").slice(0, 4).toUpperCase()}
              </span>
              <span className="pt-file-main">
                <button type="button" className="pt-link" onClick={() => (canView(a) ? setViewing(a) : save(a))}>
                  {a.title}
                </button>
                <small>{[KIND_LABELS[a.kind], shortDate(a.createdAt), a.uploadedBy?.fullName, sizeText(a.size)].filter(Boolean).join(" · ")}</small>
              </span>
              {canView(a) && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setViewing(a)}>
                  View
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => save(a)}>
                Download
              </button>
              <button type="button" className="btn btn-ghost btn-sm pt-del" aria-label={`Delete ${a.title}`} onClick={() => void remove(a)}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      {viewing && <Viewer a={viewing} onClose={() => setViewing(null)} onDownload={() => save(viewing)} />}
    </div>
  );
}

function Viewer({ a, onClose, onDownload }: { a: Attachment; onClose: () => void; onDownload: () => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let made = "";
    let live = true;
    attachmentBlob(a.id)
      .then((b) => {
        if (!live) return;
        made = URL.createObjectURL(b);
        setUrl(made);
      })
      .catch((e) => live && setError(message(e, "Could not open the file")));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [a.id]);
  return (
    <Modal
      title={a.title}
      full
      onClose={onClose}
      footer={
        <>
          <span className="rxe-muted">{a.fileName}</span>
          <button type="button" className="btn btn-secondary" onClick={onDownload}>
            Download
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      {error ? (
        <p className="pt-error">{error}</p>
      ) : !url ? (
        <p className="pt-muted">Loading…</p>
      ) : a.mime === "application/pdf" ? (
        <iframe className="pt-view-pdf" title={a.title} src={url} />
      ) : (
        <img className="pt-view-img" src={url} alt={a.title} />
      )}
    </Modal>
  );
}
