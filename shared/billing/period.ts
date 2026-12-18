/** Date ranges for billing lists. Years run April to March (the Indian financial year). */
export const PERIODS = [
  { value: "all", label: "All time" },
  { value: "month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "quarter", label: "This quarter" },
  { value: "last_quarter", label: "Last quarter" },
  { value: "fy", label: "This financial year" },
  { value: "last_fy", label: "Last financial year" },
  { value: "custom", label: "Custom dates" },
] as const;

export type Period = (typeof PERIODS)[number]["value"];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Whole months: from the 1st of `month` to the last day of the `count`th month. Out-of-range months roll over into the next or previous year. */
const months = (year: number, month: number, count: number) => ({ from: iso(new Date(year, month, 1)), to: iso(new Date(year, month + count, 0)) });

/** Both ends are inclusive YYYY-MM-DD; an empty string means that side is open. */
export function periodDates(period: Period, today: Date = new Date(), custom: { from: string; to: string } = { from: "", to: "" }): { from: string; to: string } {
  const y = today.getFullYear();
  const m = today.getMonth();
  const quarterStart = Math.floor(m / 3) * 3;
  const fyStart = m >= 3 ? y : y - 1;
  switch (period) {
    case "month":
      return months(y, m, 1);
    case "last_month":
      return months(y, m - 1, 1);
    case "quarter":
      return months(y, quarterStart, 3);
    case "last_quarter":
      return months(y, quarterStart - 3, 3);
    case "fy":
      return months(fyStart, 3, 12);
    case "last_fy":
      return months(fyStart - 1, 3, 12);
    case "custom":
      return custom;
    default:
      return { from: "", to: "" };
  }
}
