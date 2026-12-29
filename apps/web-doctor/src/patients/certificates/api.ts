import { request } from "../../api/client";
import type { CertificateType, Wording } from "./templates";

export type Certificate = Wording & { id: string; type: CertificateType; issuedOn: string; chamberId: string | null; createdAt: string };
export type Draft = Wording & { type: CertificateType; issuedOn: string; chamberId?: string | null; id?: string };

const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });

export const listCertificates = (patientId: string) => request<Certificate[]>(`/patients/${patientId}/certificates`);
export const deleteCertificate = (id: string) => request(`/certificates/${id}`, { method: "DELETE" });
export const saveCertificate = (patientId: string, { id, title, html, issuedOn, type, chamberId }: Draft) =>
  id
    ? request<Certificate>(`/certificates/${id}`, json("PATCH", { title, html, issuedOn }))
    : request<Certificate>(`/patients/${patientId}/certificates`, json("POST", { type, title, html, issuedOn, ...(chamberId ? { chamberId } : {}) }));

export const listWordings = () => request<Array<Wording & { type: CertificateType }>>("/certificate-templates");
export const saveWording = (type: CertificateType, { title, html }: Wording) => request(`/certificate-templates/${type}`, json("PUT", { title, html }));
export const resetWording = (type: CertificateType) => request(`/certificate-templates/${type}`, { method: "DELETE" });
