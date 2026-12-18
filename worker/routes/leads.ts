// Lead lists into Accounts, and handing those accounts out to agents as the day's calls. Managers only.
// Rows are written with one INSERT … FROM json_each per table to stay within the per-request query limit.
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, notFound, parseJson } from "../lib/http";
import { activityStmt, auditStmt } from "../lib/audit-log";
import { clientIp, requireRole } from "../lib/auth";
import { domainOf, newId, normalizeEmail, normalizeName, normalizePhone, now } from "../lib/util";

export const leadRoutes = new Hono<AppEnv>();
const manage = requireRole("admin", "manager");

const s = (max: number) => z.string().trim().max(max).default("");
const leadSchema = z.object({
  company: z.string().trim().min(1).max(200),
  people: z.array(z.object({ name: z.string().trim().min(1).max(100), designation: s(150), phone: s(40), email: s(200) })).max(15),
  phones: z.array(z.string().max(40)).max(12),
  emails: z.array(z.string().max(200)).max(8),
  website: s(200), address: s(500), city: s(100), state: s(100), country: s(100), category: s(100),
});

/** Inserts each JSON object's keys as columns. Column names come from this file only, never from the request. */
const insert = (db: D1Database, table: string, cols: string[], rows: object[], userId: string, t: string) =>
  db
    .prepare(`INSERT INTO ${table} (${cols.join(", ")}, owner_id, created_by, created_at, updated_at) SELECT ${cols.map((k) => `json_extract(value,'$.${k}')`).join(", ")}, ?1, ?1, ?2, ?2 FROM json_each(?3)`)
    .bind(userId, t, JSON.stringify(rows));

/** One batch of leads (the browser sends large files in pieces). Repeating an import adds nothing twice. */
leadRoutes.post("/accounts", manage, async (c) => {
  const { leads, commit } = await parseJson(c, z.object({ leads: z.array(leadSchema).min(1).max(150), commit: z.boolean().default(false) }));
  const user = c.get("user");
  const db = c.env.DB;
  const keyed = leads.map((l) => ({ ...l, n: normalizeName(l.company) || l.company.toLowerCase() }));
  const found = await db
    .prepare("SELECT id, name_normalized AS n FROM accounts WHERE archived_at IS NULL AND name_normalized IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(keyed.map((l) => l.n)))
    .all<{ id: string; n: string }>();
  const accountId = new Map(found.results.map((a) => [a.n, a.id]));
  const existing = accountId.size;
  const known = await db
    .prepare("SELECT phone_normalized AS p, email_normalized AS e, account_id AS a FROM contacts WHERE archived_at IS NULL AND account_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(found.results.map((a) => a.id)))
    .all<{ p: string | null; e: string | null; a: string }>();
  const have = new Set(known.results.flatMap((k) => [k.p && `${k.a}|${k.p}`, k.e && `${k.a}|${k.e}`]));

  const accounts: object[] = [];
  const contacts: object[] = [];
  for (const l of keyed) {
    let id = accountId.get(l.n);
    const isNew = !id;
    if (!id) {
      id = newId();
      accountId.set(l.n, id);
      const notes = [l.phones.length > 1 ? `Other numbers: ${l.phones.slice(1).join(", ")}` : "", l.emails.length > 1 ? `Other emails: ${l.emails.slice(1).join(", ")}` : ""].filter(Boolean).join("\n");
      accounts.push({ id, name: l.company, name_normalized: l.n, website: l.website || null, domain: domainOf(l.website), industry: l.category || null, address: l.address || null, city: l.city || null, state: l.state || null, country: l.country || null, phone: l.phones[0] ?? null, email: l.emails[0] ?? null, lead_source: "event", notes: notes || null });
    }
    for (const p of l.people) {
      const phone = normalizePhone(p.phone);
      const email = normalizeEmail(p.email);
      const keys = [phone && `${id}|${phone}`, email && `${id}|${email}`].filter(Boolean) as string[];
      if (!isNew && (!keys.length || keys.some((k) => have.has(k)))) continue;
      keys.forEach((k) => have.add(k));
      const [first, ...rest] = p.name.split(/\s+/);
      contacts.push({ id: newId(), account_id: id, first_name: first, last_name: rest.join(" ") || null, job_title: p.designation || null, phone: p.phone || null, phone_normalized: phone, email: p.email || null, email_normalized: email });
    }
  }
  const counts = { accounts: accounts.length, contacts: contacts.length, existing };
  if (!commit) return c.json({ data: { counts } });
  const t = now();
  await db.batch([
    insert(db, "accounts", ["id", "name", "name_normalized", "website", "domain", "industry", "address", "city", "state", "country", "phone", "email", "lead_source", "notes"], accounts, user.id, t),
    insert(db, "contacts", ["id", "account_id", "first_name", "last_name", "job_title", "phone", "phone_normalized", "email", "email_normalized"], contacts, user.id, t),
    auditStmt(db, { actorId: user.id, action: "import", entityType: "account", entityId: null, summary: `Imported ${accounts.length} lead account(s) and ${contacts.length} contact(s)`, ip: clientIp(c) }),
  ]);
  return c.json({ data: { counts } }, 201);
});

/** Leads nobody has been asked to call yet: still "New", has a number, no call task ever. */
const POOL = `FROM accounts a WHERE a.archived_at IS NULL AND a.status = 'new'
  AND (COALESCE(a.phone,'') <> '' OR EXISTS (SELECT 1 FROM contacts x WHERE x.account_id = a.id AND x.archived_at IS NULL AND COALESCE(x.phone,'') <> ''))
  AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.account_id = a.id AND t.type = 'follow_up_call' AND t.archived_at IS NULL)`;

leadRoutes.get("/calls", manage, async (c) => {
  const r = await c.env.DB.prepare(`SELECT COALESCE(a.industry,'') AS category, COUNT(*) AS n ${POOL} GROUP BY 1 ORDER BY n DESC`).all<{ category: string; n: number }>();
  return c.json({ data: { categories: r.results, total: r.results.reduce((sum, x) => sum + x.n, 0) } });
});

leadRoutes.post("/calls", manage, async (c) => {
  const input = await parseJson(c, z.object({ agents: z.array(z.string()).min(1).max(50), per_agent: z.number().int().min(1).max(200), category: z.string().max(100).optional(), due_at: z.iso.datetime({ offset: true }) }));
  const user = c.get("user");
  const db = c.env.DB;
  const people = (await db.prepare("SELECT id, name FROM users WHERE status = 'active' AND id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(input.agents)).all<{ id: string; name: string }>()).results;
  if (!people.length) return c.json({ data: { assigned: [] } });
  const picked = await db
    .prepare(
      `SELECT a.id, a.name, a.phone,
         (SELECT x.id FROM contacts x WHERE x.account_id = a.id AND x.archived_at IS NULL AND COALESCE(x.phone,'') <> '' LIMIT 1) AS contact_id,
         (SELECT x.phone FROM contacts x WHERE x.account_id = a.id AND x.archived_at IS NULL AND COALESCE(x.phone,'') <> '' LIMIT 1) AS contact_phone
       ${POOL}${input.category ? " AND a.industry = ?" : ""} ORDER BY a.created_at, a.name LIMIT ?`,
    )
    .bind(...(input.category ? [input.category] : []), people.length * input.per_agent)
    .all<{ id: string; name: string; phone: string | null; contact_id: string | null; contact_phone: string | null }>();
  // Dealt one at a time, so a short list is shared evenly.
  const tasks = picked.results.map((a, i) => ({ id: newId(), title: `Call ${a.name}`.slice(0, 200), description: `Phone: ${a.phone || a.contact_phone}`, account_id: a.id, contact_id: a.contact_id, owner: people[i % people.length].id }));
  const assigned = people.map((p) => ({ id: p.id, name: p.name, count: tasks.filter((x) => x.owner === p.id).length }));
  if (!tasks.length) return c.json({ data: { assigned } });
  const t = now();
  const json = JSON.stringify(tasks);
  await db.batch([
    db.prepare("UPDATE accounts SET owner_id = j.owner, updated_at = ?1 FROM (SELECT json_extract(value,'$.account_id') AS id, json_extract(value,'$.owner') AS owner FROM json_each(?2)) AS j WHERE accounts.id = j.id").bind(t, json),
    db.prepare(
      `INSERT INTO tasks (id, title, description, type, account_id, contact_id, due_at, priority, owner_id, status, created_by, created_at, updated_at)
       SELECT json_extract(value,'$.id'), json_extract(value,'$.title'), json_extract(value,'$.description'), 'follow_up_call', json_extract(value,'$.account_id'),
         json_extract(value,'$.contact_id'), ?1, 'medium', json_extract(value,'$.owner'), 'open', ?2, ?3, ?3 FROM json_each(?4)`,
    ).bind(new Date(input.due_at).toISOString(), user.id, t, json),
    ...assigned.filter((a) => a.count && a.id !== user.id).map((a) =>
      db.prepare("INSERT INTO notifications (id, user_id, type, title, body, entity_type, entity_id, created_at) VALUES (?,?,?,?,?,?,?,?)").bind(newId(), a.id, "task_assigned", "Calls assigned to you", `${a.count} lead(s) to call, from ${user.name}`, "task", tasks.find((x) => x.owner === a.id)!.id, t),
    ),
    auditStmt(db, { actorId: user.id, action: "assign_calls", entityType: "account", entityId: null, summary: `Assigned ${tasks.length} lead call(s): ${assigned.map((a) => `${a.name} ${a.count}`).join(", ")}`, ip: clientIp(c) }),
  ]);
  return c.json({ data: { assigned } }, 201);
});

// ─── The daily calling screen (everyone, for their own calls; managers may look at anyone's) ───

const TASK_INSERT = `INSERT INTO tasks (id, title, description, type, account_id, contact_id, due_at, priority, owner_id, status, created_by, created_at, updated_at)
  VALUES (?,?,?,'follow_up_call',?,?,?,'medium',?,'open',?,?,?)`;

/** Open calls due by `until` (today and overdue) and later ones, plus what has been done since `since`. */
leadRoutes.get("/today", async (c) => {
  const user = c.get("user");
  const q = z.object({ since: z.iso.datetime({ offset: true }), until: z.iso.datetime({ offset: true }), who: z.string().max(60).optional() }).parse(c.req.query());
  const boss = user.role !== "rep";
  const who = boss ? (q.who ?? user.id) : user.id;
  const mine = who === "all" ? "1 = 1" : "t.owner_id = ?1";
  const bind = who === "all" ? [] : [who];
  const n = bind.length;
  const select = `SELECT t.id, t.due_at, t.status, t.outcome, t.completed_at, t.account_id, a.name AS company, a.industry AS category, u.name AS owner_name,
    COALESCE(x.first_name || COALESCE(' ' || x.last_name, ''), '') AS person, COALESCE(NULLIF(x.phone,''), a.phone) AS phone,
    (SELECT v.body FROM activities v WHERE v.account_id = t.account_id AND v.type = 'call' ORDER BY v.occurred_at DESC LIMIT 1) AS last_note
    FROM tasks t JOIN accounts a ON a.id = t.account_id LEFT JOIN contacts x ON x.id = t.contact_id LEFT JOIN users u ON u.id = t.owner_id
    WHERE t.type = 'follow_up_call' AND t.archived_at IS NULL AND a.archived_at IS NULL AND ${mine}`;
  const db = c.env.DB;
  const [due, later, done, team] = await db.batch([
    db.prepare(`${select} AND t.status IN ('open','in_progress') AND COALESCE(t.due_at,'') <= ?${n + 1} ORDER BY t.due_at, a.name LIMIT 300`).bind(...bind, new Date(q.until).toISOString()),
    db.prepare(`${select} AND t.status IN ('open','in_progress') AND t.due_at > ?${n + 1} ORDER BY t.due_at, a.name LIMIT 300`).bind(...bind, new Date(q.until).toISOString()),
    db.prepare(`${select} AND t.status = 'completed' AND t.completed_at >= ?${n + 1} ORDER BY t.completed_at DESC LIMIT 300`).bind(...bind, new Date(q.since).toISOString()),
    db.prepare(
      `SELECT u.id, u.name, SUM(t.status IN ('open','in_progress') AND COALESCE(t.due_at,'') <= ?1) AS pending, SUM(t.status = 'completed' AND t.completed_at >= ?2) AS done
       FROM tasks t JOIN users u ON u.id = t.owner_id JOIN accounts a ON a.id = t.account_id AND a.archived_at IS NULL WHERE t.type = 'follow_up_call' AND t.archived_at IS NULL AND u.status = 'active' GROUP BY u.id HAVING pending > 0 OR done > 0 ORDER BY u.name`,
    ).bind(new Date(q.until).toISOString(), new Date(q.since).toISOString()),
  ]);
  return c.json({ data: { due: due.results, later: later.results, done: done.results, team: boss ? team.results : [] } });
});

const OUTCOMES = { interested: "Interested", callback: "Call back", no_answer: "No answer", not_interested: "Not interested" } as const;

/** Records how a call went and, if there is a next date, puts the follow-up on the list for that day. */
leadRoutes.post("/calls/:id/outcome", async (c) => {
  const input = await parseJson(c, z.object({ outcome: z.enum(["interested", "callback", "no_answer", "not_interested"]), note: s(2000), next_at: z.iso.datetime({ offset: true }).optional() }));
  const user = c.get("user");
  const db = c.env.DB;
  const task = await db
    .prepare("SELECT t.id, t.title, t.description, t.account_id, t.contact_id, t.owner_id, t.status FROM tasks t WHERE t.id = ? AND t.type = 'follow_up_call' AND t.archived_at IS NULL")
    .bind(c.req.param("id"))
    .first<{ id: string; title: string; description: string | null; account_id: string; contact_id: string | null; owner_id: string; status: string }>();
  if (!task || (user.role === "rep" && task.owner_id !== user.id)) throw notFound("Call");
  if (task.status === "completed" || task.status === "cancelled") throw new ApiError(409, "already_logged", "This call has already been logged");
  if (input.outcome === "callback" && !input.next_at) throw new ApiError(400, "validation_error", "Choose when to call back");
  const t = now();
  const label = OUTCOMES[input.outcome];
  const status = input.outcome === "interested" ? "engaged" : input.outcome === "not_interested" ? "disqualified" : input.outcome === "callback" ? "contacted" : null;
  // Statuses this result must not overwrite: a later "call back" does not undo interest, and customers stay customers.
  const keep = input.outcome === "callback" ? "'engaged','qualified','active_customer'" : input.outcome === "interested" ? "'qualified','active_customer'" : "'active_customer'";
  await db.batch([
    db.prepare("UPDATE tasks SET status = 'completed', completed_at = ?1, outcome = ?2, updated_at = ?1 WHERE id = ?3").bind(t, input.note ? `${label}: ${input.note}` : label, task.id),
    activityStmt(db, { type: "call", subject: `Call: ${label}`, body: input.note || label, actorId: user.id, accountId: task.account_id, contactId: task.contact_id }),
    ...(status ? [db.prepare(`UPDATE accounts SET status = ?, updated_at = ? WHERE id = ? AND status NOT IN (${keep})`).bind(status, t, task.account_id)] : []),
    ...(input.outcome !== "no_answer" && task.contact_id ? [db.prepare("UPDATE contacts SET last_contacted_at = ?, updated_at = ? WHERE id = ?").bind(t, t, task.contact_id)] : []),
    ...(input.next_at && input.outcome !== "not_interested"
      ? [db.prepare(TASK_INSERT).bind(newId(), task.title, task.description, task.account_id, task.contact_id, new Date(input.next_at).toISOString(), task.owner_id, user.id, t, t)]
      : []),
  ]);
  return c.json({ data: { ok: true } });
});

/** One lead typed in by hand: the company, who to call, and a call on the chosen day. */
leadRoutes.post("/new", async (c) => {
  const input = await parseJson(c, z.object({
    company: z.string().trim().min(1, "Enter the company or person").max(200), person: s(100), phone: z.string().trim().max(40).refine((p) => !!normalizePhone(p), "Enter a phone number"),
    email: z.union([z.literal(""), z.email()]).default(""), category: s(100), note: s(2000), owner_id: z.string().max(60).optional(), due_at: z.iso.datetime({ offset: true }),
  }));
  const user = c.get("user");
  const db = c.env.DB;
  const phone = normalizePhone(input.phone)!;
  const n = normalizeName(input.company) || input.company.toLowerCase();
  const clash = await db
    .prepare("SELECT 1 AS x FROM accounts WHERE archived_at IS NULL AND name_normalized = ?1 UNION ALL SELECT 1 FROM contacts WHERE archived_at IS NULL AND phone_normalized = ?2 LIMIT 1")
    .bind(n, phone)
    .first();
  if (clash) throw new ApiError(409, "duplicate_lead", "A lead with this company name or phone number is already in the CRM");
  let owner = user.id;
  if (user.role !== "rep" && input.owner_id) {
    if (!(await db.prepare("SELECT 1 AS x FROM users WHERE id = ? AND status = 'active'").bind(input.owner_id).first())) throw notFound("User");
    owner = input.owner_id;
  }
  const accountId = newId();
  const contactId = newId();
  const t = now();
  const [first, ...rest] = (input.person || input.company).split(/\s+/);
  await db.batch([
    db.prepare("INSERT INTO accounts (id, name, name_normalized, industry, phone, email, lead_source, notes, owner_id, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,'manual',?,?,?,?,?)")
      .bind(accountId, input.company, n, input.category || null, input.phone, input.email || null, input.note || null, owner, user.id, t, t),
    db.prepare("INSERT INTO contacts (id, account_id, first_name, last_name, phone, phone_normalized, email, email_normalized, owner_id, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(contactId, accountId, first, rest.join(" ") || null, input.phone, phone, input.email || null, normalizeEmail(input.email), owner, user.id, t, t),
    db.prepare(TASK_INSERT).bind(newId(), `Call ${input.company}`.slice(0, 200), `Phone: ${input.phone}`, accountId, contactId, new Date(input.due_at).toISOString(), owner, user.id, t, t),
    auditStmt(db, { actorId: user.id, action: "create", entityType: "account", entityId: accountId, summary: `Added lead "${input.company}"`, ip: clientIp(c) }),
  ]);
  return c.json({ data: { id: accountId } }, 201);
});

// ─── Lead report: how far leads get, and what each agent's calls produced ───

/** Interested: any call logged as Interested, or a status that only comes after interest. */
const INTERESTED = `(a.status IN ('engaged','qualified','active_customer') OR EXISTS (SELECT 1 FROM tasks t WHERE t.account_id = a.id AND t.type = 'follow_up_call' AND t.status = 'completed' AND t.outcome LIKE 'Interested%'))`;
const CALLED = `EXISTS (SELECT 1 FROM tasks t WHERE t.account_id = a.id AND t.type = 'follow_up_call' AND t.status = 'completed')`;

/** Managers see everyone; a sales rep sees only their own leads and calls. */
leadRoutes.get("/report", async (c) => {
  const user = c.get("user");
  const q = z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }), category: z.string().max(100).optional() }).parse(c.req.query());
  const rep = user.role === "rep";
  const from = new Date(q.from).toISOString();
  const to = new Date(q.to).toISOString();
  const db = c.env.DB;
  const cat = q.category ?? "";
  // ?1 category ('' = all), ?2 the rep's id ('' = everyone)
  const mine = rep ? user.id : "";
  const [categories, agents, won] = await db.batch([
    db.prepare(
      `SELECT COALESCE(a.industry,'') AS category, COUNT(*) AS total, SUM(${CALLED} OR ${INTERESTED}) AS called, SUM(${INTERESTED}) AS interested,
         SUM(a.status = 'active_customer') AS customers, SUM(a.status = 'disqualified') AS lost
       FROM accounts a WHERE a.archived_at IS NULL AND (?1 = '' OR a.owner_id = ?1) GROUP BY 1 ORDER BY total DESC`,
    ).bind(mine),
    db.prepare(
      `SELECT u.id, u.name, COUNT(*) AS calls, SUM(t.outcome LIKE 'Interested%') AS interested, SUM(t.outcome LIKE 'Call back%') AS callback,
         SUM(t.outcome LIKE 'No answer%') AS no_answer, SUM(t.outcome LIKE 'Not interested%') AS not_interested
       FROM tasks t JOIN accounts a ON a.id = t.account_id AND a.archived_at IS NULL JOIN users u ON u.id = t.owner_id
       WHERE t.type = 'follow_up_call' AND t.status = 'completed' AND t.archived_at IS NULL AND t.completed_at >= ?3 AND t.completed_at <= ?4
         AND (?1 = '' OR a.industry = ?1) AND (?2 = '' OR t.owner_id = ?2) GROUP BY u.id ORDER BY calls DESC`,
    ).bind(cat, mine, from, to),
    db.prepare(
      `SELECT o.owner_id AS id, u.name, COUNT(*) AS won, SUM(COALESCE(o.amount_minor,0)) AS value_minor
       FROM opportunities o JOIN accounts a ON a.id = o.account_id JOIN users u ON u.id = o.owner_id
       WHERE o.stage = 'closed_won' AND o.archived_at IS NULL AND o.closed_at >= ?3 AND o.closed_at <= ?4
         AND (?1 = '' OR a.industry = ?1) AND (?2 = '' OR o.owner_id = ?2) GROUP BY o.owner_id`,
    ).bind(cat, mine, from, to),
  ]);
  return c.json({ data: { categories: categories.results, agents: agents.results, won: won.results } });
});
