import { cleanText, d1, jsonError, requireMonthlyAdmin, taskStatuses, validDate } from "../../../utils";

export async function PATCH(request: Request, context: { params: Promise<{ id: string; taskId: string }> }) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    const { id, taskId } = await context.params;
    const payload = await request.json() as { status?: string; title?: string; service?: string; dueDate?: string | null };
    const updates: string[] = [];
    const values: unknown[] = [];
    if (payload.status !== undefined) {
      if (!taskStatuses.has(payload.status)) return Response.json({ error: "工作狀態不正確。" }, { status: 400 });
      updates.push("status = ?"); values.push(payload.status);
    }
    if (payload.title !== undefined) {
      const value = cleanText(payload.title, 160);
      if (!value) return Response.json({ error: "工作名稱不可空白。" }, { status: 400 });
      updates.push("title = ?"); values.push(value);
    }
    if (payload.service !== undefined) { updates.push("service = ?"); values.push(cleanText(payload.service, 80) || "其他"); }
    if (payload.dueDate !== undefined) {
      if (payload.dueDate !== null && !validDate(payload.dueDate)) return Response.json({ error: "交件日期格式不正確。" }, { status: 400 });
      updates.push("due_date = ?"); values.push(payload.dueDate);
    }
    if (!updates.length) return Response.json({ error: "沒有可更新的欄位。" }, { status: 400 });
    updates.push("updated_at = ?"); values.push(new Date().toISOString(), taskId, id);
    const result = await d1().prepare(`UPDATE monthly_tasks SET ${updates.join(", ")} WHERE id = ? AND plan_id = ?`).bind(...values).run();
    if (!result.meta.changes) return Response.json({ error: "找不到這個工作項目。" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error, "更新工作失敗。");
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string; taskId: string }> }) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    const { id, taskId } = await context.params;
    const result = await d1().prepare("DELETE FROM monthly_tasks WHERE id = ? AND plan_id = ?").bind(taskId, id).run();
    if (!result.meta.changes) return Response.json({ error: "找不到這個工作項目。" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error, "刪除工作失敗。");
  }
}
