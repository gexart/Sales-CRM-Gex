// Tax deducted at source reads as "TDS 10%", not as money in the bank.
import { describe, expect, it } from "vitest";
import { shownPayment, tdsRate } from "../worker/billing/services/tds-label";

describe("TDS label", () => {
  it("replaces the mode with TDS and the rate, and leaves other payments alone", () => {
    expect(shownPayment({ mode: "BANK", notes: "TDS deducted by customer (194J, 10%)" }).mode).toBe("TDS 10%");
    expect(shownPayment({ mode: "BANK", notes: "TDS deducted from vendor (194Q, 0.1%)" }).mode).toBe("TDS 0.1%");
    expect(shownPayment({ mode: "BANK", notes: "TDS deducted by customer (OTHER, 0%)" }).mode).toBe("TDS");
    expect(shownPayment({ mode: "BANK", notes: "NEFT" }).mode).toBe("BANK");
    expect(shownPayment({ mode: "UPI", notes: null }).mode).toBe("UPI");
  });

  it("works out the rate from an exact amount", () => {
    expect(tdsRate(1_000_000, 20_000, 10)).toBe(2);
    expect(tdsRate(1_000_000, undefined, 10)).toBe(10);
  });
});
