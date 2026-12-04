// Resend (https://resend.com): the key and sender an admin saves under Settings → Configuration → Resend email.
import type { Env } from "../env";

export interface ResendMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export const resendConfigured = (env: Env) => Boolean(env.RESEND_API_KEY && env.RESEND_SENDER_EMAIL);

const payload = (env: Env, m: ResendMessage) => ({ from: `${env.RESEND_SENDER_NAME || "Gexart"} <${env.RESEND_SENDER_EMAIL}>`, to: [m.to], subject: m.subject, html: m.html, text: m.text });

async function post(env: Env, path: string, body: unknown) {
  if (!resendConfigured(env)) throw new Error("Resend needs an API key and a sender email");
  const res = await fetch(`https://api.resend.com${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text().catch(() => "")).slice(0, 160) || "request rejected"}`);
}

export const resendSend = (env: Env, m: ResendMessage) => post(env, "/emails", payload(env, m));

/** Up to 100 messages in one request, which also keeps a cron run inside the Worker's request limit. */
export const resendBatch = (env: Env, list: ResendMessage[]) => post(env, "/emails/batch", list.slice(0, 100).map((m) => payload(env, m)));
