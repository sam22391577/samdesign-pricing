import { cleanQuotas, cleanText, currentTaipeiMonth, d1, jsonError, requireMonthlyAdmin, validMonth } from "../utils";
import { ensureInquirySchema } from "../../../../db";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    await ensureInquirySchema();
    const { id } = await context.params;
    const payload = await request.json() as Record<string, unknown>;
    const updates: string[] = [];
    const values: unknown[] = [];
    let quotaUpdate: { json: string; effectiveMonth: string } | null = null;
    if (payload.markViewed === true) {
      updates.push("viewed_at = COALESCE(viewed_at, ?)");
      values.push(new Date().toISOString());
    }
    if (payload.clientName !== undefined) {
      const value = cleanText(payload.clientName, 100);
      if (!value) return Response.json({ error: "客戶名稱不可空白。" }, { status: 400 });
      updates.push("client_name = ?"); values.push(value);
    }
    if (payload.contact !== undefined) {
      updates.push("contact = ?"); values.push(cleanText(payload.contact, 180));
    }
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
    if (payload.startMonth !== undefined || payload.endMonth !== undefined) {
      const plan = await d1().prepare("SELECT start_month AS startMonth, end_month AS endMonth FROM monthly_plans WHERE id = ?").bind(id).first<{ startMonth: string; endMonth: string | null }>();
      if (!plan) return Response.json({ error: "找不到這個月方案。" }, { status: 404 });
      const nextStartMonth = payload.startMonth === undefined ? plan.startMonth : cleanText(payload.startMonth, 7);
      const nextEndMonth = payload.endMonth === undefined ? plan.endMonth : payload.endMonth ? cleanText(payload.endMonth, 7) : null;
      if (!validMonth(nextStartMonth)) return Response.json({ error: "開始月份格式不正確。" }, { status: 400 });
      if (nextEndMonth && (!validMonth(nextEndMonth) || nextEndMonth < nextStartMonth)) return Response.json({ error: "結束月份不可早於開始月份。" }, { status: 400 });
      if (payload.startMonth !== undefined) { updates.push("start_month = ?"); values.push(nextStartMonth); }
      if (payload.endMonth !== undefined) { updates.push("end_month = ?"); values.push(nextEndMonth); }
    }
    if (payload.quotas !== undefined) {
      const effectiveMonth = payload.effectiveMonth === undefined ? currentTaipeiMonth() : cleanText(payload.effectiveMonth, 7);
      if (!validMonth(effectiveMonth)) return Response.json({ error: "服務項目的生效月份不正確。" }, { status: 400 });
      quotaUpdate = { json: JSON.stringify(cleanQuotas(payload.quotas)), effectiveMonth };
      updates.push("quotas_json = ?"); values.push(quotaUpdate.json);
    }
    if (!updates.length) return Response.json({ error: "沒有可更新的欄位。" }, { status: 400 });
    updates.push("updated_at = ?"); values.push(new Date().toISOString(), id);
    const result = await d1().prepare(`UPDATE monthly_plans SET ${updates.join(", ")} WHERE id = ?`).bind(...values).run();
    if (!result.meta.changes) return Response.json({ error: "找不到這個月方案。" }, { status: 404 });
    if (quotaUpdate) {
      await d1().prepare(`UPDATE monthly_cycles SET quotas_json = ?, updated_at = ?
        WHERE plan_id = ? AND month >= ?`)
        .bind(quotaUpdate.json, new Date().toISOString(), id, quotaUpdate.effectiveMonth).run();
    }
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error, "更新月方案失敗。");
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    await ensureInquirySchema();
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
