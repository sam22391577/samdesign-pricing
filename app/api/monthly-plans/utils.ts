import { getD1 } from "../../../db";
import { canManageInquiries, unauthorizedResponse } from "../inquiries/access";

export const planStatuses = new Set(["new", "active", "paused", "ended"]);
export const taskStatuses = new Set(["pending", "in_progress", "waiting_client", "completed"]);
export const paymentStatuses = new Set(["unpaid", "deposit", "paid"]);
export const deliveryStatuses = new Set(["production", "waiting_reply", "delivered"]);

export type MonthlyServiceDelivery = {
  dueDate: string;
  status: "production" | "waiting_reply" | "delivered";
  price: number | null;
};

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

export function cleanServiceDeliveries(value: unknown): Record<string, MonthlyServiceDelivery> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value as Record<string, unknown>).slice(0, 30).flatMap(([key, raw]) => {
    const service = cleanText(key, 80);
    if (!service) return [];
    if (typeof raw === "string") {
      const dueDate = cleanText(raw, 10);
      return !dueDate || validDate(dueDate) ? [[service, { dueDate, status: "production" as const, price: null }] as const] : [];
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const item = raw as { dueDate?: unknown; status?: unknown; price?: unknown };
    const dueDate = cleanText(item.dueDate, 10);
    const status = typeof item.status === "string" && deliveryStatuses.has(item.status) ? item.status as MonthlyServiceDelivery["status"] : "production";
    const numericPrice = item.price === null || item.price === undefined || item.price === "" ? null : Number(item.price);
    const price = numericPrice !== null && Number.isFinite(numericPrice) && numericPrice >= 0
      ? Math.min(99_999_999, Math.round(numericPrice))
      : null;
    return !dueDate || validDate(dueDate) ? [[service, { dueDate, status, price }] as const] : [];
  });
  return Object.fromEntries(entries);
}

export function jsonError(error: unknown, fallback: string) {
  return Response.json({ error: error instanceof Error ? error.message : fallback }, { status: 500 });
}

export function d1() {
  return getD1();
}
