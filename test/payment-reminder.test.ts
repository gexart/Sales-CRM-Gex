import { describe, expect, it } from "vitest";
import { fillReminder, istDay, nextReminderDay, reminderDueDates, reminderSchedule } from "../shared/billing/reminder";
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

  const env = (reminders: object, asked: string[][], chosen: object[] = []) =>
    ({
      // The "copied" marker exists, so the second business is already set up.
      DB: { prepare: () => ({ all: async () => ({ results: chosen }), bind: () => ({ first: async () => ({ value: "done" }) }) }) },
      BILLING_DO: {
        idFromName: (name: string) => name,
        // Only the original books are watched here; the other business has nothing due.
        get: (name: string) => ({
          initBusiness: async () => ({}),
          getAllSettings: async () => ({ billing_settings: { reminders: name === "default" ? reminders : {} } }),
          invoicesDueForReminder: async (d: string[]) => (name === "default" && asked.push(d), []),
        }),
      },
    }) as unknown as Env;
  const morning = new Date("2026-12-04T05:30:00Z"); // 11:00 in India

  it("describes the schedule and finds the next day", () => {
    expect(reminderSchedule([3, 0], [1, 7, 15])).toBe("3 days before, on the due date, 1, 7 and 15 days after");
    expect(nextReminderDay("2026-12-04", "2026-12-04", [3], [1, 7])).toBe("2026-12-05");
    expect(nextReminderDay("2026-12-30", "2026-12-04", [3], [1, 7])).toBeNull();
  });

  it("makes a presentable page with the amount, status and one button", () => {
    const m = invoiceEmail({ ...base, today: "2026-12-04", date: "2026-11-20", origin: "https://one.gexart.com" });
    expect(m.html).toContain("Overdue by 3 days");
    expect(m.html).toContain("View and pay invoice");
    expect(m.html).toContain("https://one.gexart.com/apple-touch-icon.png");
  });

  it("writes a receipt for a payment", () => {
    const m = invoiceEmail({ ...base, kind: "payment", paidPaise: 60000, today: "2026-12-04" });
    expect(m.subject).toBe("Payment received for GX/1");
    expect(m.html).toContain("Amount received");
    expect(m.text).toContain("Rs. 600.00");
  });

  it("checks invoices switched on one by one while the company setting is off", async () => {
    const asked: string[][] = [];
    await runPaymentReminders(env({}, asked, [{ invoice_id: "x", enabled: 1 }]), morning);
    expect(asked).toHaveLength(1);
  });

  it("sends nothing until it is switched on, or outside 10:00 to 19:00 India time", async () => {
    const asked: string[][] = [];
    await runPaymentReminders(env({}, asked), morning);
    await runPaymentReminders(env({ autoEmail: true, enabled: false }, asked), morning);
    await runPaymentReminders(env({ autoEmail: true }, asked), new Date("2026-12-04T20:00:00Z"));
    expect(asked).toEqual([]);
    await runPaymentReminders(env({ autoEmail: true }, asked), morning);
    expect(asked).toEqual([["2026-12-07", "2026-12-04", "2026-12-03", "2026-11-27", "2026-11-19"]]);
  });
});
