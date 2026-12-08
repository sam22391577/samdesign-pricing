import { ensureInquirySchema, getD1 } from "../../../db";
import { scheduleInquiryNotification } from "../../inquiry-notifications";
import { canManageInquiries, unauthorizedResponse } from "./access";

type NewInquiryPayload = {
  source?: "admin";
  clientName?: string;
  company?: string;
  email?: string;
  contact?: string;
  projectType?: string;
  services?: unknown;
  estimateLow?: number;
  estimateHigh?: number;
  budget?: number;
  summary?: unknown;
  answers?: unknown;
  monthlyPlan?: unknown;
  website?: string;
};

const publicFormOrigins = new Set([
  "https://sam22391577.github.io",
]);

function publicFormCorsHeaders(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !publicFormOrigins.has(origin)) return new Headers();
  return new Headers({
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
    "vary": "Origin",
  });
}

function publicFormJson(request: Request, data: unknown, init?: ResponseInit) {
  const response = Response.json(data, init);
  publicFormCorsHeaders(request).forEach((value, key) => response.headers.set(key, value));
  return response;
}

function cleanText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function cleanStringArray(value: unknown, limit = 40) {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").slice(0, limit).map((item) => item.slice(0, 500));
}

function cleanMonthlyQuotas(value: unknown, fallbackServices: string[]) {
  const quotas: Record<string, number> = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    Object.entries(value as Record<string, unknown>).slice(0, 30).forEach(([rawService, rawAmount]) => {
      const service = cleanText(rawService, 100);
      const amount = Math.round(Number(rawAmount));
      if (service && Number.isFinite(amount) && amount > 0) quotas[service] = Math.min(999, amount);
    });
  }
  if (Object.keys(quotas).length > 0) return quotas;
  return Object.fromEntries(fallbackServices.slice(0, 30).map((service) => [service, 1]));
}

function currentTaipeiMonth() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

function formatInquiryId() {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date()).replaceAll("-", "");
  return `SQ-${date}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`;
}

export async function GET() {
  if (!(await canManageInquiries())) return unauthorizedResponse();
  try {
    await ensureInquirySchema();
    const database = getD1();
    const currentMonth = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
    }).format(new Date());
    const [result, monthlyPlans, monthlyTasks] = await Promise.all([
      database.prepare(`SELECT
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
      WHERE COALESCE(project_type, '') NOT IN ('月方案', 'monthly')
      ORDER BY submitted_at DESC
      LIMIT 250`).all(),
      database.prepare(`SELECT
        p.id, p.client_name AS clientName, p.company, p.contact,
        p.plan_name AS planName, p.monthly_fee AS monthlyFee,
        p.start_month AS startMonth, p.end_month AS endMonth, COALESCE(c.status, p.status) AS status,
        p.created_at AS createdAt, p.viewed_at AS viewedAt,
        c.payment_status AS paymentStatus
        FROM monthly_plans p
        LEFT JOIN monthly_cycles c ON c.plan_id = p.id AND c.month = ?
        ORDER BY CASE COALESCE(c.status, p.status) WHEN 'new' THEN 0 WHEN 'active' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, p.client_name`)
        .bind(currentMonth).all(),
      database.prepare(`SELECT id, plan_id AS planId, title, service,
        due_date AS dueDate, status
        FROM monthly_tasks
        WHERE cycle_month = ?
        ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date, created_at`)
        .bind(currentMonth).all(),
    ]);
    return Response.json({
      inquiries: result.results,
      monthlyPlans: monthlyPlans.results,
      monthlyTasks: monthlyTasks.results,
      monthlyPeriod: currentMonth,
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "無法讀取問卷回覆。" }, { status: 500 });
  }
}

export async function OPTIONS(request: Request) {
  const headers = publicFormCorsHeaders(request);
  if (!headers.has("access-control-allow-origin")) {
    return new Response(null, { status: 403 });
  }
  return new Response(null, { status: 204, headers });
}

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as NewInquiryPayload;
    if (payload.website) return publicFormJson(request, { ok: true }, { status: 201 });
    const isManualEntry = payload.source === "admin";
    if (isManualEntry && !(await canManageInquiries())) return unauthorizedResponse();

    const clientName = cleanText(payload.clientName, 80);
    const company = cleanText(payload.company, 120);
    const email = cleanText(payload.email, 180).toLowerCase();
    const contact = cleanText(payload.contact, 180);
    const projectType = cleanText(payload.projectType, 40) || (isManualEntry ? "尚未確認" : "");
    const services = cleanStringArray(payload.services, 20);
    const normalizedServices = services.length > 0 ? services : isManualEntry ? ["需求待確認"] : [];
    const summary = cleanStringArray(payload.summary, 80);
    const normalizedSummary = summary.length > 0 ? summary : isManualEntry ? ["初步需求：尚未確認"] : [];
    const estimateLow = Number.isFinite(payload.estimateLow) ? Math.max(0, Math.round(payload.estimateLow ?? 0)) : 0;
    const estimateHigh = Number.isFinite(payload.estimateHigh) ? Math.max(0, Math.round(payload.estimateHigh ?? 0)) : 0;
    const budget = Number.isFinite(payload.budget) ? Math.max(0, Math.round(payload.budget ?? 0)) : null;

    if (!clientName || !contact || !projectType || normalizedServices.length === 0) {
      const error = isManualEntry ? "請填寫客戶名稱與聯絡方式。" : "請填寫姓名與聯絡方式，並完成需求試算。";
      return publicFormJson(request, { error }, { status: 400 });
    }

    const id = formatInquiryId();
    const submittedAt = new Date().toISOString();
    await ensureInquirySchema();
    const database = getD1();
    const statements = [database.prepare(`INSERT INTO inquiries (
      id, submitted_at, updated_at, client_name, company, email, contact,
      project_type, services_json, service_deliveries_json, estimate_low, estimate_high, budget,
      summary_json, answers_json, status, priority, assignee, next_follow_up_at, next_action, note
      , viewed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 'normal', 'Sam', ?, ?, '', ?)`)
      .bind(
        id,
        submittedAt,
        submittedAt,
        clientName,
        company,
        email,
        contact,
        projectType,
        JSON.stringify(normalizedServices),
        JSON.stringify(normalizedServices.map((service) => ({ service, dueDate: "", status: "production", price: null }))),
        estimateLow,
        estimateHigh,
        budget,
        JSON.stringify(normalizedSummary),
        JSON.stringify(payload.answers ?? {}),
        null,
        isManualEntry ? "聯絡客戶確認需求" : "",
        isManualEntry ? submittedAt : null,
      )];

    let monthlyPlanId: string | null = null;
    if (!isManualEntry && projectType === "月方案") {
      const rawMonthlyPlan = payload.monthlyPlan && typeof payload.monthlyPlan === "object" && !Array.isArray(payload.monthlyPlan)
        ? payload.monthlyPlan as Record<string, unknown>
        : {};
      const requestedStartMonth = cleanText(rawMonthlyPlan.startMonth, 7);
      const startMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedStartMonth) ? requestedStartMonth : currentTaipeiMonth();
      const planName = cleanText(rawMonthlyPlan.planName, 100) || "月方案需求";
      const requestedMonthlyFee = Math.round(Number(rawMonthlyPlan.monthlyFee));
      const monthlyFee = Number.isFinite(requestedMonthlyFee) && requestedMonthlyFee >= 0 ? requestedMonthlyFee : estimateLow;
      const quotas = cleanMonthlyQuotas(rawMonthlyPlan.quotas, normalizedServices);
      monthlyPlanId = `MP-${crypto.randomUUID()}`;
      statements.push(
        database.prepare(`INSERT INTO monthly_plans
          (id, inquiry_id, client_name, company, contact, plan_name, monthly_fee, start_month, end_month,
           payment_day, quotas_json, status, created_at, updated_at, viewed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 5, ?, 'new', ?, ?, NULL)`)
          .bind(monthlyPlanId, id, clientName, company, contact, planName, monthlyFee, startMonth, JSON.stringify(quotas), submittedAt, submittedAt),
        database.prepare(`INSERT INTO monthly_cycles
          (id, plan_id, month, quotas_json, due_dates_json, usage_json, payment_status, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, '{}', '{}', 'unpaid', 'new', ?, ?)`)
          .bind(`${monthlyPlanId}:${startMonth}`, monthlyPlanId, startMonth, JSON.stringify(quotas), submittedAt, submittedAt),
      );
    }

    await database.batch(statements);

    if (!isManualEntry) {
      scheduleInquiryNotification({
        id,
        submittedAt,
        clientName,
        company,
        projectType,
        services: normalizedServices,
        estimateLow,
        estimateHigh,
        adminUrl: `${new URL(request.url).origin}/admin/inquiries/${encodeURIComponent(id)}`,
      });
    }

    const inquiry = isManualEntry ? {
      id,
      submittedAt,
      updatedAt: submittedAt,
      clientName,
      company,
      email,
      contact,
      projectType,
      servicesJson: JSON.stringify(normalizedServices),
      serviceDeliveriesJson: JSON.stringify(normalizedServices.map((service) => ({ service, dueDate: "", status: "production", price: null }))),
      estimateLow,
      estimateHigh,
      budget,
      summaryJson: JSON.stringify(normalizedSummary),
      status: "new",
      replyStatus: "needs_reply",
      priority: "normal",
      assignee: "Sam",
      lastContactAt: null,
      nextFollowUpAt: null,
      deliveryDueDate: null,
      paymentStatus: "unpaid",
      nextAction: "聯絡客戶確認需求",
      note: "",
      viewedAt: submittedAt,
    } : { id, submittedAt, monthlyPlanId };
    return publicFormJson(request, { inquiry }, { status: 201 });
  } catch (error) {
    return publicFormJson(request, { error: error instanceof Error ? error.message : "送出失敗，請稍後再試。" }, { status: 500 });
  }
}
