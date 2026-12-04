import type { Env } from "../env";
import { now } from "../lib/util";
import { normalizeBillingSettings } from "../../shared/billing/billing-settings";
import { istDay, reminderDueDates } from "../../shared/billing/reminder";
import { emailInvoiceEvent, emailProvider } from "./notify";

/** Free plan allows 50 subrequests a run, shared with the other cron work; the cron comes back every 15 minutes. */
const PER_RUN = 3;

/**
 * Automatic payment reminders (Billing settings -> Reminders, off until switched on). Runs with the cron, between
 * 10:00 and 19:00 India time, and tries each invoice at most once a day, whether or not the email goes through.
 * The outcome of every attempt is in the audit log.
 */
export async function runPaymentReminders(env: Env, at = new Date()): Promise<number> {
  const hour = new Date(at.getTime() + 330 * 60_000).getUTCHours();
  if (hour < 10 || hour >= 19 || emailProvider(env) === "off") return 0;
  const stub: any = env.BILLING_DO.get(env.BILLING_DO.idFromName("default")); // eslint-disable-line @typescript-eslint/no-explicit-any
  const { reminders } = normalizeBillingSettings((await stub.getAllSettings())?.billing_settings);
  if (!reminders.enabled || !reminders.autoEmail) return 0;
  const today = istDay(at);
  const dates = reminderDueDates(today, reminders.daysBefore, reminders.daysAfter);
  if (!dates.length) return 0;
  const due: { id: string; email: string }[] = await stub.invoicesDueForReminder(dates);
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
