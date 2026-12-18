import { describe, expect, it } from "vitest";
import { periodDates } from "../shared/billing/period";

describe("billing list periods", () => {
  const jan = new Date(2027, 0, 15);
  it("rolls back across the year boundary", () => {
    expect(periodDates("month", jan)).toEqual({ from: "2027-01-01", to: "2027-01-31" });
    expect(periodDates("last_month", jan)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodDates("quarter", jan)).toEqual({ from: "2027-01-01", to: "2027-03-31" });
    expect(periodDates("last_quarter", jan)).toEqual({ from: "2026-10-01", to: "2026-12-31" });
  });
  it("uses April to March years", () => {
    expect(periodDates("fy", jan)).toEqual({ from: "2026-04-01", to: "2027-03-31" });
    expect(periodDates("last_fy", jan)).toEqual({ from: "2025-04-01", to: "2026-03-31" });
    expect(periodDates("fy", new Date(2027, 3, 1))).toEqual({ from: "2027-04-01", to: "2028-03-31" });
  });
  it("leaves all time open and passes custom dates through", () => {
    expect(periodDates("all", jan)).toEqual({ from: "", to: "" });
    expect(periodDates("custom", jan, { from: "2026-05-02", to: "" })).toEqual({ from: "2026-05-02", to: "" });
  });
});
