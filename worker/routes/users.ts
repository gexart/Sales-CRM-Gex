import { Hono } from "hono";
import type { AppEnv } from "../env";
import { userInviteSchema, userUpdateSchema } from "../../shared/schemas";
import { appBaseUrl, emailConfigured, issueLinkToken, sendResetEmail, sendWelcomeEmail, type MailResult } from "../lib/mail";
import { ApiError, notFound, parseJson } from "../lib/http";
import { clientIp, hashPassword, requireRole } from "../lib/auth";
import { auditStmt, diff } from "../lib/audit-log";
import { newId, now } from "../lib/util";

export const userRoutes = new Hono<AppEnv>();
const PUBLIC = "id, email, name, role, status, timezone, last_login_at, created_at";

/** Directory for owner pickers; admins may pass all=1 to include disabled users. */
userRoutes.get("/", async (c) => {
  const all = c.req.query("all") === "1" && c.get("user").role === "admin";
  const r = await c.env.DB.prepare(`SELECT ${PUBLIC} FROM users WHERE deleted_at IS NULL ${all ? "" : "AND status = 'active'"} ORDER BY name`).all();
  return c.json({ data: r.results });
});

userRoutes.get("/me", (c) => c.json({ data: { ...c.get("user"), sessionId: undefined } }));

userRoutes.patch("/me", async (c) => {
  const input = await parseJson(c, userUpdateSchema.pick({ name: true, timezone: true, password: true }));
  const me = c.get("user");
  const patch: Record<string, unknown> = {};
  if (input.name) patch.name = input.name;
  if (input.timezone) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: input.timezone });
    } catch {
      throw new ApiError(400, "validation_error", "Unknown timezone");
    }
    patch.timezone = input.timezone;
  }
  if (input.password) {
    const pw = await hashPassword(input.password);
    Object.assign(patch, { password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations });
  }
  const cols = Object.keys(patch);
  if (!cols.length) return c.json({ data: { ok: true } });
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE users SET ${cols.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).bind(
      ...cols.map((k) => patch[k]),
      now(),
      me.id,
    ),
    // A new password ends every other sign-in; this one stays.
    ...(input.password ? [c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?").bind(me.id, me.sessionId)] : []),
    auditStmt(c.env.DB, {
      actorId: me.id,
      action: "update",
      entityType: "user",
      entityId: me.id,
      summary: input.password ? "Changed own profile and password" : "Changed own profile",
      ip: clientIp(c),
    }),
  ]);
  return c.json({ data: { ok: true } });
});

userRoutes.post("/", requireRole("admin"), async (c) => {
  const input = await parseJson(c, userInviteSchema);
  if (!input.password && !(input.send_welcome && emailConfigured(c.env)))
    throw new ApiError(400, "validation_error", "Type a temporary password, or switch on the welcome email so they can set their own");
  // Without a typed password the account gets a random one nobody knows; the emailed link replaces it.
  const pw = await hashPassword(input.password || `${crypto.randomUUID()}${crypto.randomUUID()}`);
  const id = newId();
  const t = now();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO users (id, email, name, role, password_hash, password_salt, password_iterations, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
    ).bind(id, input.email.toLowerCase(), input.name, input.role, pw.hash, pw.salt, pw.iterations, t, t),
    auditStmt(c.env.DB, {
      actorId: c.get("user").id,
      action: "create",
      entityType: "user",
      entityId: id,
      summary: `Created user ${input.email} (${input.role})`,
      ip: clientIp(c),
    }),
  ]);
  // The account exists either way; a failed email is reported, never rolled back.
  let welcome: MailResult | null = null;
  if (input.send_welcome) {
    const me = c.get("user");
    const base = appBaseUrl(c.env, c.req.url);
    try {
      const token = await issueLinkToken(c.env.DB, id, "welcome", clientIp(c));
      welcome = await sendWelcomeEmail(c.env, {
        to: { email: input.email.toLowerCase(), name: input.name },
        role: input.role,
        invitedBy: me.name,
        setupUrl: `${base}/reset-password?token=${token}`,
        loginUrl: base,
      });
    } catch (e) {
      welcome = { sent: false, reason: e instanceof Error ? e.message.slice(0, 200) : "Could not send the welcome email" };
    }
    await auditStmt(c.env.DB, {
      actorId: me.id,
      action: "welcome_email",
      entityType: "user",
      entityId: id,
      summary: welcome.sent ? `Welcome email sent to ${input.email}` : `Welcome email not sent to ${input.email}: ${welcome.reason ?? "unknown"}`,
      ip: clientIp(c),
    }).run();
  }
  const user = await c.env.DB.prepare(`SELECT ${PUBLIC} FROM users WHERE id = ?`).bind(id).first();
  return c.json({ data: { ...user, welcome_email: welcome } }, 201);
});

/** Admin: email the user a fresh one-time link to set a new password (welcome if they never signed in, otherwise reset). */
userRoutes.post("/:id/send-link", requireRole("admin"), async (c) => {
  const id = c.req.param("id");
  const u = await c.env.DB.prepare("SELECT id, email, name, role, status, last_login_at FROM users WHERE id = ?").bind(id).first<Record<string, string | null>>();
  if (!u) throw notFound("User");
  if (u.status !== "active") throw new ApiError(409, "user_disabled", "This user is disabled");
  if (!emailConfigured(c.env)) throw new ApiError(400, "not_configured", "Email is not set up. Add the Resend key and sender in Settings → Configuration.");
  const base = appBaseUrl(c.env, c.req.url);
  const first = !u.last_login_at;
  const token = await issueLinkToken(c.env.DB, id, first ? "welcome" : "reset", clientIp(c));
  const url = `${base}/reset-password?token=${token}`;
  const to = { email: String(u.email), name: String(u.name) };
  const res = first
    ? await sendWelcomeEmail(c.env, { to, role: String(u.role), invitedBy: c.get("user").name, setupUrl: url, loginUrl: base })
    : await sendResetEmail(c.env, { to, resetUrl: url });
  await auditStmt(c.env.DB, {
    actorId: c.get("user").id,
    action: first ? "welcome_email" : "password_reset_requested",
    entityType: "user",
    entityId: id,
    summary: res.sent ? `Sent ${first ? "welcome" : "password reset"} email to ${u.email}` : `Email to ${u.email} not sent: ${res.reason ?? "unknown"}`,
    ip: clientIp(c),
  }).run();
  if (!res.sent) throw new ApiError(502, "email_failed", res.reason ?? "The email could not be sent");
  return c.json({ data: { ok: true } });
});

userRoutes.patch("/:id", requireRole("admin"), async (c): Promise<Response> => {
  const id = c.req.param("id");
  const input = await parseJson(c, userUpdateSchema);
  const existing = await c.env.DB.prepare("SELECT * FROM users WHERE id = ? AND deleted_at IS NULL").bind(id).first<Record<string, unknown>>();
  if (!existing) throw notFound("User");
  const demoting = (input.role && input.role !== "admin") || input.status === "disabled";
  if (existing.role === "admin" && existing.status === "active" && demoting) {
    const n = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'").first<{ n: number }>();
    if ((n?.n ?? 0) <= 1) throw new ApiError(409, "last_admin", "At least one active administrator is required");
  }
  const patch: Record<string, unknown> = {};
  if (input.name) patch.name = input.name;
  const newEmail = input.email?.trim().toLowerCase();
  const emailChanged = !!newEmail && newEmail !== String(existing.email).toLowerCase();
  if (emailChanged) {
    const taken = await c.env.DB.prepare("SELECT id FROM users WHERE email = ? AND id != ?").bind(newEmail, id).first();
    if (taken) throw new ApiError(409, "email_in_use", "Another user already has this email address");
    patch.email = newEmail;
  }
  if (input.role) patch.role = input.role;
  if (input.status) patch.status = input.status;
  if (input.timezone) patch.timezone = input.timezone;
  if (input.password) {
    const pw = await hashPassword(input.password);
    Object.assign(patch, { password_hash: pw.hash, password_salt: pw.salt, password_iterations: pw.iterations });
  }
  const cols = Object.keys(patch);
  if (!cols.length) return c.json({ data: { id } });
  const changes = diff(existing, patch);
  const stmts = [
    c.env.DB.prepare(`UPDATE users SET ${cols.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).bind(
      ...cols.map((k) => patch[k]),
      now(),
      id,
    ),
    auditStmt(c.env.DB, {
      actorId: c.get("user").id,
      action: changes.role ? "permission_change" : "update",
      entityType: "user",
      entityId: id,
      summary: `Updated user ${existing.email}${emailChanged ? ` (email changed to ${newEmail})` : ""}${input.password ? " (password reset)" : ""}`,
      changes,
      ip: clientIp(c),
    }),
  ];
  // A set-password link emailed to the old address must not work once the address has changed.
  if (emailChanged) stmts.push(c.env.DB.prepare("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL").bind(id));
  // Disabling a user or resetting their password ends their existing sessions.
  if (input.status === "disabled" || input.password) stmts.push(c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id));
  await c.env.DB.batch(stmts);
  return c.json({ data: await c.env.DB.prepare(`SELECT ${PUBLIC} FROM users WHERE id = ?`).bind(id).first() });
});

/** Tables whose open work moves to the administrator who deletes a user, so nothing is left without an owner. */
const OWNED = ["accounts", "contacts", "prospects", "opportunities", "tasks", "campaigns"] as const;

/**
 * Admin: delete a user for good. They are signed out everywhere, their phones are unlinked, their email address is free
 * to use again and they leave every user list. The row itself stays (nameless of any way to sign in) because invoices,
 * calls and the audit log point at it.
 */
userRoutes.delete("/:id", requireRole("admin"), async (c) => {
  const id = c.req.param("id");
  const me = c.get("user");
  if (id === me.id) throw new ApiError(409, "own_account", "You cannot delete your own account. Ask another administrator.");
  const db = c.env.DB;
  const u = await db.prepare("SELECT email, name, role, status FROM users WHERE id = ? AND deleted_at IS NULL").bind(id).first<{ email: string; name: string; role: string; status: string }>();
  if (!u) throw notFound("User");
  if (u.role === "admin" && u.status === "active") {
    const n = await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'").first<{ n: number }>();
    if ((n?.n ?? 0) <= 1) throw new ApiError(409, "last_admin", "At least one active administrator is required");
  }
  const t = now();
  await db.batch([
    db.prepare(
      "UPDATE users SET status = 'disabled', deleted_at = ?, updated_at = ?, email = ?, name = ?, password_hash = '', password_salt = '', billing_role_id = NULL, billing_extra_permissions = '[]', billing_denied_permissions = '[]' WHERE id = ?",
    ).bind(t, t, `deleted-${id}@deleted.invalid`, `${u.name} (deleted)`, id),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM password_resets WHERE user_id = ?").bind(id),
    db.prepare("DELETE FROM notifications WHERE user_id = ?").bind(id),
    db.prepare("UPDATE devices SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(t, id),
    ...OWNED.map((table) => db.prepare(`UPDATE ${table} SET owner_id = ? WHERE owner_id = ?`).bind(me.id, id)),
    auditStmt(db, { actorId: me.id, action: "delete", entityType: "user", entityId: id, summary: `Deleted user ${u.email} (${u.name}); their records moved to ${me.name}`, ip: clientIp(c) }),
  ]);
  return c.json({ data: { id } });
});
