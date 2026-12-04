import { cleanQuotas, cleanServiceDeliveries, cleanText, d1, jsonError, paymentStatuses, planStatuses, requireMonthlyAdmin, validMonth } from "../../utils";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const payload = await request.json() as { month?: string; usage?: unknown; dueDates?: unknown; serviceDeliveries?: unknown; paymentStatus?: string; status?: string };
    const month = cleanText(payload.month, 7);
    if (!validMonth(month)) return Response.json({ error: "月份格式不正確。" }, { status: 400 });
    const database = d1();
    const plan = await database.prepare(`SELECT quotas_json AS quotasJson, start_month AS startMonth, end_month AS endMonth, status AS planStatus
      FROM monthly_plans WHERE id = ?`).bind(id).first<{ quotasJson: string; startMonth: string; endMonth: string | null; planStatus: string }>();
    if (!plan) return Response.json({ error: "找不到這個月方案。" }, { status: 404 });
    const existingCycle = await database.prepare("SELECT id FROM monthly_cycles WHERE plan_id = ? AND month = ?")
      .bind(id, month).first<{ id: string }>();
    if (!existingCycle && (month < plan.startMonth || (plan.endMonth && month > plan.endMonth))) {
      return Response.json({ error: "這個月份不在合作期間內。" }, { status: 400 });
    }
    await database.prepare(`INSERT OR IGNORE INTO monthly_cycles
      (id, plan_id, month, quotas_json, due_dates_json, usage_json, payment_status, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, '{}', '{}', 'unpaid', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
      .bind(`${id}:${month}`, id, month, plan.quotasJson, plan.planStatus).run();
    const updates: string[] = [];
    const values: unknown[] = [];
    if (payload.usage !== undefined) { updates.push("usage_json = ?"); values.push(JSON.stringify(cleanQuotas(payload.usage))); }
    const serviceDeliveries = payload.serviceDeliveries ?? payload.dueDates;
    if (serviceDeliveries !== undefined) { updates.push("due_dates_json = ?"); values.push(JSON.stringify(cleanServiceDeliveries(serviceDeliveries))); }
    if (payload.paymentStatus !== undefined) {
      if (!paymentStatuses.has(payload.paymentStatus)) return Response.json({ error: "收款狀態不正確。" }, { status: 400 });
      updates.push("payment_status = ?", "paid_at = ?");
      values.push(payload.paymentStatus, payload.paymentStatus === "paid" ? new Date().toISOString() : null);
    }
    if (payload.status !== undefined) {
      if (!planStatuses.has(payload.status)) return Response.json({ error: "方案狀態不正確。" }, { status: 400 });
      updates.push("status = ?"); values.push(payload.status);
    }
    if (!updates.length) return Response.json({ error: "沒有可更新的欄位。" }, { status: 400 });
    updates.push("updated_at = ?"); values.push(new Date().toISOString(), id, month);
    const result = await database.prepare(`UPDATE monthly_cycles SET ${updates.join(", ")} WHERE plan_id = ? AND month = ?`).bind(...values).run();
    if (!result.meta.changes) return Response.json({ error: "找不到這個月份。" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error, "更新本月資料失敗。");
  }
}
