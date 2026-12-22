import { request } from "../api/client";

export type AccountsManager = "DOCTOR" | "ASSISTANT";

export type VisitFeeReceipt = {
  id: string;
  invoiceNo: string;
  doctorId: string;
  chamberId: string;
  patientId: string;
  queueItemId: string | null;
  visitDate: string;
  feeBdt: number;
  tenderedBdt: number;
  changeBdt: number;
  method: string;
  note: string | null;
  status: "ISSUED" | "VOID";
  voidReason: string | null;
  paidAt: string;
  serial: number | null;
  patient: { id: string; name: string; phone?: string | null };
  chamber: { id: string; name: string; address?: string | null; phone?: string | null };
  doctor: { id: string; fullName: string; bmdcNumber?: string | null; specialty?: string | null };
  collectedBy: { id: string; fullName: string; role: string };
};

export type DeskQueueRow = {
  queueItemId: string;
  serial: number;
  status: string;
  feeBdt: number;
  paid: boolean;
  receiptId: string | null;
  invoiceNo: string | null;
  patient: { id: string; name: string; phone?: string | null };
};

export type DeskSnapshot = {
  day: string;
  chamber: { id: string; name: string; feeBdt: number | null };
  doctorId: string;
  manager: AccountsManager;
  canCollect: boolean;
  dayClosed: boolean;
  dayClose: {
    id: string;
    receiptCount: number;
    feeTotalBdt: number;
    tenderedTotalBdt: number;
    changeTotalBdt: number;
    closedAt: string;
    note: string | null;
  } | null;
  totals: { receiptCount: number; feeTotalBdt: number; tenderedTotalBdt: number; changeTotalBdt: number };
  queue: DeskQueueRow[];
  receipts: VisitFeeReceipt[];
};

export type IncomeSnapshot = {
  period: "day" | "week" | "month" | "year";
  on: string;
  from: string;
  to: string;
  receiptCount: number;
  feeTotalBdt: number;
  tenderedTotalBdt: number;
  changeTotalBdt: number;
  closedDays: number;
  byChamber: Array<{ chamberId: string; chamberName: string; receiptCount: number; feeTotalBdt: number }>;
  byDay: Array<{ day: string; receiptCount: number; feeTotalBdt: number }>;
};

const post = (body: unknown, method = "POST"): RequestInit => ({ method, body: JSON.stringify(body) });

export const getAccountsSettings = () => request<{ doctorId: string; manager: AccountsManager }>("/visit-fees/settings");

export const saveAccountsSettings = (manager: AccountsManager) =>
  request<{ doctorId: string; manager: AccountsManager }>("/visit-fees/settings", post({ manager }, "PUT"));

export const getDesk = (chamberId: string, day?: string) => {
  const q = new URLSearchParams({ chamberId });
  if (day) q.set("day", day);
  return request<DeskSnapshot>(`/visit-fees/desk?${q}`);
};

export const collectFee = (body: {
  chamberId: string;
  queueItemId: string;
  feeBdt: number;
  tenderedBdt: number;
  note?: string;
}) => request<VisitFeeReceipt>("/visit-fees/collect", post(body));

export const listReceipts = (from: string, to: string, chamberId?: string) => {
  const q = new URLSearchParams({ from, to, status: "ALL" });
  if (chamberId) q.set("chamberId", chamberId);
  return request<{ from: string; to: string; items: VisitFeeReceipt[]; truncated?: boolean }>(`/visit-fees/receipts?${q}`);
};

export const voidReceipt = (id: string, reason?: string) =>
  request<VisitFeeReceipt>(`/visit-fees/receipts/${id}/void`, post({ reason }));

export const closeDay = (chamberId: string, day?: string, note?: string) =>
  request("/visit-fees/day-close", post({ chamberId, day, note }));

export const reopenDay = (chamberId: string, day?: string) =>
  request("/visit-fees/day-close/reopen", post({ chamberId, day }));

export const listDayCloses = (from: string, to: string, chamberId?: string) => {
  const q = new URLSearchParams({ from, to });
  if (chamberId) q.set("chamberId", chamberId);
  return request<{ items: Array<{
    id: string;
    chamberName: string;
    visitDate: string;
    receiptCount: number;
    feeTotalBdt: number;
    tenderedTotalBdt: number;
    changeTotalBdt: number;
    closedAt: string;
  }> }>(`/visit-fees/day-closes?${q}`);
};

export const getIncome = (period: IncomeSnapshot["period"], on: string, chamberId?: string) => {
  const q = new URLSearchParams({ period, on });
  if (chamberId) q.set("chamberId", chamberId);
  return request<IncomeSnapshot>(`/visit-fees/income?${q}`);
};
