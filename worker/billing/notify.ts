import type { Env } from "../env";
import { brevoSend } from "../lib/providers";
import { resendSend } from "../lib/resend";
import { gmailSend, type Mailbox } from "../lib/gmail";
import { recordAudit } from "./access";
import { emailShell, para, summaryCard, type Tone } from "../lib/email-template";
import { fillReminder, istDay } from "../../shared/billing/reminder";
import { normalizeBillingSettings } from "../../shared/billing/billing-settings";

/**
 * Emails to clients and the push to the agency CRM (crm.gexart.com).
 * Provider is chosen in Settings -> Configuration -> "Billing emails and CRM": gmail (a connected mailbox such as
 * tech.gexart@gmail.com), brevo or resend. Nothing here ever throws: a failed email or push must not undo an invoice.
 */
export type MailResult = { sent: boolean; provider?: string; error?: string };
type L = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const emailProvider = (env: Env) => String(env.BILLING_EMAIL_PROVIDER || "").toLowerCase().trim();

/** Whether a new invoice is emailed to the customer: the choice made on that invoice, else the company setting. */
export const emailsOnCreate = (env: Env, choice?: boolean) => choice ?? String(env.BILLING_EMAIL_AUTO || "on").toLowerCase() !== "off";

export async function sendClientEmail(env: Env, m: { to: string; toName?: string; subject: string; text: string; html: string }): Promise<MailResult> {
  const wanted = emailProvider(env);
  const order = wanted === "off" ? [] : wanted ? [wanted] : ["resend", "gmail", "brevo"];
  let lastError = "No email provider is set up. Open Settings, then Configuration, then Billing emails.";
  for (const p of order) {
    try {
      if (p === "gmail") {
        const boxes = await env.DB.prepare("SELECT * FROM mailboxes WHERE status = 'active' ORDER BY CASE WHEN email = 'tech.gexart@gmail.com' THEN 0 ELSE 1 END, created_at LIMIT 1").all<Mailbox>();
        const mb = boxes.results?.[0];
        if (!mb) throw new Error("No Gmail mailbox is connected");
        await gmailSend(env, mb, { to: m.to, subject: m.subject, text: m.text });
        return { sent: true, provider: `gmail (${mb.email})` };
      }
      if (p === "brevo") {
        await brevoSend(env, { to: { email: m.to, name: m.toName }, subject: m.subject, html: m.html, text: m.text, tags: ["billing"] });
        return { sent: true, provider: "brevo" };
      }
      if (p === "resend") {
        await resendSend(env, { to: m.to, subject: m.subject, html: m.html, text: m.text });
        return { sent: true, provider: "resend" };
      }
    } catch (e) {
      lastError = `${p}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { sent: false, error: lastError };
}

const rs = (paise: number) => `Rs. ${((paise ?? 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function invoiceEmail(o: {
  company: string; party: string; invoiceNo: string; totalPaise: number; balancePaise: number; dueDate?: string; link: string;
  kind: "invoice" | "payment" | "reminder"; paidPaise?: number; message?: string; today?: string;
  date?: string; origin?: string; contact?: { mobile?: string; email?: string; website?: string };
}) {
  const due = o.dueDate?.slice(0, 10);
  const days = due && o.today ? Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${o.today}T00:00:00Z`)) / 86_400_000) : null;
  const overdue = days !== null && days < 0;
  const plural = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
  const subject = o.kind === "payment" ? `Payment received for ${o.invoiceNo}` : o.kind === "reminder" ? (overdue ? `Overdue: invoice ${o.invoiceNo} (${rs(o.balancePaise)})` : `Reminder: invoice ${o.invoiceNo} is due${due ? ` on ${day(due)}` : ""}`) : `Invoice ${o.invoiceNo} from ${o.company}`;
  // A reminder uses the wording from Billing settings -> Reminders; the link is the button under it.
  const reminder = o.kind === "reminder" && o.message ? fillReminder(o.message, { customer: o.party, invoice: o.invoiceNo, amount: rs(o.balancePaise), due: day(o.dueDate), link: o.link }) : "";
  const lines =
    reminder
      ? [reminder]
      : o.kind === "payment"
        ? [`Thank you. We received ${rs(o.paidPaise ?? 0)} against invoice ${o.invoiceNo}.`, o.balancePaise > 0 ? `Balance due: ${rs(o.balancePaise)}.` : "This invoice is now paid in full."]
        : [`Your invoice ${o.invoiceNo} for ${rs(o.totalPaise)} is ready.`, o.balancePaise > 0 ? `Amount due: ${rs(o.balancePaise)}${due ? ` by ${day(due)}` : ""}.` : "It is already paid in full."];
  const hello = reminder ? "" : `Hello ${o.party},\n\n`;
  const action = o.balancePaise > 0 ? "View and pay" : "View";
  const text = `${hello}${lines.join("\n")}${reminder.includes(o.link) ? "" : `\n\n${action} your invoice: ${o.link}`}\n\nThank you,\n${o.company}`;

  const paidUp = o.balancePaise <= 0;
  const heading = o.kind === "payment" ? "Payment received, thank you" : o.kind === "reminder" ? (overdue ? "Your payment is overdue" : days === 0 ? "Your payment is due today" : "A friendly payment reminder") : "Your invoice is ready";
  const tone: Tone = o.kind === "payment" || paidUp ? "green" : overdue ? "red" : o.kind === "reminder" ? "amber" : "orange";
  const badge = paidUp ? "Paid in full" : days === null ? undefined : overdue ? `Overdue by ${plural(-days)}` : days === 0 ? "Due today" : `Due in ${plural(days)}`;
  const facts: [string, string][] = [
    ["Invoice number", o.invoiceNo],
    ["Invoice date", day(o.date)],
    ["Due date", day(due)],
    ["Invoice total", rs(o.totalPaise)],
    ["Paid so far", rs(o.totalPaise - o.balancePaise)],
    ["Balance", rs(o.balancePaise)],
  ];
  const card = summaryCard({
    label: o.kind === "payment" ? "Amount received" : paidUp ? "Invoice total" : "Amount due",
    amount: rs(o.kind === "payment" ? (o.paidPaise ?? 0) : paidUp ? o.totalPaise : o.balancePaise),
    tone, badge, rows: facts.filter(([, v]) => v),
  });
  // A link written inside a custom reminder message is left off the page: the button below does that job.
  const shown = lines.map((l) => l.split(o.link).join("").replace(/\s*(view and pay|pay here|view here):?\s*$/i, "").trim());
  const html = emailShell({
    brand: o.company, heading, preheader: `${o.invoiceNo}: ${badge ?? rs(o.balancePaise)}`, origin: o.origin,
    bodyHtml: (reminder ? "" : para(`Hello ${esc(o.party)},`)) + shown.map((l) => para(esc(l))).join("") + card,
    cta: { label: paidUp ? "View invoice" : "View and pay invoice", url: o.link },
    footer: ["Questions about this invoice? Just reply to this email.", o.company, [o.contact?.mobile, o.contact?.email, o.contact?.website].filter(Boolean).join("  |  ")],
  });
  return { subject, text, html };
}

/** Email the client about an invoice event, record the outcome in the audit log, and never throw. */
export async function emailInvoiceEvent(env: Env, stub: any, invoiceId: string, kind: "invoice" | "payment" | "reminder", origin: string, opts: { to?: string; actor?: { id: string; name: string }; paidPaise?: number } = {}): Promise<MailResult> {
  try {
    const inv: L = await stub.getSalesInvoice(invoiceId);
    if (!inv) return { sent: false, error: "Invoice not found" };
    const party: L | null = inv.party_id ? await stub.getParty(inv.party_id) : null;
    const to = (opts.to || inv.party_email || party?.email || "").trim();
    if (!to) return { sent: false, error: "This customer has no email address" };
    if (kind === "reminder" && (inv.status === "CANCELLED" || !(inv.balance_amount_paise > 0))) return { sent: false, error: "Nothing is due on this invoice" };
    const settings = (await stub.getAllSettings())?.billing_settings;
    const company = settings?.company?.legalName || inv.branch?.name || "Gexart";
    const mail = invoiceEmail({ company, party: inv.party_name, invoiceNo: inv.invoice_no, totalPaise: inv.total_paise, balancePaise: inv.balance_amount_paise, dueDate: inv.due_date, link: `${origin}/i/${inv.shareToken}`, kind, paidPaise: opts.paidPaise, message: normalizeBillingSettings(settings).reminders.message, today: istDay(), date: inv.date, origin, contact: settings?.company });
    const r = await sendClientEmail(env, { to, toName: inv.party_name, ...mail });
    await recordAudit(env.DB, { actorId: opts.actor?.id ?? null, actorName: opts.actor?.name ?? "system", action: `email.${kind}`, entityType: "invoice", entityId: invoiceId, status: r.sent ? 200 : 502, detail: { to, provider: r.provider, error: r.error } });
    return r;
  } catch (e) {
    return { sent: false, error: e instanceof Error ? e.message : String(e) };
  }
}

const CRM_ALT_HOSTS: Record<string, string> = { "crm.gexart.com": "gexart-crm-front.pages.dev" };

/** Send an invoice (or its payment or cancellation) to the agency CRM's invoice webhook. */
export async function pushInvoiceToCrm(env: Env, stub: any, invoiceId: string, origin: string, event: "invoice.created" | "payment.received" | "invoice.cancelled" | "manual", actor?: { id: string; name: string }, payment?: { amountPaise: number; mode?: string; date?: string; ref?: string }): Promise<{ ok: boolean; status?: number; message: string }> {
  const url = String(env.AGENCY_CRM_HOOK_URL || "").trim();
  const allowed = url.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url); // plain http only for a local test receiver
  if (!allowed) return { ok: false, message: "Add the CRM webhook address in Settings, Configuration, Billing emails and CRM link" };
  try {
    const inv: L = await stub.getSalesInvoice(invoiceId);
    if (!inv) return { ok: false, message: "Invoice not found" };
    const party: L | null = inv.party_id ? await stub.getParty(inv.party_id) : null;
    const body = {
      event,
      invoice_no: inv.invoice_no,
      issue_date: inv.date,
      due_date: inv.due_date,
      amount: inv.total_paise / 100,
      paid_amount: inv.paid_amount_paise / 100,
      status: inv.status === "CANCELLED" ? "cancelled" : inv.status === "PAID" ? "paid" : inv.status === "PARTIALLY_PAID" ? "partial" : "unpaid",
      link: `${origin}/i/${inv.shareToken}`,
      title: (inv.lines ?? []).map((l: L) => l.name).join(", ").slice(0, 120),
      customer: { name: inv.party_name, company: party?.company ?? null, email: inv.party_email ?? party?.email ?? null, phone: inv.party_phone ?? party?.phone ?? null, gstin: inv.party_gstin ?? null, address: inv.party_address ?? null },
      items: (inv.lines ?? []).map((l: L) => ({ name: l.name, hsn: l.hsn_sac, qty: l.quantity_thousandths / 1000, rate: l.unit_price_paise / 100, gst_percent: l.tax_rate_basis_points / 100, amount: l.line_total_paise / 100 })),
      ...(payment ? { payment: { amount: payment.amountPaise / 100, mode: payment.mode, date: payment.date, reference: payment.ref } } : {}),
    };
    const send = (target: string) => fetch(target, { method: "POST", headers: { "content-type": "application/json", "user-agent": "Gexart-Sales/1.0" }, body: JSON.stringify(body) });
    let res = await send(url);
    let host = new URL(url).host;
    // crm.gexart.com is an alias for a Cloudflare Pages site; from another Cloudflare app that alias can answer 522. The Pages address serves the same API.
    if (res.status >= 520 && res.status <= 527) {
      const u = new URL(url);
      const alt = String(env.AGENCY_CRM_ALT_HOST || CRM_ALT_HOSTS[u.host] || "").trim();
      if (alt) {
        u.host = alt;
        const second = await send(u.toString());
        if (second.status < 520) (res = second, (host = alt));
      }
    }
    const text = (await res.text()).slice(0, 300);
    let message = res.ok ? "Sent to the CRM" : `CRM answered ${res.status} (${host})`;
    try {
      const j = JSON.parse(text);
      const first = Array.isArray(j.results) ? j.results[0] : null;
      if (first?.action === "error") message = first.error;
      else if (first) message = `CRM: invoice ${first.action} for ${first.client}`;
    } catch {
      /* not JSON: keep the generic message */
    }
    await recordAudit(env.DB, { actorId: actor?.id ?? null, actorName: actor?.name ?? "system", action: "crm.push", entityType: "invoice", entityId: invoiceId, status: res.status, detail: { event, message } });
    return { ok: res.ok, status: res.status, message };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
