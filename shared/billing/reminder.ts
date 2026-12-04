/** Helpers for payment reminders, used by the Worker and the website. No imports, so both can load it cheaply. */

export interface ReminderValues { customer: string; invoice: string; amount: string; due: string; link: string }

/** Fill {customer} {invoice} {amount} {due} {link} in the wording from Billing settings -> Reminders. */
export const fillReminder = (template: string, v: ReminderValues) => template.replace(/\{(customer|invoice|amount|due|link)\}/g, (_, k: keyof ReminderValues) => v[k]);

/** Today in India as YYYY-MM-DD. */
export const istDay = (at = new Date()) => new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);

const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The due dates that get a reminder today: "N days before due" and "N days after due". */
export const reminderDueDates = (today: string, daysBefore: number[], daysAfter: number[]) => [...new Set([...daysBefore.map((n) => shift(today, n)), ...daysAfter.map((n) => shift(today, -n))])];

/** The next day on or after today that a reminder goes out for this due date. */
export const nextReminderDay = (today: string, due: string, daysBefore: number[], daysAfter: number[]) =>
  [...daysBefore.map((n) => shift(due.slice(0, 10), -n)), ...daysAfter.map((n) => shift(due.slice(0, 10), n))].filter((d) => d >= today).sort()[0] ?? null;

/** "3 days before, on the due date, 1, 7 and 15 days after". */
export function reminderSchedule(daysBefore: number[], daysAfter: number[]) {
  const list = (n: number[]) => (n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : String(n[0]));
  const days = (n: number[], word: string) => (n.length ? `${list(n)} day${n.length === 1 && n[0] === 1 ? "" : "s"} ${word}` : "");
  const before = [...new Set(daysBefore.filter((n) => n > 0))].sort((a, b) => b - a);
  const after = [...new Set(daysAfter)].sort((a, b) => a - b);
  return [days(before, "before"), daysBefore.includes(0) ? "on the due date" : "", days(after, "after")].filter(Boolean).join(", ");
}
