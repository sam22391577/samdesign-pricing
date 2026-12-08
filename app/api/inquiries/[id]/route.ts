import { ensureInquirySchema, getD1 } from "../../../../db";
import { canManageInquiries, unauthorizedResponse } from "../access";

const allowedStatuses = new Set([
  "new",
  "negotiating",
  "confirmed",
  "production",
  "delivery",
  "completed",
  "paused",
  "lost",
  "archived",
  // Keep accepting legacy values while older records are being opened and normalized.
  "contacted",
  "quoted",
  "won",
]);
const allowedReplyStatuses = new Set(["needs_reply", "waiting_client", "client_replied", "scheduled", "paused", "completed"]);
const allowedPriorities = new Set(["high", "normal", "low"]);
const allowedPaymentStatuses = new Set(["unpaid", "deposit", "paid"]);
const allowedServiceDeliveryStatuses = new Set(["production", "waiting_reply", "delivered"]);

const inquirySelectSql = `SELECT
  id,
  submitted_at AS submittedAt,
  updated_at AS updatedAt,
  client_name AS clientName,
  company,
  email,
  contact,
  project_type AS projectType,
  services_json AS servicesJson,
  service_deliveries_json AS serviceDeliveriesJson,
  estimate_low AS estimateLow,
  estimate_high AS estimateHigh,
  budget,
  summary_json AS summaryJson,
  answers_json AS answersJson,
  status,
  reply_status AS replyStatus,
  priority,
  assignee,
  last_contact_at AS lastContactAt,
  next_follow_up_at AS nextFollowUpAt,
  delivery_due_date AS deliveryDueDate,
  payment_status AS paymentStatus,
  next_action AS nextAction,
  note,
  viewed_at AS viewedAt
  FROM inquiries
  WHERE id = ?`;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await canManageInquiries())) return unauthorizedResponse();

  try {
    const { id } = await context.params;
    await ensureInquirySchema();
    const inquiry = await getD1().prepare(inquirySelectSql).bind(id).first();
    if (!inquiry) return Response.json({ error: "找不到這筆回覆。" }, { status: 404 });
    return Response.json({ inquiry });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "無法讀取這筆回覆。" }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await canManageInquiries())) return unauthorizedResponse();

  try {
    const { id } = await context.params;
    const payload = (await request.json()) as {
      status?: string;
      replyStatus?: string;
      priority?: string;
      assignee?: string;
      lastContactAt?: string | null;
      nextFollowUpAt?: string | null;
      deliveryDueDate?: string | null;
      paymentStatus?: string;
      nextAction?: string;
      note?: string;
      estimateLow?: number;
      estimateHigh?: number;
      budget?: number | null;
      servicesJson?: string;
      serviceDeliveriesJson?: string;
      clientName?: string;
      contact?: string;
      markViewed?: boolean;
    };
    const updates: string[] = [];
    const values: unknown[] = [];

    if (payload.status !== undefined) {
      if (!allowedStatuses.has(payload.status)) return Response.json({ error: "無效的處理狀態。" }, { status: 400 });
      updates.push("status = ?");
      values.push(payload.status);
    }
    if (payload.replyStatus !== undefined) {
      if (!allowedReplyStatuses.has(payload.replyStatus)) return Response.json({ error: "無效的回覆狀態。" }, { status: 400 });
      updates.push("reply_status = ?");
      values.push(payload.replyStatus);
    }
    if (payload.priority !== undefined) {
      if (!allowedPriorities.has(payload.priority)) return Response.json({ error: "無效的優先層級。" }, { status: 400 });
      updates.push("priority = ?");
      values.push(payload.priority);
    }
    if (payload.assignee !== undefined) {
      updates.push("assignee = ?");
      values.push(payload.assignee.trim().slice(0, 80));
    }
    if (payload.lastContactAt !== undefined) {
      const lastContactAt = payload.lastContactAt ? new Date(payload.lastContactAt) : null;
      if (lastContactAt && Number.isNaN(lastContactAt.getTime())) return Response.json({ error: "最後聯絡時間格式不正確。" }, { status: 400 });
      updates.push("last_contact_at = ?");
      values.push(lastContactAt?.toISOString() ?? null);
    }
    if (payload.nextFollowUpAt !== undefined) {
      const nextFollowUpAt = payload.nextFollowUpAt ? new Date(payload.nextFollowUpAt) : null;
      if (nextFollowUpAt && Number.isNaN(nextFollowUpAt.getTime())) return Response.json({ error: "下次追蹤時間格式不正確。" }, { status: 400 });
      updates.push("next_follow_up_at = ?");
      values.push(nextFollowUpAt?.toISOString() ?? null);
    }
    if (payload.deliveryDueDate !== undefined) {
      const deliveryDueDate = payload.deliveryDueDate?.trim() || null;
      if (deliveryDueDate && !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDueDate)) return Response.json({ error: "最近交期格式不正確。" }, { status: 400 });
      updates.push("delivery_due_date = ?");
      values.push(deliveryDueDate);
    }
    if (payload.paymentStatus !== undefined) {
      if (!allowedPaymentStatuses.has(payload.paymentStatus)) return Response.json({ error: "收款狀態不正確。" }, { status: 400 });
      updates.push("payment_status = ?");
      values.push(payload.paymentStatus);
    }
    if (payload.nextAction !== undefined) {
      updates.push("next_action = ?");
      values.push(payload.nextAction.trim().slice(0, 180));
    }
    if (payload.note !== undefined) {
      updates.push("note = ?");
      values.push(payload.note.trim().slice(0, 4000));
    }
    if (payload.estimateLow !== undefined) {
      if (!Number.isFinite(payload.estimateLow) || payload.estimateLow < 0) return Response.json({ error: "網站初估最低金額格式不正確。" }, { status: 400 });
      updates.push("estimate_low = ?");
      values.push(Math.round(payload.estimateLow));
    }
    if (payload.estimateHigh !== undefined) {
      if (!Number.isFinite(payload.estimateHigh) || payload.estimateHigh < 0) return Response.json({ error: "網站初估最高金額格式不正確。" }, { status: 400 });
      updates.push("estimate_high = ?");
      values.push(Math.round(payload.estimateHigh));
    }
    if (payload.estimateLow !== undefined && payload.estimateHigh !== undefined && payload.estimateHigh < payload.estimateLow) {
      return Response.json({ error: "網站初估最高金額不可低於最低金額。" }, { status: 400 });
    }
    if (payload.budget !== undefined) {
      if (payload.budget !== null && (!Number.isFinite(payload.budget) || payload.budget < 0)) return Response.json({ error: "客戶預算格式不正確。" }, { status: 400 });
      updates.push("budget = ?");
      values.push(payload.budget === null ? null : Math.round(payload.budget));
    }
    if (payload.servicesJson !== undefined) {
      let parsedServices: unknown;
      try {
        parsedServices = JSON.parse(payload.servicesJson);
      } catch {
        return Response.json({ error: "服務項目格式不正確。" }, { status: 400 });
      }
      if (!Array.isArray(parsedServices)) return Response.json({ error: "服務項目格式不正確。" }, { status: 400 });
      const services = [...new Set(parsedServices
        .filter((service): service is string => typeof service === "string")
        .map((service) => service.trim().slice(0, 80))
        .filter(Boolean))]
        .slice(0, 30);
      if (services.length === 0) return Response.json({ error: "請至少選擇一個服務項目。" }, { status: 400 });
      updates.push("services_json = ?");
      values.push(JSON.stringify(services));
    }
    if (payload.serviceDeliveriesJson !== undefined) {
      let parsedDeliveries: unknown;
      try {
        parsedDeliveries = JSON.parse(payload.serviceDeliveriesJson);
      } catch {
        return Response.json({ error: "服務交付資料格式不正確。" }, { status: 400 });
      }
      if (!Array.isArray(parsedDeliveries)) return Response.json({ error: "服務交付資料格式不正確。" }, { status: 400 });
      const serviceNames = new Set<string>();
      const deliveries: Array<{ service: string; dueDate: string; status: string; price: number | null }> = [];
      for (const item of parsedDeliveries.slice(0, 30)) {
        if (!item || typeof item !== "object" || Array.isArray(item)) return Response.json({ error: "服務交付資料格式不正確。" }, { status: 400 });
        const candidate = item as { service?: unknown; dueDate?: unknown; status?: unknown; price?: unknown };
        const service = typeof candidate.service === "string" ? candidate.service.trim().slice(0, 80) : "";
        const dueDate = typeof candidate.dueDate === "string" ? candidate.dueDate.trim() : "";
        const status = typeof candidate.status === "string" ? candidate.status : "";
        const rawPrice = candidate.price === null || candidate.price === undefined || candidate.price === "" ? null : Number(candidate.price);
        if (!service || serviceNames.has(service)) return Response.json({ error: "服務項目不可空白或重複。" }, { status: 400 });
        if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return Response.json({ error: "交付日期格式不正確。" }, { status: 400 });
        if (!allowedServiceDeliveryStatuses.has(status)) return Response.json({ error: "交付狀態不正確。" }, { status: 400 });
        if (rawPrice !== null && (!Number.isFinite(rawPrice) || rawPrice < 0 || rawPrice > 99_999_999)) return Response.json({ error: "服務價格格式不正確。" }, { status: 400 });
        serviceNames.add(service);
        deliveries.push({ service, dueDate, status, price: rawPrice === null ? null : Math.round(rawPrice) });
      }
      if (deliveries.length === 0) return Response.json({ error: "請至少保留一個服務項目。" }, { status: 400 });
      const nextDeliveryDate = deliveries
        .filter((item) => item.status === "production" && item.dueDate)
        .map((item) => item.dueDate)
        .sort((left, right) => left.localeCompare(right))[0] ?? null;
      updates.push("service_deliveries_json = ?", "delivery_due_date = ?");
      values.push(JSON.stringify(deliveries), nextDeliveryDate);
    }
    if (payload.clientName !== undefined) {
      const clientName = payload.clientName.trim().slice(0, 80);
      if (!clientName) return Response.json({ error: "客戶名稱不可空白。" }, { status: 400 });
      updates.push("client_name = ?");
      values.push(clientName);
    }
    if (payload.contact !== undefined) {
      const contact = payload.contact.trim().slice(0, 180);
      if (!contact) return Response.json({ error: "聯絡方式不可空白。" }, { status: 400 });
      updates.push("contact = ?");
      values.push(contact);
    }
    if (payload.markViewed === true) {
      updates.push("viewed_at = COALESCE(viewed_at, ?)");
      values.push(new Date().toISOString());
    }
    if (updates.length === 0) return Response.json({ error: "沒有可更新的欄位。" }, { status: 400 });

    updates.push("updated_at = ?");
    values.push(new Date().toISOString(), id);
    await ensureInquirySchema();
    const result = await getD1().prepare(`UPDATE inquiries SET ${updates.join(", ")} WHERE id = ?`).bind(...values).run();
    if (!result.meta.changes) return Response.json({ error: "找不到這筆回覆。" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "更新失敗。" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await canManageInquiries())) return unauthorizedResponse();

  try {
    const { id } = await context.params;
    await ensureInquirySchema();
    const result = await getD1().prepare("DELETE FROM inquiries WHERE id = ?").bind(id).run();
    if (!result.meta.changes) return Response.json({ error: "找不到這筆回覆。" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "刪除失敗。" }, { status: 500 });
  }
}
