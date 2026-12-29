/**
 * The doctor's own signature lives on their computer and is out of reach here.
 * Signatures uploaded by an admin are kept in the profile instead.
 */
export { SIGNATURE_EVENT, fileToSignatureDataUrl } from "../../../web-doctor/src/lib/doctorSignature.ts";

export const loadDoctorSignature = () => null;
export const clearDoctorSignature = () => {};
export const saveDoctorSignature = () => {
  throw new Error("Save the signature in the print profile");
};
