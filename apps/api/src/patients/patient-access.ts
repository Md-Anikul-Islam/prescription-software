import { Prisma, Role, User } from "@prisma/client";

/** Prisma filter: patients this caller may search, open, or prescribe for. Deleted patients are never among them. */
export function patientWhereFor(user: User): Prisma.PatientWhereInput {
  return { AND: [{ deletedAt: null }, patientAccess(user)] };
}

/** The same patients with the deleted ones, for a prescription written offline before the patient was deleted. */
export function patientAccess(user: User): Prisma.PatientWhereInput {
  if (user.role === Role.SUPER_ADMIN || (user.role === Role.ADMIN && !user.clinicId)) return {};

  if (user.role === Role.ADMIN && user.clinicId) {
    return {
      OR: [
        { ownerDoctor: { clinicId: user.clinicId } },
        { queueItems: { some: { chamber: { users: { some: { user: { clinicId: user.clinicId } } } } } } },
        { prescriptions: { some: { doctor: { clinicId: user.clinicId } } } },
      ],
    };
  }

  if (user.role === Role.DOCTOR) {
    const or: Prisma.PatientWhereInput[] = [
      { ownerDoctorId: user.id },
      { prescriptions: { some: { doctorId: user.id } } },
      { queueItems: { some: { chamber: { users: { some: { userId: user.id } } } } } },
    ];
    if (user.clinicId) {
      or.push({ ownerDoctor: { clinicId: user.clinicId } });
      or.push({
        queueItems: { some: { chamber: { users: { some: { user: { clinicId: user.clinicId } } } } } },
      });
    }
    return { OR: or };
  }

  if (user.role === Role.ASSISTANT) {
    const chambers = { users: { some: { userId: user.id } } };
    return {
      OR: [
        { queueItems: { some: { chamber: chambers } } },
        { ownerDoctor: { chambers: { some: { chamber: chambers } } } },
        { prescriptions: { some: { chamber: chambers } } },
      ],
    };
  }

  return { id: { in: [] } };
}
