import { cleanQuotas, cleanText, d1, jsonError, planStatuses, requireMonthlyAdmin, validMonth } from "../utils";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const payload = await request.json() as Record<string, unknown>;
    const updates: string[] = [];
    const values: unknown[] = [];
    if (payload.planName !== undefined) {
      const value = cleanText(payload.planName, 100);
      if (!value) return Response.json({ error: "方案名稱不可空白。" }, { status: 400 });
      updates.push("plan_name = ?"); values.push(value);
    }
    if (payload.monthlyFee !== undefined) {
      const value = Math.round(Number(payload.monthlyFee));
      if (!Number.isFinite(value) || value < 0) return Response.json({ error: "月費格式不正確。" }, { status: 400 });
      updates.push("monthly_fee = ?"); values.push(value);
    }
    if (payload.paymentDay !== undefined) {
      const value = Math.round(Number(payload.paymentDay));
      if (!Number.isFinite(value) || value < 1 || value > 28) return Response.json({ error: "收款日請選擇 1 至 28 日。" }, { status: 400 });
      updates.push("payment_day = ?"); values.push(value);
    }
    if (payload.status !== undefined) {
      if (typeof payload.status !== "string" || !planStatuses.has(payload.status)) return Response.json({ error: "方案狀態不正確。" }, { status: 400 });
      updates.push("status = ?"); values.push(payload.status);
    }
    if (payload.endMonth !== undefined) {
      if (payload.endMonth !== null && !validMonth(payload.endMonth)) return Response.json({ error: "結束月份格式不正確。" }, { status: 400 });
      if (payload.endMonth !== null) {
        const plan = await d1().prepare("SELECT start_month AS startMonth FROM monthly_plans WHERE id = ?").bind(id).first<{ startMonth: string }>();
        if (!plan) return Response.json({ error: "找不到這個月方案。" }, { status: 404 });
        if (payload.endMonth < plan.startMonth) return Response.json({ error: "結束月份不可早於開始月份。" }, { status: 400 });
      }
      updates.push("end_month = ?"); values.push(payload.endMonth);
    }
    if (payload.quotas !== undefined) {
      updates.push("quotas_json = ?"); values.push(JSON.stringify(cleanQuotas(payload.quotas)));
    }
    if (!updates.length) return Response.json({ error: "沒有可更新的欄位。" }, { status: 400 });
    updates.push("updated_at = ?"); values.push(new Date().toISOString(), id);
    const result = await d1().prepare(`UPDATE monthly_plans SET ${updates.join(", ")} WHERE id = ?`).bind(...values).run();
    if (!result.meta.changes) return Response.json({ error: "找不到這個月方案。" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error, "更新月方案失敗。");
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const database = d1();
    const plan = await database.prepare("SELECT id FROM monthly_plans WHERE id = ?").bind(id).first();
    if (!plan) return Response.json({ error: "找不到這個月方案。" }, { status: 404 });
    await database.batch([
      database.prepare("DELETE FROM monthly_tasks WHERE plan_id = ?").bind(id),
      database.prepare("DELETE FROM monthly_cycles WHERE plan_id = ?").bind(id),
      database.prepare("DELETE FROM monthly_plans WHERE id = ?").bind(id),
    ]);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error, "刪除月方案失敗。");
  }
}
