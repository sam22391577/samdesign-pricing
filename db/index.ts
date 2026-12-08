import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export function getDb() {
  if (!env.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Set the `d1` field in .openai/hosting.json to `DB` or let your control plane inject the real binding values before using the database."
    );
  }

  return drizzle(env.DB, { schema });
}

export function getD1() {
  if (!env.DB) {
    throw new Error("Cloudflare D1 binding `DB` is unavailable.");
  }
  return env.DB;
}
export async function ensureInquirySchema() {
  const d1 = getD1();
  await d1.prepare(`CREATE TABLE IF NOT EXISTS inquiries (
      id TEXT PRIMARY KEY NOT NULL,
      submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      client_name TEXT NOT NULL,
      company TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL,
      contact TEXT NOT NULL DEFAULT '',
      project_type TEXT NOT NULL,
      services_json TEXT NOT NULL DEFAULT '[]',
      service_deliveries_json TEXT NOT NULL DEFAULT '[]',
      estimate_low INTEGER NOT NULL DEFAULT 0,
      estimate_high INTEGER NOT NULL DEFAULT 0,
      budget INTEGER,
      summary_json TEXT NOT NULL DEFAULT '[]',
      answers_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'new',
      reply_status TEXT NOT NULL DEFAULT 'needs_reply',
      priority TEXT NOT NULL DEFAULT 'normal',
      assignee TEXT NOT NULL DEFAULT 'Sam',
      last_contact_at TEXT,
      next_follow_up_at TEXT,
      delivery_due_date TEXT,
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      next_action TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      viewed_at TEXT
    )`).run();

  const columnResult = await d1.prepare("PRAGMA table_info(inquiries)").all();
  const columnNames = new Set(columnResult.results.map((column) => String((column as { name?: unknown }).name ?? "")));
  const missingColumns = [
    ["reply_status", "ALTER TABLE inquiries ADD COLUMN reply_status TEXT NOT NULL DEFAULT 'needs_reply'"],
    ["last_contact_at", "ALTER TABLE inquiries ADD COLUMN last_contact_at TEXT"],
    ["next_follow_up_at", "ALTER TABLE inquiries ADD COLUMN next_follow_up_at TEXT"],
    ["delivery_due_date", "ALTER TABLE inquiries ADD COLUMN delivery_due_date TEXT"],
    ["payment_status", "ALTER TABLE inquiries ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid'"],
    ["next_action", "ALTER TABLE inquiries ADD COLUMN next_action TEXT NOT NULL DEFAULT ''"],
    ["service_deliveries_json", "ALTER TABLE inquiries ADD COLUMN service_deliveries_json TEXT NOT NULL DEFAULT '[]'"],
  ] as const;

  for (const [columnName, statement] of missingColumns) {
    if (columnNames.has(columnName)) continue;
    try {
      await d1.prepare(statement).run();
    } catch (error) {
      if (!String(error).toLowerCase().includes("duplicate column")) throw error;
    }
  }

  if (!columnNames.has("viewed_at")) {
    try {
      await d1.prepare("ALTER TABLE inquiries ADD COLUMN viewed_at TEXT").run();
      await d1.prepare("UPDATE inquiries SET viewed_at = COALESCE(updated_at, submitted_at, CURRENT_TIMESTAMP)").run();
    } catch (error) {
      if (!String(error).toLowerCase().includes("duplicate column")) throw error;
    }
  }

  const monthlyColumnResult = await d1.prepare("PRAGMA table_info(monthly_plans)").all();
  const monthlyColumnNames = new Set(monthlyColumnResult.results.map((column) => String((column as { name?: unknown }).name ?? "")));
  if (monthlyColumnNames.size > 0 && !monthlyColumnNames.has("viewed_at")) {
    try {
      await d1.prepare("ALTER TABLE monthly_plans ADD COLUMN viewed_at TEXT").run();
      await d1.prepare("UPDATE monthly_plans SET viewed_at = COALESCE(updated_at, created_at, CURRENT_TIMESTAMP)").run();
    } catch (error) {
      if (!String(error).toLowerCase().includes("duplicate column")) throw error;
    }
  }

  await d1.batch([
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inquiries_submitted_at ON inquiries (submitted_at)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inquiries_status_submitted_at ON inquiries (status, submitted_at)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inquiries_reply_follow_up ON inquiries (reply_status, next_follow_up_at)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS idx_inquiries_unread ON inquiries (viewed_at, status)"),
  ]);

  if (monthlyColumnNames.size > 0) {
    await d1.prepare("CREATE INDEX IF NOT EXISTS idx_monthly_plans_unread ON monthly_plans (viewed_at, status)").run();
  }
}
