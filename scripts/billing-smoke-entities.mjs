// Two billing businesses stay apart, share customers, and respect per-person access.
// Usage: node scripts/billing-smoke-entities.mjs [baseUrl]
// Creates uniquely-named users, parties and invoices each run (local dev database only).
const BASE = process.argv[2] ?? "http://localhost:5173";
const ADMIN = { email: process.env.SMOKE_ADMIN_EMAIL ?? "admin@gexart.test", password: process.env.SMOKE_ADMIN_PASSWORD ?? "LocalDevOnly-2026" };
const run = Date.now().toString(36);
const PW = "Smoke-Pass-2026!x";
let failures = 0;

function client() {
  let cookie = "";
  const call = async (method, path, body, extra) => {
    const res = await fetch(`${BASE}/api/v1${path}`, {
      method,
      headers: { "content-type": "application/json", "x-requested-with": "gexart-crm", cookie, ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return {
    call,
    cookie: () => cookie,
    get: (p) => call("GET", p),
    post: (p, b = {}) => call("POST", p, b),
    put: (p, b = {}) => call("PUT", p, b),
    del: (p) => call("DELETE", p),
    login: async (email, password) => (await call("POST", "/auth/login", { email, password })).status === 200,
  };
}
function check(name, cond, extra) {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}`, extra === undefined ? "" : JSON.stringify(extra).slice(0, 300));
  }
}

for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${BASE}/api/v1/health`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 2000));
}

const withEntity = (c, id) => {
  const h = { "X-Company-Id": id };
  return { get: (p) => c.call("GET", p, undefined, h), post: (p, b = {}) => c.call("POST", p, b, h), put: (p, b = {}) => c.call("PUT", p, b, h), del: (p) => c.call("DELETE", p, undefined, h) };
};

const admin = client();
if (!(await admin.login(ADMIN.email, ADMIN.password))) { console.log("admin login failed"); process.exit(1); }
const prop = withEntity(admin, "default"), pvt = withEntity(admin, "pvt");
const today = new Date().toISOString().slice(0, 10);
await admin.put("/billing-access/default-entity", { entity: "default" });

console.log("Switching");
const me = (await admin.get("/billing-access/me")).body.data;
check("admin has both businesses", me.entities.join() === "default,pvt" && me.defaultEntity === "default", me);
const a = await prop.get("/billing/sales/invoices"), b = await pvt.get("/billing/sales/invoices");
check("both open", a.status === 200 && b.status === 200, [a.status, b.status, b.body]);
check("unknown business refused", (await withEntity(admin, "zzz").get("/billing/sales/invoices")).status === 400);
const units = (await pvt.get("/billing/masters/units")).body.units;
const items = (await pvt.get("/billing/masters/items?limit=5")).body.items;
check("new business has units and copied products", units.length > 0 && items.length > 0, [units.length, items?.length]);

console.log("Shared customers");
const mkParty = async (on, extra = {}) => (await on.post("/billing/masters/parties", { name: `Ent ${run} ${Math.random().toString(36).slice(2, 6)}`, type: "CUSTOMER", stateCode: "19", ...extra })).body.party;
const both = await mkParty(prop);
check("new customer is in both", (await pvt.get(`/billing/masters/parties/${both.id}`)).status === 200);
const only = await mkParty(pvt, { entities: ["pvt"] });
check("ticked one only", (await prop.get(`/billing/masters/parties/${only.id}`)).status === 404);
await pvt.put(`/billing/masters/parties/${both.id}`, { name: `Renamed ${run}` });
check("an edit reaches the other", (await prop.get(`/billing/masters/parties/${both.id}`)).body.name === `Renamed ${run}`);

console.log("Separate books");
const unit = units[0];
const item = items[0];
const invoice = (partyId) => ({ partyId, partyName: `Renamed ${run}`, date: today, dueDate: today, paymentMode: "CREDIT", items: [{ itemId: item.id, name: item.name, quantityThousandths: 1000, unitId: item.unitId ?? item.unit_id ?? unit.id, unitPricePaise: 100000, taxRatePercent: 18 }], notifyCustomer: false, autoRemind: false });
const peek = (await pvt.get(`/billing/next-number?type=INVOICE&date=${today}`)).body.number;
const made = (await pvt.post("/billing/sales/invoices", invoice(both.id))).body;
const inv = made.invoice;
check("private limited invoice uses its own series", inv?.invoiceNo?.startsWith("GXPL/") && inv.invoiceNo === peek, [inv?.invoiceNo, peek, made]);
check("quotation number has its own tag", (await pvt.get("/billing/next-number?type=QUOTATION")).body.number?.startsWith("PLQT/"));
check("not visible in the proprietorship", (await prop.get(`/billing/sales/invoices/${inv.id}`)).status === 404);
const mine = (await prop.get(`/billing/sales/invoices?partyId=${both.id}`)).body;
check("proprietorship shows nothing billed to them", (mine.invoices ?? []).length === 0, mine.totals);
const token = (await pvt.get(`/billing/sales/invoices/${inv.id}`)).body.invoice.shareToken;
if (token) check("customer link opens", (await client().get(`/public/invoice/${token}`)).status === 200);
const pdf = await fetch(`${BASE}/api/v1/billing/sales/invoices/${inv.id}/pdf?entity=pvt`, { headers: { cookie: admin.cookie() } });
check("PDF downloads by link", pdf.status === 200, pdf.status);

console.log("Per-person access");
const roles = (await admin.get("/billing-access/roles")).body.data;
const roleId = (n) => roles.find((r) => r.name === n).id;
const mk = async (key, role, entities) => {
  const email = `${key}.${run}@gexart.test`;
  const id = (await admin.post("/users", { email, name: `${key} ${run}`, role: "rep", password: PW, send_welcome: false })).body.data.id;
  const r = await admin.put(`/billing-access/users/${id}`, { roleId: roleId(role), extra: [], denied: [], entities });
  const c = client();
  await c.login(email, PW);
  return { id, c, status: r.status };
};
const onlyPvt = await mk("onlypvt", "Billing Agent", ["pvt"]);
const onlyProp = await mk("onlyprop", "Billing Agent", ["default"]);
const none = await mk("noent", "Billing Agent", []);
const m1 = (await onlyPvt.c.get("/billing-access/me")).body.data;
check("one business only", m1.entities.join() === "pvt", m1);
check("opens theirs without choosing", (await onlyPvt.c.get("/billing/sales/invoices")).status === 200);
check("refused the other", (await withEntity(onlyPvt.c, "default").get("/billing/sales/invoices")).status === 403);
check("refused the other PDF", (await onlyProp.c.get(`/billing/sales/invoices/${inv.id}/pdf?entity=pvt`)).status === 403);
check("neither: no billing", (await none.c.get("/billing/sales/invoices")).status === 403);
const self = (await admin.get("/billing-access/users")).body.data.find((u) => u.email === ADMIN.email);
const lock = await admin.put(`/billing-access/users/${self.id}`, { roleId: null, extra: [], denied: [], entities: [] });
const others = (await admin.get("/billing-access/users")).body.data.filter((u) => u.crm_role === "admin" && u.status === "active").length;
if (others === 1) check("last administrator cannot be shut out", lock.status === 409, lock);
check("only an administrator changes the default", (await onlyPvt.c.put("/billing-access/default-entity", { entity: "pvt" })).status === 403);

console.log("Invoice requests");
const exec = await mk("reqr", "Billing Agent", ["default", "pvt"]);
const onlyApprover = await mk("appr", "Finance Manager", ["default"]);
await admin.put("/billing-access/default-entity", { entity: "pvt" });
const ask = (await exec.c.post("/billing/sales/invoices", invoice(both.id))).body;
check("request goes to the default business", ask.pending === true, ask);
const listed = (await admin.get("/billing-access/approvals?status=pending")).body.data.find((x) => x.requested_by === exec.id);
check("approval shows private limited", listed?.entity === "pvt", listed);
check("approver without access cannot see it", !(await onlyApprover.c.get("/billing-access/approvals?status=pending")).body.data.some((x) => x.id === listed?.id));
const ok = await admin.post(`/billing-access/approvals/${listed.id}/approve`, { entity: "default" });
check("approver can move it to the other business", ok.status === 200 && ok.body.data.entity === "default" && !ok.body.data.invoiceNo.startsWith("GXPL/"), ok.body);
const chosen = await withEntity(exec.c, "default").post("/billing/sales/invoices", invoice(both.id));
const l2 = (await admin.get("/billing-access/approvals?status=pending")).body.data.find((x) => x.requested_by === exec.id);
check("requester can pick the other business", chosen.body.pending === true && l2?.entity === "default", l2);
if (l2) await admin.post(`/billing-access/approvals/${l2.id}/reject`, { reason: "smoke test" });
await admin.put("/billing-access/default-entity", { entity: "default" });

console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
