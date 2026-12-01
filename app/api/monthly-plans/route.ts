import { cleanQuotas, cleanText, currentTaipeiMonth, d1, jsonError, requireMonthlyAdmin, validMonth } from "./utils";

type NewPlanPayload = {
  inquiryId?: string;
  planName?: string;
  monthlyFee?: number;
  startMonth?: string;
  endMonth?: string | null;
  paymentDay?: number;
  quotas?: unknown;
};

export async function GET(request: Request) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    const requestedMonth = new URL(request.url).searchParams.get("month") || currentTaipeiMonth();
    if (!validMonth(requestedMonth)) return Response.json({ error: "月份格式不正確。" }, { status: 400 });
    const database = d1();
    const active = await database.prepare(`SELECT id FROM monthly_plans
      WHERE status = 'active' AND start_month <= ? AND (end_month IS NULL OR end_month >= ?)`)
      .bind(requestedMonth, requestedMonth).all<{ id: string }>();
    if (active.results.length > 0) {
      await database.batch(active.results.map((plan: { id: string }) => database.prepare(`INSERT OR IGNORE INTO monthly_cycles
        (id, plan_id, month, usage_json, payment_status, created_at, updated_at)
        VALUES (?, ?, ?, '{}', 'unpaid', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
        .bind(`${plan.id}:${requestedMonth}`, plan.id, requestedMonth)));
    }
    const [plans, tasks, clients] = await Promise.all([
      database.prepare(`SELECT
        p.id, p.inquiry_id AS inquiryId, p.client_name AS clientName, p.company, p.contact,
        p.plan_name AS planName, p.monthly_fee AS monthlyFee, p.start_month AS startMonth,
        p.end_month AS endMonth, p.payment_day AS paymentDay, p.quotas_json AS quotasJson,
        p.status, p.created_at AS createdAt, p.updated_at AS updatedAt,
        c.usage_json AS usageJson, c.payment_status AS paymentStatus, c.paid_at AS paidAt
        FROM monthly_plans p
        LEFT JOIN monthly_cycles c ON c.plan_id = p.id AND c.month = ?
        WHERE p.start_month <= ? AND (p.end_month IS NULL OR p.end_month >= ? OR c.id IS NOT NULL)
        ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, p.client_name`)
        .bind(requestedMonth, requestedMonth, requestedMonth).all(),
      database.prepare(`SELECT id, plan_id AS planId, cycle_month AS cycleMonth, title, service,
        due_date AS dueDate, status, created_at AS createdAt, updated_at AS updatedAt
        FROM monthly_tasks WHERE cycle_month = ?
        ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'waiting_client' THEN 2 ELSE 3 END,
        CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date, created_at`).bind(requestedMonth).all(),
      database.prepare(`SELECT id, client_name AS clientName, company, email, contact
        FROM inquiries ORDER BY client_name, submitted_at DESC LIMIT 500`).all(),
    ]);
    return Response.json({ month: requestedMonth, plans: plans.results, tasks: tasks.results, clients: clients.results });
  } catch (error) {
    return jsonError(error, "無法讀取月方案。");
  }
}

export async function POST(request: Request) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    const payload = await request.json() as NewPlanPayload;
    const inquiryId = cleanText(payload.inquiryId, 120);
    const planName = cleanText(payload.planName, 100);
    const startMonth = cleanText(payload.startMonth, 7);
    const endMonth = payload.endMonth ? cleanText(payload.endMonth, 7) : null;
    const monthlyFee = Math.round(Number(payload.monthlyFee));
    const paymentDay = Math.round(Number(payload.paymentDay));
    const quotas = cleanQuotas(payload.quotas);
    if (!inquiryId || !planName || !validMonth(startMonth)) return Response.json({ error: "請選擇客戶並填寫方案名稱與開始月份。" }, { status: 400 });
    if (endMonth && (!validMonth(endMonth) || endMonth < startMonth)) return Response.json({ error: "結束月份不可早於開始月份。" }, { status: 400 });
    if (!Number.isFinite(monthlyFee) || monthlyFee < 0) return Response.json({ error: "月費格式不正確。" }, { status: 400 });
    if (!Number.isFinite(paymentDay) || paymentDay < 1 || paymentDay > 28) return Response.json({ error: "收款日請選擇 1 至 28 日。" }, { status: 400 });
    const database = d1();
    const client = await database.prepare(`SELECT client_name AS clientName, company, email, contact
      FROM inquiries WHERE id = ?`).bind(inquiryId).first<{ clientName: string; company: string; email: string; contact: string }>();
    if (!client) return Response.json({ error: "找不到選擇的客戶。" }, { status: 404 });
    const id = `MP-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    await database.batch([
      database.prepare(`INSERT INTO monthly_plans
        (id, inquiry_id, client_name, company, contact, plan_name, monthly_fee, start_month, end_month,
         payment_day, quotas_json, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`)
        .bind(id, inquiryId, client.clientName, client.company || "", client.contact || client.email || "", planName, monthlyFee, startMonth, endMonth, paymentDay, JSON.stringify(quotas), now, now),
      database.prepare(`INSERT INTO monthly_cycles
        (id, plan_id, month, usage_json, payment_status, created_at, updated_at)
        VALUES (?, ?, ?, '{}', 'unpaid', ?, ?)`)
        .bind(`${id}:${startMonth}`, id, startMonth, now, now),
    ]);
    return Response.json({ plan: { id } }, { status: 201 });
  } catch (error) {
    return jsonError(error, "新增月方案失敗。");
  }
}
