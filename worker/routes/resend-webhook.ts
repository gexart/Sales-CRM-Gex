// Delivery events from Resend (bounces, spam complaints, delays). No session: each call is signed with the
// webhook's "whsec_" secret (the Svix scheme), saved under Settings → Configuration → Resend email.
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError } from "../lib/http";
import { activityStmt } from "../lib/audit-log";
import { notifyStmt } from "../audits/run";
import { now } from "../lib/util";

export const resendWebhookRoutes = new Hono<AppEnv>();

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** True when one of the "v1,<signature>" entries matches and the call is no older than five minutes. */
export async function signedByResend(secret: string, id: string, timestamp: string, signatures: string, body: string, nowMs = Date.now()) {
  if (!id || !timestamp || !(Math.abs(nowMs / 1000 - Number(timestamp)) <= 300)) return false;
  try {
    const key = await crypto.subtle.importKey("raw", bytes(secret.replace(/^whsec_/, "")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
    for (const part of signatures.split(" ")) {
      const [version, value] = part.split(",");
      if (version === "v1" && value && (await crypto.subtle.verify("HMAC", key, bytes(value), signed))) return true;
    }
  } catch {
    // A secret or signature that is not base64 never matches.
  }
  return false;
}

const PROBLEMS: Record<string, string> = {
  "email.bounced": "Email bounced",
  "email.complained": "Email marked as spam",
  "email.delivery_delayed": "Email delivery delayed",
};

interface ResendEvent {
  type?: string;
  data?: { to?: string[] | string; subject?: string; bounce?: { message?: string } };
}

resendWebhookRoutes.post("/resend", async (c) => {
  const secret = c.env.RESEND_WEBHOOK_SECRET;
  const body = await c.req.text();
  const id = c.req.header("svix-id") ?? "";
  if (!secret || body.length > 100_000 || !(await signedByResend(secret, id, c.req.header("svix-timestamp") ?? "", c.req.header("svix-signature") ?? "", body)))
    throw new ApiError(401, "unauthenticated", "Invalid webhook signature");

  let event: ResendEvent | null = null;
  try {
    event = JSON.parse(body) as ResendEvent;
  } catch {
    throw new ApiError(400, "validation_error", "Not a Resend event");
  }
  const title = PROBLEMS[event?.type ?? ""];
  if (!title) return c.json({ data: { processed: 0 } });

  const db = c.env.DB;
  const fresh = await db.prepare("INSERT OR IGNORE INTO webhook_events (provider, event_id, received_at) VALUES ('resend', ?, ?)").bind(id.slice(0, 300), now()).run();
  if (!fresh.meta.changes) return c.json({ data: { processed: 0 } }); // delivered twice

  const to = String([event!.data?.to].flat()[0] ?? "").toLowerCase().slice(0, 200);
  if (!to) return c.json({ data: { processed: 0 } });
  const detail = [event!.data?.subject, event!.data?.bounce?.message].filter(Boolean).join(" · ").slice(0, 400) || null;

  // One notice per address, problem and day: a bouncing administrator address cannot feed itself.
  const admins = await db.prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'active' AND lower(email) <> ? LIMIT 10").bind(to).all<{ id: string }>();
  const dedupe = `resend:${event!.type}:${to}:${now().slice(0, 10)}`;
  const stmts = admins.results.map((a) => notifyStmt(db, a.id, `${dedupe}:${a.id}`, `${title}: ${to}`, detail, "email", to));

  if (event!.type === "email.complained") {
    const contacts = await db.prepare("SELECT id, account_id FROM contacts WHERE lower(email) = ? LIMIT 10").bind(to).all<{ id: string; account_id: string | null }>();
    for (const contact of contacts.results) {
      stmts.push(db.prepare("UPDATE contacts SET status = 'do_not_contact', updated_at = ? WHERE id = ?").bind(now(), contact.id));
      stmts.push(activityStmt(db, { type: "system", subject: "Recipient marked an email as spam: set to Do not contact", actorId: null, accountId: contact.account_id, contactId: contact.id, meta: { provider: "resend" } }));
    }
  }
  if (stmts.length) await db.batch(stmts);
  return c.json({ data: { processed: 1 } });
});
