// Local server only: contact import, lead import, daily calls and follow-ups. Usage: node scripts/leads-smoke.mjs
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
const anon = client(), admin = client(), rep = client();
if ((await admin.login(ADMIN.email, ADMIN.password)).status !== 200) process.exit(1);
const email = `caller.${run}@gexart.test`;
const repId = (await admin.call("POST", api("/users"), { body: { email, name: `Caller ${run}`, role: "rep", password: PW, send_welcome: false } })).body.data.id;
await rep.login(email, PW);
const due = new Date().toISOString();
const range = `since=${encodeURIComponent(new Date(Date.now() - 86400e3).toISOString())}&until=${encodeURIComponent(new Date(Date.now() + 60e3).toISOString())}`;

console.log("Contact import");
const csv = `Name,Email,Phone,Company\nAsha ${run},a.${run}@x.test,98${String(Date.now()).slice(-8)},Acme ${run}\nAsha again,a.${run}@x.test,,\nBad,not-an-email,,`;
const pre = await admin.call("POST", api("/imports/contacts"), { body: { csv } });
check("preview sorts rows", pre.body.data.counts.valid === 1 && pre.body.data.counts.duplicate === 1 && pre.body.data.counts.error === 1, pre.body);
check("imports them", (await admin.call("POST", api("/imports/contacts"), { body: { csv, commit: true } })).status === 201);
check("a second run adds nothing", (await admin.call("POST", api("/imports/contacts"), { body: { csv } })).body.data.counts.valid === 0);

console.log("Lead import and assignment are for managers");
const lead = { company: `Lead Co ${run}`, people: [{ name: "Ravi Sen", phone: "9000000001" }], phones: ["9000000001"], emails: [] };
check("rep cannot import or assign", (await rep.call("POST", api("/leads/accounts"), { body: { leads: [lead], commit: true } })).status === 403 && (await rep.call("POST", api("/leads/calls"), { body: { agents: [repId], per_agent: 1, due_at: due } })).status === 403);
check("admin imports a lead", (await admin.call("POST", api("/leads/accounts"), { body: { leads: [lead], commit: true } })).body.data.counts.accounts === 1);
check("again adds nothing", (await admin.call("POST", api("/leads/accounts"), { body: { leads: [lead], commit: true } })).body.data.counts.contacts === 0);
const given = await admin.call("POST", api("/leads/calls"), { body: { agents: [repId], per_agent: 3, due_at: due } });
check("rep is given 3 calls", given.body.data.assigned[0].count === 3, given.body);

console.log("The rep's day");
let day = (await rep.call("GET", api(`/leads/today?${range}&who=all`))).body.data;
check("sees only their own 3 calls", day.due.length === 3 && day.team.length === 0, [day.due.length]);
const [one, two] = day.due;
const next = new Date(Date.now() + 2 * 86400e3).toISOString();
const log = (who, id, body) => who.call("POST", api(`/leads/calls/${id}/outcome`), { body });
check("call back needs a date", (await log(rep, one.id, { outcome: "callback" })).status === 400);
check("logs a call back", (await log(rep, one.id, { outcome: "callback", note: "after lunch", next_at: next })).status === 200);
check("cannot log it twice", (await log(rep, one.id, { outcome: "interested" })).status === 409);
await log(rep, two.id, { outcome: "not_interested" });
day = (await rep.call("GET", api(`/leads/today?${range}`))).body.data;
check("one left, one follow-up, two done", day.due.length === 1 && day.later.length === 1 && day.done.length === 2, [day.due.length, day.later.length, day.done.length]);
check("follow-up shows last note", day.later[0].last_note === "after lunch", day.later[0]);
const added = { company: `Hand Lead ${run}`, person: "Mou Das", phone: `97${String(Date.now()).slice(-8)}`, due_at: due, owner_id: "someone-else" };
check("rep adds a lead for themselves", (await rep.call("POST", api("/leads/new"), { body: added })).status === 201);
check("same lead again is refused", (await rep.call("POST", api("/leads/new"), { body: added })).status === 409);
check("it is on today's list", (await rep.call("GET", api(`/leads/today?${range}`))).body.data.due.length === 2);
const mine = (await admin.call("POST", api("/leads/new"), { body: { company: `Admin Lead ${run}`, phone: `96${String(Date.now()).slice(-8)}`, due_at: due } })).status;
const adminCall = (await admin.call("GET", api(`/leads/today?${range}`))).body.data.due[0];
check("rep cannot log someone else's call", mine === 201 && (await log(rep, adminCall.id, { outcome: "interested" })).status === 404);
check("signed out sees nothing", (await anon.call("GET", api(`/leads/today?${range}`))).status === 401);
console.log("Lead report");
const report = async (who) => (await who.call("GET", api(`/leads/report?${range.replace("since", "from").replace("until", "to")}`))).body.data;
const hot = (await admin.call("POST", api("/leads/new"), { body: { company: `Hot Lead ${run}`, phone: `95${String(Date.now()).slice(-8)}`, due_at: due, owner_id: repId } })).body.data.id;
const callFor = async () => (await rep.call("GET", api(`/leads/today?${range.replace(/until=.*/, `until=${encodeURIComponent(next)}`)}`))).body.data;
const find = (d) => [...d.due, ...d.later].find((x) => x.account_id === hot);
await log(rep, find(await callFor()).id, { outcome: "interested", next_at: next });
await log(rep, find(await callFor()).id, { outcome: "callback", next_at: next });
check("a later call back keeps the lead interested", (await admin.call("GET", api(`/accounts/${hot}`))).body.data.status === "engaged");
const r = await report(rep);
const me = r.agents.find((a) => a.id === repId);
check("rep sees only their own figures", r.agents.length === 1 && me.calls === 4 && me.interested === 1 && me.callback === 2 && me.not_interested === 1, r.agents);
const all = await report(admin);
const sum = (k) => all.categories.reduce((n, x) => n + x[k], 0);
check("funnel narrows at each step", sum("total") >= sum("called") && sum("called") >= sum("interested") && sum("interested") >= sum("customers") && sum("interested") >= 1, [sum("total"), sum("called"), sum("interested"), sum("customers")]);
console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
