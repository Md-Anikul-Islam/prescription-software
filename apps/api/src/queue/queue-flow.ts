import type { Prisma } from "@prisma/client";
import { asDate, clinicDay } from "../appointments/follow-up";
import { normalizeSetup, pauseActive, QUEUE_ORDER } from "./queue-rules";

type Tx = Prisma.TransactionClient;
type Day = { chamberId: string; visitDate: Date };

/** One queue change at a time per chamber, so two people calling together never skip a patient. */
export async function lockQueue(tx: Tx, chamberId: string) {
  await tx.$queryRaw`SELECT id FROM chambers WHERE id = ${chamberId} FOR UPDATE`;
}

/** A position ahead of everyone waiting. */
export async function frontPosition(tx: Tx, day: Day): Promise<number> {
  const first = await tx.queueItem.findFirst({ where: { ...day, status: "waiting" }, orderBy: QUEUE_ORDER });
  return (first?.position ?? 1) - 1;
}

export const called = () => ({ status: "current", calledAt: new Date(), callCount: { increment: 1 } });

/**
 * The patient is in the room: today's confirmed appointment here (or a
 * chamberless booking by a doctor of this chamber) reads "room in".
 */
export async function markRoomIn(tx: Tx, chamberId: string, patientId: string) {
  await tx.appointment.updateMany({
    where: {
      patientId,
      status: "confirmed",
      date: asDate(clinicDay(new Date())),
      OR: [{ chamberId }, { chamberId: null, doctor: { chambers: { some: { chamberId } } } }],
    },
    data: { status: "room_in" },
  });
}

/**
 * The patient left the room: back to waiting or not here (`confirmed`), or
 * seen (`completed`). Signing the prescription settles it again later.
 */
export async function markLeftRoom(tx: Tx, chamberId: string, patientIds: string[], to: "confirmed" | "completed") {
  if (!patientIds.length) return;
  await tx.appointment.updateMany({
    where: {
      patientId: { in: patientIds },
      status: "room_in",
      date: asDate(clinicDay(new Date())),
      OR: [{ chamberId }, { chamberId: null, doctor: { chambers: { some: { chamberId } } } }],
    },
    data: { status: to },
  });
}

/**
 * After a visit is finished: calls the next patient when the chamber's setup
 * asks for it and nobody is in the room. Otherwise the doctor calls.
 */
export async function callNextIfAutomatic(tx: Tx, day: Day) {
  const setup = await tx.queueSetup.findUnique({ where: { chamberId: day.chamberId }, select: { config: true } });
  if (!normalizeSetup(setup?.config).autoCall) return;
  // An announcement is pausing visits.
  if (pauseActive(await tx.queuePause.findUnique({ where: { chamberId: day.chamberId } }))) return;
  if (await tx.queueItem.findFirst({ where: { ...day, status: "current" }, select: { id: true } })) return;
  const next = await tx.queueItem.findFirst({ where: { ...day, status: "waiting" }, orderBy: QUEUE_ORDER });
  if (next) {
    await tx.queueItem.update({ where: { id: next.id }, data: called() });
    await markRoomIn(tx, day.chamberId, next.patientId);
  }
}
