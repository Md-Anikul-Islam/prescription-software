import { apiBase, getToken, request } from "../api/client";

export type AttachmentKind = "report" | "imaging" | "prescription" | "other";
export type Attachment = {
  id: string;
  title: string;
  kind: AttachmentKind;
  fileName: string;
  mime: string;
  size: number;
  createdAt: string;
  uploadedBy?: { id: string; fullName: string } | null;
};

export const KIND_LABELS: Record<AttachmentKind, string> = { report: "Test report", imaging: "X-ray or scan", prescription: "Old prescription", other: "Other" };
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export const listAttachments = (patientId: string) => request<Attachment[]>(`/patients/${patientId}/attachments`);
export const deleteAttachment = (id: string) => request(`/attachments/${id}`, { method: "DELETE" });

/** `request` speaks JSON only, so files are sent and read here. */
async function fileRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${apiBase()}${path}`, { ...init, headers: { Authorization: `Bearer ${getToken()}` }, cache: "no-store" });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const message = Array.isArray(err?.message) ? err.message.join(", ") : err?.message;
    throw new Error(res.status === 413 ? "The file is larger than 20 MB" : message || "The file could not be sent or read");
  }
  return res;
}

export async function uploadAttachment(patientId: string, file: File, kind: AttachmentKind): Promise<Attachment> {
  const body = new FormData();
  body.append("kind", kind);
  body.append("file", file);
  return (await fileRequest(`/patients/${patientId}/attachments`, { method: "POST", body })).json() as Promise<Attachment>;
}

export const attachmentBlob = async (id: string): Promise<Blob> => (await fileRequest(`/attachments/${id}/file`)).blob();

/** Shown inside the app; other files are downloaded. The server reads this type from the file itself. */
export const canView = (a: Pick<Attachment, "mime">) => /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/.test(a.mime);

export const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
