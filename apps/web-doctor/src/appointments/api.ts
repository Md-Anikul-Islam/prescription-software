import { request } from "../api/client";
import type { Appointment } from "../api/types";
import type { VisitType } from "../queue/types";

export type Booking = { date: string; time: string; visitType?: VisitType; note: string };

export const bookAppointment = (chamberId: string, patientId: string, b: Booking) =>
  request<Appointment>("/appointments", { method: "POST", body: JSON.stringify({ chamberId, patientId, ...b }) });

export const changeAppointment = (id: string, b: Partial<Booking> & { status?: "booked" | "cancelled" }) =>
  request<Appointment>(`/appointments/${id}`, { method: "PATCH", body: JSON.stringify(b) });
