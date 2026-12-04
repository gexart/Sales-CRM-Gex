// Emails each person their new in-app notifications through Resend: one message per person per run (every 15 minutes).
import type { Env } from "../env";
import { escapeHtml } from "../../shared/templating";
import { emailShell, para } from "./email-template";
import { resendBatch, resendConfigured, type ResendMessage } from "./resend";

/** Where the last run got to, as "created_at|id". Kept in app_settings; not an admin setting. */
export const NOTIFY_MARK = "__notify_email_after";

export const notifyEmailOn = (env: Env) => String(env.NOTIFY_EMAIL ?? "").toLowerCase() === "on";

export interface PendingNote {
  id: string;
  created_at: string;
  title: string;
  body: string | null;
  email: string;
  name: string;
}

export function digests(notes: PendingNote[], appName: string, appUrl: string): ResendMessage[] {
  const byPerson = new Map<string, PendingNote[]>();
  for (const n of notes) byPerson.set(n.email, [...(byPerson.get(n.email) ?? []), n]);
  return [...byPerson].map(([email, list]) => {
    const first = list[0]!.name.split(/\s+/)[0] || list[0]!.name;
    const subject = list.length === 1 ? list[0]!.title : `${list.length} new notifications from ${appName}`;
    const text = `Hi ${first},\n\n${list.map((n) => `- ${n.title}${n.body ? `: ${n.body}` : ""}`).join("\n")}${appUrl ? `\n\nOpen ${appName}: ${appUrl}` : ""}`;
    const items = list.map((n) => `<div style="margin:0 0 10px;padding:13px 16px;border:1px solid #E6E9F0;border-left:4px solid #F47A20;border-radius:10px"><b>${escapeHtml(n.title)}</b>${n.body ? `<br><span style="color:#6b7686">${escapeHtml(n.body)}</span>` : ""}</div>`).join("");
    const html = emailShell({ brand: appName, heading: list.length === 1 ? "You have a new notification" : `You have ${list.length} new notifications`, preheader: subject, bodyHtml: para(`Hi ${escapeHtml(first)},`) + items, cta: appUrl ? { label: `Open ${appName}`, url: appUrl } : undefined, origin: appUrl, footer: [`Sent to you because you use ${appName}.`] });
    return { to: email, subject: subject.slice(0, 200), html, text };
  });
}

export async function setNotifyMark(db: D1Database, value: string) {
  await db.prepare("INSERT INTO app_settings (key, value, is_secret, updated_at) VALUES (?,?,0,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(NOTIFY_MARK, value, new Date().toISOString()).run();
}

/** Never throws. A failed send leaves the mark where it was, so the next run tries again (for up to a day). */
export async function emailNotifications(env: Env): Promise<{ sent: number; error?: string }> {
  try {
    if (!notifyEmailOn(env) || !resendConfigured(env)) return { sent: 0 };
    const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = ?").bind(NOTIFY_MARK).first<{ value: string }>();
    // First run: start from now, so switching this on never mails out old history.
    if (!row) {
      await setNotifyMark(env.DB, `${new Date().toISOString()}|`);
      return { sent: 0 };
    }
    const [at = "", id = ""] = row.value.split("|");
    const dayAgo = new Date(Date.now() - 86400_000).toISOString();
    const found = await env.DB.prepare(
      "SELECT n.id, n.created_at, n.title, n.body, u.email, u.name FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.status = 'active' AND n.read_at IS NULL AND n.created_at >= ? AND (n.created_at > ? OR (n.created_at = ? AND n.id > ?)) ORDER BY n.created_at, n.id LIMIT 100",
    )
      .bind(dayAgo, at, at, id)
      .all<PendingNote>();
    const notes = found.results;
    if (!notes.length) return { sent: 0 };
    const messages = digests(notes, env.APP_NAME || "Gexart One", String(env.APP_URL ?? "").replace(/\/+$/, ""));
    await resendBatch(env, messages);
    const last = notes[notes.length - 1]!;
    await setNotifyMark(env.DB, `${last.created_at}|${last.id}`);
    return { sent: messages.length };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.warn("notification email", error);
    return { sent: 0, error };
  }
}
