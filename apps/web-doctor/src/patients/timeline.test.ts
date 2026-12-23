import assert from "node:assert/strict";
import { test } from "node:test";
import type { PatientChart } from "../api/client";
import { dayOf, followUpState, labRows, lastVitals, nextFollowUp, splitList, timeline } from "./timeline.ts";

const rx = (id: string, at: string, content?: Record<string, unknown>) => ({ id, authoredOn: at, content, lines: [] });
const visit = (id: string, at: string, vitals: Record<string, unknown> | null = null) => ({ id, at, vitals, serial: 1, status: "done", feeBdt: null, chamber: null });
const fu = (date: string, status: string, prescriptionId = "a") => ({ id: date, date, fromDay: "2026-12-01", status, prescriptionId, chamber: null });
const chart = (over: object): PatientChart =>
  ({ patient: {}, registeredAt: "", prescriptions: [], visits: [], labs: [], followUps: [], ...over }) as unknown as PatientChart;

test("groups by day, newest first, and filters", () => {
  const c = chart({
    registeredAt: "2026-11-01T10:00:00",
    prescriptions: [rx("a", "2026-12-10T11:00:00"), rx("b", "2026-12-01T11:00:00")],
    visits: [visit("v", "2026-12-10T10:00:00")],
    followUps: [fu("2026-12-20", "booked")],
  });
  const all = timeline(c);
  assert.deepEqual(all.map((d) => [d.day, d.entries.map((e) => e.id)]), [
    ["2026-12-10", ["a", "v"]],
    ["2026-12-01", ["b"]],
    ["2026-11-01", ["registered"]],
  ]);
  const first = all[0].entries[0];
  assert.equal(first.kind === "rx" && first.followUp?.date, "2026-12-20");
  assert.deepEqual(timeline(c, "visit").flatMap((d) => d.entries.map((e) => e.id)), ["v"]);
});

test("lab results include reports written in prescriptions, not advised tests", () => {
  const rows = labRows(
    chart({
      labs: [{ id: "l", observedAt: "2026-12-01T08:00:00", name: "HbA1c", value: "7.8", unit: "%", flag: "H", notes: null }],
      prescriptions: [
        rx("a", "2026-12-10T11:00:00", {
          inv: [
            { mode: "report", label: "Creatinine", value: "1.1", date: "2026-12-09", flag: "N" },
            { mode: "advised", label: "CBC" },
          ],
        }),
      ],
    }),
  );
  assert.deepEqual(rows.map((r) => [r.name, r.flag, dayOf(r.at), r.fromPrescription]), [
    ["Creatinine", "", "2026-12-09", true],
    ["HbA1c", "high", "2026-12-01", false],
  ]);
});

test("last vitals come from the newest source that has any, in its own units", () => {
  const got = lastVitals(
    chart({
      visits: [visit("v", "2026-12-10T10:00:00", { bp: "120/80", tempC: 36.8 }), visit("w", "2026-12-12T10:00:00")],
      prescriptions: [rx("a", "2026-12-01T10:00:00", { oe: { vitals: { temp: "98.6" } } })],
    }),
  );
  assert.equal(got?.at, "2026-12-10T10:00:00");
  assert.deepEqual(got?.rows.map((r) => r.value), ["120/80 mmHg", "36.8 °C"]);
  assert.equal(lastVitals(chart({})), null);
});

test("follow-ups", () => {
  const list = [fu("2026-12-30", "booked"), fu("2026-12-21", "booked"), fu("2026-12-20", "cancelled"), fu("2026-12-01", "booked")];
  assert.equal(nextFollowUp(list, "2026-12-19")?.date, "2026-12-21");
  assert.deepEqual(followUpState(list[3], "2026-12-19"), { text: "not seen since", late: true });
  assert.equal(followUpState(list[0], "2026-12-19").text, "booked");
});

test("follow-ups with the appointment statuses", () => {
  const list = [fu("2026-12-30", "confirmed"), fu("2026-12-21", "completed"), fu("2026-12-25", "arrived"), fu("2026-12-10", "no_show")];
  assert.equal(nextFollowUp(list, "2026-12-19")?.date, "2026-12-25");
  assert.equal(followUpState(list[1], "2026-12-22").text, "seen again");
  assert.deepEqual(followUpState(list[3], "2026-12-19"), { text: "not seen since", late: true });
  assert.equal(followUpState(list[0], "2026-12-19").text, "booked");
});

test("splitList", () => assert.deepEqual(splitList("Penicillin, , penicillin\nSulfa "), ["Penicillin", "Sulfa"]));
