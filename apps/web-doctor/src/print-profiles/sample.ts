import type { Chamber, DoctorProfile } from "../api/types";
import { buildPayload } from "../lib/padPrint";
import type { SheetData } from "./render";

/** Sample prescription for the live preview, with the signed-in doctor and chamber. */
export function samplePayload(doctor: DoctorProfile | undefined, chamber: Chamber | undefined): SheetData {
  const data = buildPayload({
    patient: {
      id: "4f2a9c1e-0000-4000-8000-000000004812",
      patientNo: 4812,
      name: "Karim Hossain",
      ageYears: 52,
      sex: "male",
      weightKg: 72,
      heightCm: 168,
      phone: "01711-000000",
      address: "Dhanmondi, Dhaka",
    },
    meds: [
      { brand: "Amdocal", generic: "Amlodipine", form: "Tab.", strength: "5 mg", dose: "0+0+1", durationDays: 30, instructionBn: "খাবার পরে" },
      { brand: "Comet", generic: "Metformin", form: "Tab.", strength: "500 mg", dose: "1+0+1", durationDays: 30, instructionBn: "খাবারের সাথে" },
      { brand: "Seclo", generic: "Omeprazole", form: "Cap.", strength: "20 mg", dose: "1+0+1", durationDays: 14, instructionBn: "খাবার আগে", alternates: ["Cap. Losectil 20 mg"], then: "এরপর", steps: [{ text: "Cap. Losectil 20 mg", kind: "med" }, { text: "১+০+০ টি, খাবার আগে, ১ মাস", kind: "sig" }] },
    ],
    complaint: "Chest pain, 2 days\nPalpitation, 1 week",
    clinicalHistory: "Hypertension, 6 y\nType 2 diabetes, 3 y",
    onExamination: "Pallor: absent\nLungs: clear",
    investigations: ["HbA1c 7.4 % (H)", "Lipid profile", "ECG"],
    diagnosis: "Essential hypertension\nType 2 diabetes mellitus",
    advice: "Low salt diet\nWalk 30 minutes daily",
    adviceBn: "লবণ কম খাবেন\nনিয়মিত ৩০ মিনিট হাঁটবেন",
    followUp: "2027-01-15",
    chamber: chamber as unknown as Record<string, unknown>,
    doctor: doctor as unknown as Record<string, unknown>,
    queueRow: { serial: 2, vitals: { bp: "150/90", pulse: 84 } },
    rxMeta: { id: "RX-SAMPLE", verifyCode: "DEMO01", authoredOn: new Date().toISOString() },
    locale: "en",
  });
  return { ...data, patient: { ...data.patient, bloodGroup: "B+", dob: "1974-03-02" } };
}
