/** Helpers for payment reminders, used by the Worker and the website. No imports, so both can load it cheaply. */

export interface ReminderValues { customer: string; invoice: string; amount: string; due: string; link: string }

/** Fill {customer} {invoice} {amount} {due} {link} in the wording from Billing settings -> Reminders. */
export const fillReminder = (template: string, v: ReminderValues) => template.replace(/\{(customer|invoice|amount|due|link)\}/g, (_, k: keyof ReminderValues) => v[k]);

/** Today in India as YYYY-MM-DD. */
export const istDay = (at = new Date()) => new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);

const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The due dates that get a reminder today: "N days before due" and "N days after due". */
export const reminderDueDates = (today: string, daysBefore: number[], daysAfter: number[]) => [...new Set([...daysBefore.map((n) => shift(today, n)), ...daysAfter.map((n) => shift(today, -n))])];
