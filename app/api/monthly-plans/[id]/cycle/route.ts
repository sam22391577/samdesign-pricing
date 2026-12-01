import { cleanQuotas, cleanText, d1, jsonError, paymentStatuses, requireMonthlyAdmin, validMonth } from "../../utils";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const payload = await request.json() as { month?: string; usage?: unknown; paymentStatus?: string };
    const month = cleanText(payload.month, 7);
    if (!validMonth(month)) return Response.json({ error: "月份格式不正確。" }, { status: 400 });
    const updates: string[] = [];
    const values: unknown[] = [];
    if (payload.usage !== undefined) { updates.push("usage_json = ?"); values.push(JSON.stringify(cleanQuotas(payload.usage))); }
    if (payload.paymentStatus !== undefined) {
      if (!paymentStatuses.has(payload.paymentStatus)) return Response.json({ error: "收款狀態不正確。" }, { status: 400 });
      updates.push("payment_status = ?", "paid_at = ?");
      values.push(payload.paymentStatus, payload.paymentStatus === "paid" ? new Date().toISOString() : null);
    }
    if (!updates.length) return Response.json({ error: "沒有可更新的欄位。" }, { status: 400 });
    updates.push("updated_at = ?"); values.push(new Date().toISOString(), id, month);
    const result = await d1().prepare(`UPDATE monthly_cycles SET ${updates.join(", ")} WHERE plan_id = ? AND month = ?`).bind(...values).run();
    if (!result.meta.changes) return Response.json({ error: "找不到這個月份。" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error, "更新本月資料失敗。");
  }
}
