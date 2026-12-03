import { getD1 } from "../../../db";
import { canManageInquiries, unauthorizedResponse } from "../inquiries/access";

export const planStatuses = new Set(["new", "active", "paused", "ended"]);
export const taskStatuses = new Set(["pending", "in_progress", "waiting_client", "completed"]);
export const paymentStatuses = new Set(["unpaid", "deposit", "paid"]);

export async function requireMonthlyAdmin() {
  return (await canManageInquiries()) ? null : unauthorizedResponse();
}

export function cleanText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function validMonth(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])-([012]\d|3[01])$/.test(value);
}

export function currentTaipeiMonth() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

export function cleanQuotas(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value as Record<string, unknown>)
    .slice(0, 30)
    .map(([key, raw]) => [cleanText(key, 80), Math.min(999, Math.max(0, Math.round(Number(raw))))] as const)
    .filter(([key, amount]) => key && Number.isFinite(amount));
  return Object.fromEntries(entries);
}

export function cleanDueDates(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value as Record<string, unknown>)
    .slice(0, 30)
    .map(([key, raw]) => [cleanText(key, 80), cleanText(raw, 10)] as const)
    .filter(([key, date]) => key && (!date || validDate(date)));
  return Object.fromEntries(entries);
}

export function jsonError(error: unknown, fallback: string) {
  return Response.json({ error: error instanceof Error ? error.message : fallback }, { status: 500 });
}

export function d1() {
  return getD1();
}
