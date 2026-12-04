import { describe, expect, it } from "vitest";
import { fillReminder, istDay, reminderDueDates } from "../shared/billing/reminder";
import { emailsOnCreate, invoiceEmail } from "../worker/billing/notify";
import { runPaymentReminders } from "../worker/billing/reminders";
import type { Env } from "../worker/env";

const base = { company: "Gexart", party: "Asha <Co>", invoiceNo: "GX/1", totalPaise: 100000, balancePaise: 40000, dueDate: "2026-12-01", link: "https://one.gexart.com/i/abc", kind: "reminder" as const };

describe("payment reminders", () => {
  it("picks the due dates for days before and after", () => {
    expect(reminderDueDates("2026-12-04", [3], [1, 7])).toEqual(["2026-12-07", "2026-12-03", "2026-11-27"]);
  });

  it("uses India's date", () => {
    expect(istDay(new Date("2026-12-03T20:00:00Z"))).toBe("2026-12-04");
  });

  it("fills the saved wording", () => {
    expect(fillReminder("{customer}: {invoice} {amount} {due} {link} {other}", { customer: "A", invoice: "B", amount: "C", due: "D", link: "E" })).toBe("A: B C D E {other}");
  });

  it("writes the reminder email from the template, once with the link, escaped", () => {
    const m = invoiceEmail({ ...base, message: "Dear {customer}, {invoice} of {amount} is due on {due}. Pay: {link}", today: "2026-12-04" });
    expect(m.subject).toContain("Overdue");
    expect(m.text).toContain("Dear Asha <Co>, GX/1 of Rs. 400.00");
    expect(m.text.split(base.link)).toHaveLength(2);
    expect(m.text.startsWith("Dear")).toBe(true);
    expect(m.html).toContain("Asha &lt;Co&gt;");
    expect(invoiceEmail({ ...base, message: "Please pay {amount}", today: "2026-11-28" }).text).toContain(base.link);
  });

  it("lets the choice on one invoice override the company setting", () => {
    const off = { BILLING_EMAIL_AUTO: "off" } as Env;
    expect(emailsOnCreate(off)).toBe(false);
    expect(emailsOnCreate(off, true)).toBe(true);
    expect(emailsOnCreate({} as Env)).toBe(true);
    expect(emailsOnCreate({} as Env, false)).toBe(false);
  });

  const env = (reminders: object, asked: string[][]) =>
    ({
      BILLING_DO: {
        idFromName: () => "id",
        get: () => ({ getAllSettings: async () => ({ billing_settings: { reminders } }), invoicesDueForReminder: async (d: string[]) => (asked.push(d), []) }),
      },
    }) as unknown as Env;
  const morning = new Date("2026-12-04T05:30:00Z"); // 11:00 in India

  it("sends nothing until it is switched on, or outside 10:00 to 19:00 India time", async () => {
    const asked: string[][] = [];
    await runPaymentReminders(env({}, asked), morning);
    await runPaymentReminders(env({ autoEmail: true, enabled: false }, asked), morning);
    await runPaymentReminders(env({ autoEmail: true }, asked), new Date("2026-12-04T20:00:00Z"));
    expect(asked).toEqual([]);
    await runPaymentReminders(env({ autoEmail: true }, asked), morning);
    expect(asked).toEqual([["2026-12-07", "2026-12-03", "2026-11-27", "2026-11-19"]]);
  });
});
