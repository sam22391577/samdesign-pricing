import { cleanText, d1, jsonError, requireMonthlyAdmin, taskStatuses, validDate, validMonth } from "../../utils";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireMonthlyAdmin();
  if (denied) return denied;
  try {
    const { id: planId } = await context.params;
    const payload = await request.json() as { month?: string; title?: string; service?: string; dueDate?: string | null; status?: string };
    const month = cleanText(payload.month, 7);
    const title = cleanText(payload.title, 160);
    const service = cleanText(payload.service, 80) || "其他";
    const dueDate = payload.dueDate ? cleanText(payload.dueDate, 10) : null;
    const status = cleanText(payload.status, 30) || "pending";
    if (!validMonth(month) || !title) return Response.json({ error: "請填寫工作名稱與月份。" }, { status: 400 });
    if (dueDate && !validDate(dueDate)) return Response.json({ error: "交件日期格式不正確。" }, { status: 400 });
    if (!taskStatuses.has(status)) return Response.json({ error: "工作狀態不正確。" }, { status: 400 });
    const plan = await d1().prepare("SELECT id FROM monthly_plans WHERE id = ?").bind(planId).first();
    if (!plan) return Response.json({ error: "找不到這個月方案。" }, { status: 404 });
    const id = `MT-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    await d1().prepare(`INSERT INTO monthly_tasks
      (id, plan_id, cycle_month, title, service, due_date, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, planId, month, title, service, dueDate, status, now, now).run();
    return Response.json({ task: { id } }, { status: 201 });
  } catch (error) {
    return jsonError(error, "新增工作失敗。");
  }
}
