// System emails (welcome / password reset) sent through Resend or Brevo, plus the one-time link tokens behind them.
// These are transactional account emails, separate from the approval-gated outreach workflow.
import type { Env } from "../env";
import { escapeHtml } from "../../shared/templating";
import { labelOf, ROLES } from "../../shared/enums";
import { emailShell } from "./email-template";
import { brevoSend } from "./providers";
import { resendConfigured, resendSend } from "./resend";
import { newId, now, sha256Hex } from "./util";

export const WELCOME_TTL_HOURS = 72;
export const RESET_TTL_MINUTES = 60;

const brevoConfigured = (env: Env) => Boolean(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL);

/** Account emails go through Resend, or Brevo when Resend is not set up. */
export const emailConfigured = (env: Env) => resendConfigured(env) || brevoConfigured(env);

/** Public base URL used in emailed links: APP_URL when set, otherwise the origin the request came in on. */
export function appBaseUrl(env: Env, requestUrl: string): string {
  const configured = env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) return configured.replace(/\/+$/, "");
  return new URL(requestUrl).origin;
}

const b64url = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * Creates a single-use link token for the user, invalidating any earlier unused ones.
 * Only the hash is stored; the raw token exists only in the emailed link.
 */
export async function issueLinkToken(db: D1Database, userId: string, purpose: "welcome" | "reset", ip: string | null): Promise<string> {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const ttl = purpose === "welcome" ? WELCOME_TTL_HOURS * 3600_000 : RESET_TTL_MINUTES * 60_000;
  await db.batch([
    db.prepare("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL").bind(userId),
    db
      .prepare("INSERT INTO password_resets (id, user_id, purpose, created_at, expires_at, ip) VALUES (?,?,?,?,?,?)")
      .bind(await sha256Hex(token), userId, purpose, now(), new Date(Date.now() + ttl).toISOString(), ip),
    // Housekeeping: drop links that expired more than a week ago.
    db.prepare("DELETE FROM password_resets WHERE expires_at < ?").bind(new Date(Date.now() - 7 * 86400_000).toISOString()),
  ]);
  return token;
}

// ─── Branded template ───
function shell(o: { preheader: string; heading: string; bodyHtml: string; cta?: { label: string; url: string }; footnote?: string; appName: string }) {
  const origin = o.cta ? new URL(o.cta.url).origin : "";
  return emailShell({ brand: o.appName, heading: o.heading, preheader: o.preheader, bodyHtml: o.bodyHtml, cta: o.cta, origin, footer: [o.footnote ?? "", `This is an automated message from ${o.appName}. Please do not reply.`] });
}

const p = (s: string) => `<p style="margin:0 0 14px">${s}</p>`;
const hours = (h: number) => (h % 24 === 0 ? `${h / 24} days` : `${h} hours`);

export interface MailResult {
  sent: boolean;
  /** Safe-to-show reason when not sent. */
  reason?: string;
}

async function deliver(env: Env, to: { email: string; name?: string }, subject: string, html: string, text: string, tag: string): Promise<MailResult> {
  if (!emailConfigured(env)) return { sent: false, reason: "Email is not set up. Add the Resend key and sender in Settings → Configuration." };
  try {
    if (resendConfigured(env)) await resendSend(env, { to: to.email, subject, html, text });
    else await brevoSend(env, { to, subject, html, text, tags: ["gexart-crm", tag] });
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: e instanceof Error ? e.message.slice(0, 200) : "The email provider rejected the message" };
  }
}

export async function sendWelcomeEmail(env: Env, o: { to: { email: string; name: string }; role: string; invitedBy: string; setupUrl: string; loginUrl: string }): Promise<MailResult> {
  const app = env.APP_NAME || "Gexart One";
  const first = o.to.name.split(/\s+/)[0] || o.to.name;
  const role = labelOf(ROLES, o.role);
  const html = shell({
    appName: app,
    preheader: `${o.invitedBy} added you to ${app}. Set your password to get started.`,
    heading: `Welcome aboard, ${first}`,
    bodyHtml:
      p(`${escapeHtml(o.invitedBy)} has created an account for you on <b>${escapeHtml(app)}</b> with the role <b>${escapeHtml(role)}</b>.`) +
      p(`Your sign-in email is <b>${escapeHtml(o.to.email)}</b>. Choose your own password using the button below, then sign in.`),
    cta: { label: "Set my password", url: o.setupUrl },
    footnote: `This link works once and expires in ${hours(WELCOME_TTL_HOURS)}. If it has expired, use "Forgot password" on the sign-in page.`,
  });
  const text = `Welcome to ${app}, ${first}\n\n${o.invitedBy} created an account for you (role: ${role}).\nSign-in email: ${o.to.email}\n\nSet your password (one-time link, expires in ${hours(WELCOME_TTL_HOURS)}):\n${o.setupUrl}\n\nThen sign in at ${o.loginUrl}`;
  return deliver(env, o.to, `Welcome to ${app}: set your password`, html, text, "welcome");
}

export async function sendResetEmail(env: Env, o: { to: { email: string; name: string }; resetUrl: string }): Promise<MailResult> {
  const app = env.APP_NAME || "Sales CRM";
  const first = o.to.name.split(/\s+/)[0] || o.to.name;
  const html = shell({
    appName: app,
    preheader: "Use this link to choose a new password.",
    heading: "Reset your password",
    bodyHtml:
      p(`Hi ${escapeHtml(first)}, we received a request to reset the password for your ${escapeHtml(app)} account.`) +
      p(`Choose a new password with the button below. For your security the link works once and expires in ${RESET_TTL_MINUTES} minutes.`),
    cta: { label: "Choose a new password", url: o.resetUrl },
    footnote: "If you did not ask for this, you can ignore this email. Your password will not change and nobody has access to your account.",
  });
  const text = `Hi ${first},\n\nWe received a request to reset your ${app} password.\nChoose a new one (one-time link, expires in ${RESET_TTL_MINUTES} minutes):\n${o.resetUrl}\n\nIf you did not ask for this, ignore this email; your password will not change.`;
  return deliver(env, o.to, `Reset your ${app} password`, html, text, "password-reset");
}

export { newId };
