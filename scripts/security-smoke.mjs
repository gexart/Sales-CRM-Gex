// Hostile-behaviour checks against a LOCAL dev server only: sign-in brute force, missing auth, CSRF, privilege and
// cross-business escalation, injection, forged tokens. Usage: node scripts/security-smoke.mjs
const BASE = "http://localhost:5173";
const ADMIN = { email: process.env.SMOKE_ADMIN_EMAIL ?? "admin@gexart.test", password: process.env.SMOKE_ADMIN_PASSWORD ?? "LocalDevOnly-2026" };
const run = Date.now().toString(36), PW = "Smoke-Pass-2026!x";
let failures = 0;
const check = (name, ok, extra) => { if (!ok) failures++; console.log(`  ${ok ? "✓" : "✗"} ${name}`, ok || extra === undefined ? "" : JSON.stringify(extra).slice(0, 200)); };
function client() {
  let cookie = "";
  const call = async (method, path, { body, headers = {}, raw } = {}) => {
    const res = await fetch(`${BASE}${path}`, { method, headers: { "content-type": "application/json", "x-requested-with": "gexart-crm", cookie, ...headers }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, body: json, text, headers: res.headers, setCookie: set };
  };
  return { call, login: (email, password) => call("POST", "/api/v1/auth/login", { body: { email, password } }), get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
}
const api = (p) => `/api/v1${p}`;
const anon = client(), admin = client();
const signin = await admin.login(ADMIN.email, ADMIN.password);
if (signin.status !== 200) { console.log("admin sign-in failed", signin.status, signin.text); process.exit(1); }

console.log("Session cookie");
check("HttpOnly, Secure, SameSite", /httponly/i.test(signin.setCookie) && /secure/i.test(signin.setCookie) && /samesite=lax/i.test(signin.setCookie), signin.setCookie);

console.log("Without signing in");
const paths = ["/users", "/users/me", "/accounts", "/contacts", "/opportunities", "/calls", "/assets", "/dashboard", "/search?q=a", "/audit-logs", "/integrations", "/settings/config", "/app-releases", "/notifications", "/devices", "/imports", "/imports/export/accounts", "/billing/sales/invoices", "/billing/masters/parties", "/billing/reports/gstr1", "/billing/settings/billing", "/billing/next-number?type=INVOICE", "/billing-access/me", "/billing-access/users", "/billing-access/approvals", "/billing-access/audit", "/billing-access/drafts", "/billing-access/attachments?entityType=invoice&entityId=x", "/billing-access/recurring", "/billing-access/import/status", "/device/ping", "/device/notifications", "/device/harvey/do-not-contact"];
const open = [];
for (const p of paths) { const r = await anon.call("GET", api(p)); if (r.status !== 401) open.push(`${p}=${r.status}`); }
check(`${paths.length} private addresses all answer 401`, !open.length, open);
const sneaky = [];
for (const p of ["/api/v1/billing//sales/invoices", "/api/v1//billing/sales/invoices", "/api/v1/billing/sales/invoices/", "/api/v1/billing/sales%2Finvoices", "/api/v1/billing/sales/invoices%0A", "/api/v1/BILLING/sales/invoices", "/api/v1/public/../billing/sales/invoices", "/api/v1/auth/%2e%2e/users", "/api/v1/users%0d%0a"]) {
  const r = await anon.call("GET", p);
  if (r.status === 200 && /"(invoices|data)"\s*:\s*\[/.test(r.text)) open.push(p), sneaky.push(p);
}
check("twisted addresses give nothing away", !sneaky.length, sneaky);
check("first-run setup is closed", (await anon.call("POST", api("/auth/setup"), { body: { name: "x", email: `evil.${run}@gexart.test`, password: PW } })).status === 403);
check("webhooks reject unsigned calls", (await anon.call("POST", api("/webhooks/resend"), { body: { type: "email.bounced" } })).status === 401 && (await anon.call("POST", api("/webhooks/brevo?token=guess"), { body: {} })).status === 401);
check("forged device token refused", (await anon.call("GET", api("/device/ping"), { headers: { authorization: "Bearer gxd_forged" } })).status === 401);
check("forged session refused", (await anon.call("GET", api("/users/me"), { headers: { cookie: "gx_session=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" } })).status === 401);
check("guessed invoice link gives nothing", (await anon.call("GET", api(`/public/invoice/${"A".repeat(32)}`))).status === 404);
check("forged app-download link refused", (await anon.call("GET", api("/dl/android/x?exp=9999999999&sig=abc"))).status === 403);
check("forged password-reset link refused", (await anon.call("POST", api("/auth/reset"), { body: { token: "a".repeat(43), password: PW } })).status === 400);

console.log("Cross-site requests");
check("write without the app header refused", (await admin.call("POST", api("/users/me"), { headers: { "x-requested-with": "" }, body: {} })).status === 403);
check("write from another website refused", (await admin.call("PATCH", api("/users/me"), { headers: { origin: "https://evil.example" }, body: {} })).status === 403);
check("no cross-origin permission given", !(await anon.call("OPTIONS", api("/users"), { headers: { origin: "https://evil.example" } })).headers.get("access-control-allow-origin"));

console.log("A low-level user trying to climb");
const mkUser = async (key, extra = {}) => {
  const email = `${key}.${run}@gexart.test`;
  const id = (await admin.call("POST", api("/users"), { body: { email, name: `${key} ${run}`, role: "rep", password: PW, send_welcome: false } })).body.data.id;
  const c = client();
  await c.login(email, PW);
  return { id, c, email, ...extra };
};
const rep = await mkUser("sec-rep");
const denied = [];
for (const [m, p, body] of [["GET", "/integrations"], ["GET", "/settings/config"], ["PUT", "/settings/config", {}], ["POST", "/users", { email: "a@b.test", name: "a", role: "admin", password: PW }], ["PATCH", `/users/${rep.id}`, { role: "admin" }], ["DELETE", `/users/${rep.id}`], ["GET", "/billing/sales/invoices"], ["GET", "/billing-access/users"], ["PUT", `/billing-access/users/${rep.id}`, { roleId: null, extra: [], denied: [] }], ["PUT", "/billing-access/default-entity", { entity: "pvt" }], ["GET", "/audit-logs"], ["POST", "/app-releases/sync", {}], ["GET", "/autopilot/overview"]]) {
  const r = await rep.c.call(m, api(p), { body });
  if (r.status !== 403) denied.push(`${m} ${p}=${r.status}`);
}
check("every administrator action answers 403", !denied.length, denied);
const me = await rep.c.call("PATCH", api("/users/me"), { body: { name: "x y", role: "admin", status: "active" } });
check("cannot make themselves administrator", (await rep.c.call("GET", api("/users/me"))).body.data.role === "rep", me.body);

console.log("One business reaching into the other");
const roles = (await admin.call("GET", api("/billing-access/roles"))).body.data;
const fin = roles.find((r) => r.name === "Finance Manager").id;
const pvtOnly = await mkUser("sec-pvt");
await admin.call("PUT", api(`/billing-access/users/${pvtOnly.id}`), { body: { roleId: fin, extra: [], denied: [], entities: ["pvt"] } });
const leaks = [];
const tries = [
  ["header", "/billing/sales/invoices", { "X-Company-Id": "default" }],
  ["query", "/billing/sales/invoices?entity=default", {}],
  ["export", "/billing/accounting/tally-xml?entity=default", {}],
  ["recurring", "/billing-access/recurring", { "X-Company-Id": "default" }],
  ["drafts", "/billing-access/drafts", { "X-Company-Id": "default" }],
];
for (const [n, p, headers] of tries) { const r = await pvtOnly.c.call("GET", api(p), { headers }); if (r.status !== 403) leaks.push(`${n}=${r.status}`); }
check("header and link tricks are refused", !leaks.length, leaks);
// The engine's older header is simply ignored: the answer is still this person's own business.
const own = await pvtOnly.c.call("GET", api("/billing/sales/invoices?limit=5"));
const oldHeader = await pvtOnly.c.call("GET", api("/billing/sales/invoices?limit=5"), { headers: { "X-Business-Id": "default" } });
check("the older business header changes nothing", own.status === 200 && oldHeader.text === own.text, oldHeader.status);
const theirs = (await admin.call("GET", api("/billing/sales/invoices?limit=1"), { headers: { "X-Company-Id": "default" } })).body.invoices[0];
const viaOld = await pvtOnly.c.call("GET", api(`/billing/sales/invoices/${theirs.id}`), { headers: { "X-Business-Id": "default" } });
check("the other business's invoice id is not found", viaOld.status === 404, viaOld.status);
pvtOnly.c.cookie += "; gx_entity=default";
const cookieTry = await pvtOnly.c.call("GET", api(`/billing/sales/invoices/${theirs.id}`));
check("a forged business cookie is ignored", cookieTry.status === 404, cookieTry.status);

console.log("Injection");
const evil = ["' OR '1'='1", "\"; DROP TABLE users; --", "%' UNION SELECT password_hash FROM users --"];
const bad = [];
for (const q of evil) for (const p of [`/billing/sales/invoices?search=${encodeURIComponent(q)}`, `/billing/masters/parties?search=${encodeURIComponent(q)}`, `/search?q=${encodeURIComponent(q)}`, `/accounts?q=${encodeURIComponent(q)}`]) {
  const r = await admin.call("GET", api(p));
  if (r.status >= 500 || /password_hash|SQLITE/i.test(r.text)) bad.push(`${p}=${r.status}`);
}
check("search boxes treat hostile text as text", !bad.length, bad);
check("users table still there", (await admin.call("GET", api("/users"))).body.data.length > 0);
const garbage = await admin.call("POST", api("/billing/sales/invoices"), { raw: "{not json" });
check("broken input gives a plain error, no internals", garbage.status < 500 && !/at .*\.ts:|stack/i.test(garbage.text), [garbage.status, garbage.text.slice(0, 150)]);

console.log("Uploaded files");
const upload = async (path, field, type, extra = {}) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  form.set(field, new Blob(["<script>alert(1)</script>"], { type }), "x.bin");
  return (await fetch(`${BASE}${api(path)}`, { method: "POST", headers: { "x-requested-with": "gexart-crm", cookie: admin.cookie }, body: form })).status;
};
const meta = { started_at: new Date().toISOString() };
check("a web page cannot be uploaded as a recording", (await upload("/calls/upload", "audio", "text/html", meta)) === 400 && (await upload("/calls/upload", "audio", "audio/x, text/html", meta)) === 400);
check("or as a sales file", (await upload("/assets/upload", "file", "text/html")) === 400 && (await upload("/assets/upload", "file", "image/svg+xml")) === 400);
check("or as a billing attachment", (await upload("/billing-access/attachments", "file", "image/svg+xml", { entity_type: "invoice", entity_id: "x" })) === 400);

console.log("Signing out and disabling");
const gone = await mkUser("sec-gone");
const kept = gone.c.cookie;
await gone.c.call("POST", api("/auth/logout"), { body: {} });
gone.c.cookie = kept;
check("a signed-out session cannot be replayed", (await gone.c.call("GET", api("/users/me"))).status === 401);
const two = await mkUser("sec-two"), other = client();
await other.login(two.email, PW);
await two.c.call("PATCH", api("/users/me"), { body: { password: `${PW}-new` } });
check("changing your password signs out other devices", (await other.call("GET", api("/users/me"))).status === 401);
check("and keeps this one signed in", (await two.c.call("GET", api("/users/me"))).status === 200);

console.log("Brute force");
const target = await mkUser("sec-brute");
const guess = client();
let lockedAt = 0;
for (let i = 1; i <= 15 && !lockedAt; i++) if ((await guess.login(target.email, `wrong-${i}`)).status === 429) lockedAt = i;
check("guessing is stopped after 8 wrong tries", lockedAt === 9, lockedAt);
check("the right password is refused while locked", (await guess.login(target.email, PW)).status === 429);
const t = async (email) => { const s = performance.now(); await guess.login(email, "nope-nope-nope"); return performance.now() - s; };
const known = [], unknown = [];
for (let i = 0; i < 4; i++) { const u = await mkUser(`sec-time${i}`); known.push(await t(u.email)); unknown.push(await t(`nobody${i}.${run}@gexart.test`)); }
const mid = (a) => a.sort((x, y) => x - y)[2];
console.log(`    wrong password for a real account ${mid(known).toFixed(0)} ms, for no account ${mid(unknown).toFixed(0)} ms`);
check("timing does not reveal who has an account", mid(unknown) > mid(known) * 0.6, [mid(known), mid(unknown)]);
let spray = 0;
for (let i = 0; i < 40 && !spray; i++) if ((await guess.login(`spray${i}.${run}@gexart.test`, "Password123")).status === 429) spray = i + 1;
check("spraying many accounts from one address is stopped", spray > 0, "never limited");

console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
