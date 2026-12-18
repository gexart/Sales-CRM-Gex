// Turns rows of a lead spreadsheet (trade-show lists and the like) into one lead per company. Such files are
// messy: numbers in any "contact" column, websites under "comments", columns shifted. So phones, emails and
// websites are recognised by what they look like, not by which column they sit in.
export interface LeadPerson { name: string; designation: string; phone: string; email: string }
export interface Lead {
  company: string; people: LeadPerson[]; phones: string[]; emails: string[];
  website: string; address: string; city: string; state: string; country: string; category: string;
}
export interface Sheet { name: string; rows: string[][] }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const COLUMNS = {
  company: ["business", "company", "companyname", "account", "accountname", "organisation", "organization"],
  person: ["name", "contactname", "contactperson", "fullname"],
  designation: ["designation", "jobtitle", "title", "position"],
  address: ["address"], city: ["city"], state: ["state"], country: ["country"],
  category: ["finalcategory", "segregatedcategory", "category", "industry"],
} as const;
/** Columns that never hold a phone, email or website. */
const PLAIN = ["sourcefile", "sourcerow", "date", "zip", "pincode", "postalcode"];

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const WEB = /\b(https?:\/\/[^\s,;]+|www\.[^\s,;]+)/i;

export function phonesIn(cell: string): string[] {
  const out: string[] = [];
  for (const part of cell.split(/[,;/|]| or /i)) {
    const t = part.trim().replace(/^'/, "").replace(/\.0$/, "");
    if (!/^\+?[\d\s().-]+$/.test(t) || /^\d{4}-\d\d-\d\d/.test(t)) continue; // words, dates and addresses are not phone numbers
    const digits = t.replace(/\D/g, "");
    if (digits.length >= 8 && digits.length <= 15) out.push((t.startsWith("+") ? "+" : "") + digits);
  }
  return out;
}

const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const realCity = (s: string) => (/not available|^\d/i.test(s) ? "" : s);
const addUnique = (list: string[], v: string, key = (x: string) => x) => {
  if (v && !list.some((x) => key(x) === key(v))) list.push(v);
};
const phoneKey = (p: string) => p.replace(/\D/g, "").slice(-10);

export function leadsFromSheets(sheets: Sheet[]): { leads: Lead[]; rows: number; skipped: number } {
  const byCompany = new Map<string, Lead>();
  let rows = 0;
  let skipped = 0;
  for (const sheet of sheets) {
    const [head, ...body] = sheet.rows;
    if (!head) continue;
    const headings = head.map(norm);
    const col = (names: readonly string[]) => names.map((n) => headings.indexOf(n)).find((i) => i >= 0) ?? -1;
    const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, n]) => [k, col(n)])) as Record<keyof typeof COLUMNS, number>;
    if (at.company < 0 && at.person < 0) continue;
    for (const cells of body) {
      if (!cells.some((v) => v?.trim())) continue;
      rows++;
      const get = (k: keyof typeof COLUMNS, max = 150) => (at[k] >= 0 ? clean(cells[at[k]] ?? "", max) : "");
      const person = get("person", 100);
      const company = get("company", 200) || person;
      const phones: string[] = [];
      const emails: string[] = [];
      let website = "";
      cells.forEach((cell, i) => {
        if (!cell || PLAIN.includes(headings[i]) || i === at.company || i === at.person || i === at.address) return;
        const found = cell.match(EMAIL);
        if (found) return found.forEach((e) => addUnique(emails, e.toLowerCase()));
        const web = cell.match(WEB)?.[0];
        if (web) return void (website ||= web.slice(0, 200));
        phonesIn(cell).forEach((p) => addUnique(phones, p, phoneKey));
      });
      const key = norm(company);
      if (!key) {
        skipped++;
        continue;
      }
      let lead = byCompany.get(key);
      if (!lead) {
        lead = { company, people: [], phones: [], emails: [], website: "", address: "", city: "", state: "", country: "", category: get("category", 100) || sheet.name };
        byCompany.set(key, lead);
      }
      const l = lead;
      phones.forEach((p) => addUnique(l.phones, p, phoneKey));
      emails.forEach((e) => addUnique(l.emails, e));
      l.website ||= website;
      l.address ||= get("address", 500);
      l.city ||= realCity(get("city", 100));
      l.state ||= get("state", 100);
      const country = get("country", 100);
      if (/^[a-z .]+$/i.test(country)) l.country ||= country;
      if (person && !l.people.some((x) => norm(x.name) === norm(person))) {
        l.people.push({ name: person, designation: get("designation"), phone: phones[0] ?? "", email: emails[0] ?? "" });
      }
    }
  }
  const leads = [...byCompany.values()].map((l) => ({ ...l, phones: l.phones.slice(0, 12), emails: l.emails.slice(0, 8), people: l.people.slice(0, 15) }));
  return { leads, rows, skipped };
}
