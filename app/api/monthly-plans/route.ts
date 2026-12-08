import { cleanQuotas, cleanServiceDeliveries, cleanText, currentTaipeiMonth, d1, jsonError, requireMonthlyAdmin, validMonth } from "./utils";
import { ensureInquirySchema } from "../../../db";

type NewPlanPayload = {
  clientName?: string;
  company?: string;
  contact?: string;
  planName?: string;
  monthlyFee?: number;
  startMonth?: string;
  endMonth?: string | null;
  paymentDay?: number;
  quotas?: unknown;
};

type YearlyPlanRow = {
  planId: string;
  clientName: string;
  planName: string;
  startMonth: string;
  endMonth: string | null;
  cycleMonth: string | null;
  status: string;
  paymentStatus: string | null;
  dueDatesJson: string | null;
};

function parseServiceDeliveries(value: string | null) {
  try {
    const deliveries = cleanServiceDeliveries(JSON.parse(value || "{}"));
    return {
      dueDates: Object.fromEntries(Object.entries(deliveries).filter(([, item]) => item.dueDate).map(([service, item]) => [service, item.dueDate])),
      deliveryStatuses: Object.fromEntries(Object.entries(deliveries).map(([service, item]) => [service, item.status])),
      prices: Object.fromEntries(Object.entries(deliveries).filter(([, item]) => item.price !== null).map(([service, item]) => [service, item.price])),
    };
  } catch { return { dueDates: {}, deliveryStatuses: {}, prices: {} }; }
}

export async function GET(request: Request) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    await ensureInquirySchema();
    const requestedMonth = new URL(request.url).searchParams.get("month") || currentTaipeiMonth();
    if (!validMonth(requestedMonth)) return Response.json({ error: "月份格式不正確。" }, { status: 400 });
    const selectedYear = requestedMonth.slice(0, 4);
    const yearStart = `${selectedYear}-01`;
    const yearEnd = `${selectedYear}-12`;
    const database = d1();
    const active = await database.prepare(`SELECT id FROM monthly_plans
      WHERE start_month <= ? AND (end_month IS NULL OR end_month >= ?)`)
      .bind(requestedMonth, requestedMonth).all<{ id: string }>();
    if (active.results.length > 0) {
      await database.batch(active.results.map((plan: { id: string }) => database.prepare(`INSERT OR IGNORE INTO monthly_cycles
        (id, plan_id, month, quotas_json, due_dates_json, usage_json, payment_status, status, created_at, updated_at)
        SELECT ?, id, ?, quotas_json, '{}', '{}', 'unpaid', status, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        FROM monthly_plans WHERE id = ?`)
        .bind(`${plan.id}:${requestedMonth}`, requestedMonth, plan.id)));
    }
    const [plans, tasks, clients, yearlyPlans] = await Promise.all([
      database.prepare(`SELECT
        p.id, p.inquiry_id AS inquiryId, p.client_name AS clientName, p.company, p.contact,
        p.plan_name AS planName, p.monthly_fee AS monthlyFee, p.start_month AS startMonth,
        p.end_month AS endMonth, p.payment_day AS paymentDay,
        COALESCE(c.quotas_json, p.quotas_json) AS quotasJson,
        COALESCE(c.status, p.status) AS status, p.created_at AS createdAt, p.updated_at AS updatedAt,
        p.viewed_at AS viewedAt,
        c.due_dates_json AS dueDatesJson, c.usage_json AS usageJson,
        c.payment_status AS paymentStatus, c.paid_at AS paidAt
        FROM monthly_plans p
        LEFT JOIN monthly_cycles c ON c.plan_id = p.id AND c.month = ?
        WHERE p.start_month <= ? AND (p.end_month IS NULL OR p.end_month >= ?)
        ORDER BY p.client_name`)
        .bind(requestedMonth, requestedMonth, requestedMonth).all(),
      database.prepare(`SELECT id, plan_id AS planId, cycle_month AS cycleMonth, title, service,
        due_date AS dueDate, status, created_at AS createdAt, updated_at AS updatedAt
        FROM monthly_tasks WHERE cycle_month = ?
        ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'waiting_client' THEN 2 ELSE 3 END,
        CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date, created_at`).bind(requestedMonth).all(),
      database.prepare(`SELECT id, client_name AS clientName, company, email, contact
        FROM inquiries ORDER BY client_name, submitted_at DESC LIMIT 500`).all(),
      database.prepare(`SELECT
        p.id AS planId, p.client_name AS clientName, p.plan_name AS planName,
        p.start_month AS startMonth, p.end_month AS endMonth, c.month AS cycleMonth,
        COALESCE(c.status, p.status) AS status,
        c.payment_status AS paymentStatus, c.due_dates_json AS dueDatesJson
        FROM monthly_plans p
        LEFT JOIN monthly_cycles c ON c.plan_id = p.id
          AND c.month BETWEEN ? AND ?
          AND c.month >= p.start_month
          AND (p.end_month IS NULL OR c.month <= p.end_month)
        WHERE p.start_month <= ? AND (p.end_month IS NULL OR p.end_month >= ?)`)
        .bind(yearStart, yearEnd, yearEnd, yearStart).all<YearlyPlanRow>(),
    ]);
    const yearlyCounts = { newCount: 0, activeCount: 0, pausedCount: 0, endedCount: 0, unpaidCount: 0 };
    yearlyPlans.results.forEach((row) => {
      if (!row.cycleMonth) return;
      if (row.status === "new") yearlyCounts.newCount += 1;
      if (row.status === "active") yearlyCounts.activeCount += 1;
      if (row.status === "paused") yearlyCounts.pausedCount += 1;
      if (row.status === "ended") yearlyCounts.endedCount += 1;
      if (row.paymentStatus !== "paid" && row.status !== "ended") yearlyCounts.unpaidCount += 1;
    });
    return Response.json({
      month: requestedMonth,
      plans: plans.results,
      tasks: tasks.results,
      clients: clients.results,
      yearlySummary: {
        year: selectedYear,
        ...yearlyCounts,
      },
      yearlyRecords: yearlyPlans.results.map((row) => ({
        planId: row.planId,
        clientName: row.clientName,
        planName: row.planName,
        startMonth: row.startMonth,
        endMonth: row.endMonth,
        month: row.cycleMonth,
        status: row.status,
        paymentStatus: row.paymentStatus,
        ...parseServiceDeliveries(row.dueDatesJson),
      })),
    });
  } catch (error) {
    return jsonError(error, "無法讀取月方案。");
  }
}

export async function POST(request: Request) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    await ensureInquirySchema();
    const payload = await request.json() as NewPlanPayload;
    const clientName = cleanText(payload.clientName, 80);
    const company = cleanText(payload.company, 120);
    const contact = cleanText(payload.contact, 180);
    const planName = cleanText(payload.planName, 100);
    const startMonth = cleanText(payload.startMonth, 7);
    const endMonth = payload.endMonth ? cleanText(payload.endMonth, 7) : null;
    const monthlyFee = Math.round(Number(payload.monthlyFee));
    const paymentDay = Math.round(Number(payload.paymentDay));
    const quotas = cleanQuotas(payload.quotas);
    if (!clientName || !planName || !validMonth(startMonth)) return Response.json({ error: "請填寫客戶名稱、方案名稱與開始月份。" }, { status: 400 });
    if (endMonth && (!validMonth(endMonth) || endMonth < startMonth)) return Response.json({ error: "結束月份不可早於開始月份。" }, { status: 400 });
    if (!Number.isFinite(monthlyFee) || monthlyFee < 0) return Response.json({ error: "月費格式不正確。" }, { status: 400 });
    if (!Number.isFinite(paymentDay) || paymentDay < 1 || paymentDay > 28) return Response.json({ error: "收款日請選擇 1 至 28 日。" }, { status: 400 });
    const database = d1();
    const id = `MP-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    await database.batch([
      database.prepare(`INSERT INTO monthly_plans
        (id, inquiry_id, client_name, company, contact, plan_name, monthly_fee, start_month, end_month,
         payment_day, quotas_json, status, created_at, updated_at, viewed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?)`)
        .bind(id, null, clientName, company, contact, planName, monthlyFee, startMonth, endMonth, paymentDay, JSON.stringify(quotas), now, now, now),
      database.prepare(`INSERT INTO monthly_cycles
        (id, plan_id, month, quotas_json, due_dates_json, usage_json, payment_status, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, '{}', '{}', 'unpaid', 'new', ?, ?)`)
        .bind(`${id}:${startMonth}`, id, startMonth, JSON.stringify(quotas), now, now),
    ]);
    return Response.json({ plan: { id } }, { status: 201 });
  } catch (error) {
    return jsonError(error, "新增月方案失敗。");
  }
}
