import assert from "node:assert/strict";
import test from "node:test";
import { applyScopeLocks, asScopeLocks, lockedSpecialtySection, readFeatureFlags } from "./feature-locks";

test("missing feature flags stay on", () => {
  const flags = readFeatureFlags({});
  assert.equal(flags.appointmentsEnabled, true);
  assert.equal(flags.whatsappEnabled, true);
  assert.equal(readFeatureFlags({ appointmentsEnabled: false }).appointmentsEnabled, false);
});

test("a clinic or doctor lock turns the feature off", () => {
  const locks = asScopeLocks({
    clinics: { "clinic-aaaa": { appointments: false, queue: true } },
    doctors: { "doctor-bbbb": { whatsapp: false } },
  });
  assert.deepEqual(locks.clinics["clinic-aaaa"], { appointments: false });
  const base = { ...readFeatureFlags({}), featureScopeLocks: locks };
  const clinic = applyScopeLocks(base, { id: "other", role: "ASSISTANT", clinicId: "clinic-aaaa" });
  assert.equal(clinic.appointmentsEnabled, false);
  assert.equal(clinic.queueEnabled, true);
  const doctor = applyScopeLocks(base, { id: "doctor-bbbb", role: "DOCTOR", clinicId: "clinic-cccc" });
  assert.equal(doctor.whatsappEnabled, false);
  assert.equal(doctor.appointmentsEnabled, true);
});

test("locked specialty writing is named", () => {
  const flags = readFeatureFlags({ eyeGlassEnabled: false, dietChartEnabled: false });
  assert.equal(lockedSpecialtySection({ specialty: { "eye-glass": { sphR: "-1" } } }, flags), "Eye glass");
  assert.equal(lockedSpecialtySection({ diet: [{ label: "Rice" }] }, flags), "Diet chart");
  assert.equal(lockedSpecialtySection({ physio: [{ label: "Walk" }] }, flags), "");
  assert.equal(
    lockedSpecialtySection({ cc: [{ teeth: ["UR6"] }] }, readFeatureFlags({ dentalChartEnabled: false })),
    "Dental chart",
  );
});
