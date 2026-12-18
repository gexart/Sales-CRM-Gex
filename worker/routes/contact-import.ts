// Bulk contacts from a CSV. The same request previews (commit: false) and imports (commit: true), so what was
// previewed is what gets saved. Rows go in with one INSERT … FROM json_each per table, which keeps a large file
// within the database's per-request query limit.
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env";
import { contactSchema } from "../../shared/schemas";
import { ApiError, parseJson } from "../lib/http";
import { auditStmt } from "../lib/audit-log";
import { clientIp } from "../lib/auth";
import { scopeClause } from "../lib/entity";
import { newId, normalizeEmail, normalizeName, normalizePhone, now } from "../lib/util";
import { accounts } from "../entities";
import { parseCsv } from "./imports";

export const contactImportRoutes = new Hono<AppEnv>();

const MAX_ROWS = 1000;
const input = z.object({ csv: z.string().min(1, "The file is empty").max(1_000_000, "File too large (1 MB max)"), commit: z.boolean().default(false), create_accounts: z.boolean().default(true) });

/** Accepted column headings, including those in Google and Outlook contact exports. */
const COLUMNS = {
  name: ["name", "fullname", "contactname", "displayname"],
  first_name: ["firstname", "givenname"],
  last_name: ["lastname", "surname", "familyname"],
  email: ["email", "emailaddress", "mail", "email1value"],
  phone: ["phone", "mobile", "mobilephone", "phonenumber", "contactnumber", "telephone", "phone1value"],
  job_title: ["jobtitle", "title", "designation", "position", "organizationtitle"],
  company: ["company", "account", "accountname", "organisation", "organization", "organizationname", "business"],
  notes: ["notes", "remarks", "comments"],
} as const;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

contactImportRoutes.get("/template.csv", () =>
  new Response("Name,Email,Phone,Job title,Company,Notes\nAsha Roy,asha@example.com,+91 98300 00000,Director,Example Hospital,Met at the expo\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="gexart-contacts-template.csv"' },
  }),
);

interface Row { row: number; status: "valid" | "duplicate" | "error"; name: string; email: string; phone: string; company: string; note: string; data?: Record<string, unknown> }

contactImportRoutes.post("/", async (c) => {
  const body = await parseJson(c, input);
  const user = c.get("user");
  const db = c.env.DB;
  const [head, ...lines] = parseCsv(body.csv);
  if (!head || !lines.length) throw new ApiError(400, "validation_error", "The file needs a header row and at least one contact");
  if (lines.length > MAX_ROWS) throw new ApiError(400, "validation_error", `Import up to ${MAX_ROWS} contacts at a time`);
  const headings = head.map(norm);
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, headings.findIndex((h) => (names as readonly string[]).includes(h))])) as Record<keyof typeof COLUMNS, number>;
  if (at.name < 0 && at.first_name < 0) throw new ApiError(400, "validation_error", "The file needs a Name (or First name) column");

  const rows: Row[] = lines.map((cells, i) => {
    const get = (k: keyof typeof COLUMNS) => (at[k] >= 0 ? (cells[at[k]] ?? "").trim() : "");
    const [first = "", ...rest] = get("first_name") ? [get("first_name"), get("last_name")] : get("name").split(/\s+/);
    const raw = { first_name: first, last_name: rest.join(" ").trim(), job_title: get("job_title"), email: get("email"), phone: get("phone"), notes: get("notes") };
    const base = { row: i + 2, name: `${raw.first_name} ${raw.last_name}`.trim(), email: raw.email, phone: raw.phone, company: get("company").slice(0, 150) };
    const parsed = contactSchema.safeParse(raw);
    if (!parsed.success) return { ...base, status: "error", note: parsed.error.issues.map((x) => `${x.path.join(".").replace(/_/g, " ")}: ${x.message}`).join("; ") };
    return { ...base, status: "valid", note: "", data: parsed.data as Record<string, unknown> };
  });

  // Duplicates: the same email or phone already in the CRM, or twice in this file.
  const valid = () => rows.filter((r) => r.status === "valid");
  const emails = valid().map((r) => normalizeEmail(r.email)).filter(Boolean);
  const phones = valid().map((r) => normalizePhone(r.phone)).filter(Boolean);
  const known = await db
    .prepare("SELECT email_normalized AS e, phone_normalized AS p FROM contacts WHERE archived_at IS NULL AND (email_normalized IN (SELECT value FROM json_each(?)) OR phone_normalized IN (SELECT value FROM json_each(?)))")
    .bind(JSON.stringify(emails), JSON.stringify(phones))
    .all<{ e: string | null; p: string | null }>();
  const inCrm = new Set(known.results.flatMap((k) => [k.e && `e:${k.e}`, k.p && `p:${k.p}`]));
  const seen = new Set<string>();
  for (const r of valid()) {
    const e = normalizeEmail(r.email);
    const p = normalizePhone(r.phone);
    const keys = [e ? `e:${e}` : "", p ? `p:${p}` : ""].filter(Boolean);
    if (keys.some((k) => inCrm.has(k))) (r.status = "duplicate"), (r.note = "Already in contacts (same email or phone)");
    else if (keys.some((k) => seen.has(k))) (r.status = "duplicate"), (r.note = "Repeated in this file");
    else keys.forEach((k) => seen.add(k));
  }

  // Companies: link to an account this person can see; otherwise make one if asked.
  const names = [...new Set(valid().map((r) => normalizeName(r.company)).filter(Boolean))];
  const scope = scopeClause(accounts, user);
  const found = await db
    .prepare(`SELECT t.id, t.name_normalized AS n, ${scope ? scope.sql : "1"} AS mine FROM accounts t WHERE t.archived_at IS NULL AND t.name_normalized IN (SELECT value FROM json_each(?))`)
    .bind(...(scope?.params ?? []), JSON.stringify(names))
    .all<{ id: string; n: string; mine: number }>();
  const accountId = new Map<string, string>();
  const hidden = new Set<string>();
  for (const a of found.results) a.mine ? accountId.set(a.n, a.id) : hidden.add(a.n);
  const newAccounts: { id: string; name: string; n: string }[] = [];
  for (const r of valid()) {
    const n = normalizeName(r.company);
    if (!n) continue;
    if (accountId.has(n)) r.data!.account_id = accountId.get(n);
    else if (hidden.has(n)) r.note = "Company belongs to a colleague, so it is not linked";
    else if (body.create_accounts) {
      const id = newId();
      accountId.set(n, id);
      newAccounts.push({ id, name: r.company, n });
      r.data!.account_id = id;
      r.note = "New company will be added";
    } else r.note = "Company not found, so it is not linked";
  }

  const counts = { valid: valid().length, duplicate: rows.filter((r) => r.status === "duplicate").length, error: rows.filter((r) => r.status === "error").length, accounts: newAccounts.length };
  if (!body.commit) return c.json({ data: { counts, rows: rows.map(({ data: _, ...r }) => r) } });
  if (!counts.valid) throw new ApiError(400, "validation_error", "There is nothing new to import in this file");

  const t = now();
  const people = valid().map((r) => ({ ...r.data, id: newId(), email_normalized: normalizeEmail(r.email), phone_normalized: normalizePhone(r.phone) }));
  const cols = ["id", "account_id", "first_name", "last_name", "job_title", "email", "email_normalized", "phone", "phone_normalized", "notes"];
  await db.batch([
    db.prepare(
      `INSERT INTO accounts (id, name, name_normalized, owner_id, created_by, created_at, updated_at)
       SELECT json_extract(value,'$.id'), json_extract(value,'$.name'), json_extract(value,'$.n'), ?1, ?1, ?2, ?2 FROM json_each(?3)`,
    ).bind(user.id, t, JSON.stringify(newAccounts)),
    db.prepare(
      `INSERT INTO contacts (${cols.join(", ")}, status, owner_id, created_by, created_at, updated_at)
       SELECT ${cols.map((k) => `json_extract(value,'$.${k}')`).join(", ")}, 'new', ?1, ?1, ?2, ?2 FROM json_each(?3)`,
    ).bind(user.id, t, JSON.stringify(people)),
    auditStmt(db, { actorId: user.id, action: "import", entityType: "contact", entityId: null, summary: `Imported ${people.length} contact(s) and ${newAccounts.length} new account(s) from CSV`, ip: clientIp(c) }),
  ]);
  return c.json({ data: { counts, created: people.length } }, 201);
});
