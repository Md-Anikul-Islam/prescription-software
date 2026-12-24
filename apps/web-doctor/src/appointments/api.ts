import { request } from "../api/client";
import type { Appointment, AppointmentStatus } from "../api/types";
import type { VisitType } from "../queue/types";

export type Booking = { date: string; time: string; visitType?: VisitType; feeBdt?: number; discountBdt?: number; note: string };

export const bookAppointment = (chamberId: string, patientId: string, b: Booking) =>
  request<Appointment>("/appointments", { method: "POST", body: JSON.stringify({ chamberId, patientId, ...b }) });

export const changeAppointment = (id: string, b: Partial<Booking> & { status?: AppointmentStatus; chamberId?: string }) =>
  request<Appointment>(`/appointments/${id}`, { method: "PATCH", body: JSON.stringify(b) });
