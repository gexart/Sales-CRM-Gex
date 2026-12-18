import { booksFor, type Books } from "./entity";
import { ALL_ENTITIES } from "../../shared/billing/entities";
import type { Env } from "../env";
import { now } from "../lib/util";
import { normalizeBillingSettings } from "../../shared/billing/billing-settings";
import { istDay, reminderDueDates } from "../../shared/billing/reminder";
import { emailInvoiceEvent, emailProvider } from "./notify";

/** Free plan allows 50 subrequests a run, shared with the other cron work; the cron comes back every 15 minutes. */
const PER_RUN = 3;

/** What was chosen on one invoice: true, false, or null when it follows the company setting. */
export async function reminderChoice(db: D1Database, invoiceId: string): Promise<boolean | null> {
  const row = await db.prepare("SELECT enabled FROM billing_invoice_reminders WHERE invoice_id = ?").bind(invoiceId).first<{ enabled: number }>();
  return row ? Boolean(row.enabled) : null;
}

export async function setInvoiceReminders(db: D1Database, invoiceId: string, on: boolean, userId: string | null) {
  await db.prepare("INSERT INTO billing_invoice_reminders (invoice_id, enabled, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(invoice_id) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
    .bind(invoiceId, on ? 1 : 0, userId, now()).run();
}

/**
 * Automatic payment reminders: for invoices switched on one by one, and for all others when Billing settings ->
 * Reminders says so. Runs with the cron, between
 * 10:00 and 19:00 India time, and tries each invoice at most once a day, whether or not the email goes through.
 * The outcome of every attempt is in the audit log.
 */
export async function runPaymentReminders(env: Env, at = new Date()): Promise<number> {
  const hour = new Date(at.getTime() + 330 * 60_000).getUTCHours();
  if (hour < 10 || hour >= 19 || emailProvider(env) === "off") return 0;
  // Each business has its own reminder settings and its own invoices.
  let sent = 0;
  for (const id of ALL_ENTITIES) sent += await remindFor(env, await booksFor(env, id), at);
  return sent;
}

async function remindFor(env: Env, stub: Books, at: Date): Promise<number> {
  const { reminders } = normalizeBillingSettings((await stub.getAllSettings())?.billing_settings);
  if (!reminders.enabled) return 0;
  const chosen = await env.DB.prepare("SELECT invoice_id, enabled FROM billing_invoice_reminders").all<{ invoice_id: string; enabled: number }>();
  const choice = new Map(chosen.results.map((r) => [r.invoice_id, Boolean(r.enabled)]));
  if (!reminders.autoEmail && ![...choice.values()].includes(true)) return 0;
  const today = istDay(at);
  const dates = reminderDueDates(today, reminders.daysBefore, reminders.daysAfter);
  if (!dates.length) return 0;
  const matching: { id: string; email: string }[] = await stub.invoicesDueForReminder(dates);
  const due = matching.filter((d) => choice.get(d.id) ?? reminders.autoEmail);
  if (!due.length) return 0;
  const done = await env.DB.prepare("SELECT event_id FROM webhook_events WHERE provider = 'reminder' AND event_id LIKE ?").bind(`${today}:%`).all<{ event_id: string }>();
  const tried = new Set(done.results.map((r) => r.event_id));
  const origin = env.APP_URL || "https://sales-crm-gexart.tech-gexart.workers.dev";
  let sent = 0;
  for (const inv of due.filter((d) => !tried.has(`${today}:${d.id}`)).slice(0, PER_RUN)) {
    const claim = await env.DB.prepare("INSERT OR IGNORE INTO webhook_events (provider, event_id, received_at) VALUES ('reminder', ?, ?)").bind(`${today}:${inv.id}`, now()).run();
    if (!claim.meta.changes) continue; // another run got there first
    const blocked = await env.DB.prepare("SELECT 1 FROM contacts WHERE lower(email) = ? AND status = 'do_not_contact' LIMIT 1").bind(inv.email.trim().toLowerCase()).first();
    if (blocked) continue;
    if ((await emailInvoiceEvent(env, stub, inv.id, "reminder", origin)).sent) sent++;
  }
  return sent;
}
