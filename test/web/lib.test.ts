// The browser-side helpers every screen leans on: money and dates, query strings, errors, and the offline queue.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, qs } from "../../src/lib/api";
import { date, hostOf, initials, money, pct } from "../../src/lib/format";
import { flushQueue, queueInvoiceRequest, queuedCount } from "../../src/lib/offline-queue";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function browser() {
  const saved = new Map<string, string>();
  const events: string[] = [];
  vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) });
  vi.stubGlobal("window", { dispatchEvent: (e: Event) => (events.push(e.type), true) });
  return { saved, events };
}

describe("formatting", () => {
  it("shows rupees with Indian grouping", () => {
    expect(money(159924700)).toBe("₹15,99,247");
    expect(money(null)).toBe("—");
  });
  it("never prints an invalid date", () => {
    expect(date("2026-12-04")).toMatch(/4 Dec 2026/);
    expect(date("not a date")).toBe("—");
  });
  it("handles small things", () => {
    expect(initials("gexart tech private")).toBe("GT");
    expect(pct(0.256)).toBe("26%");
    expect(pct(Infinity)).toBe("N/A");
    expect(hostOf("https://www.gexart.com/x")).toBe("gexart.com");
  });
});

describe("API client", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("drops empty query values", () => {
    expect(qs({ q: "a b", page: 2, status: "", owner: null })).toBe("?q=a+b&page=2");
    expect(qs({})).toBe("");
  });
  it("reads both error shapes and announces an ended session", async () => {
    const { events } = browser();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(409, { error: "Number already used" })).mockResolvedValueOnce(reply(401, { error: { code: "unauthenticated", message: "Sign in" } })));
    await expect(api.get("/billing/x")).rejects.toMatchObject({ status: 409, message: "Number already used" });
    await expect(api.get("/accounts")).rejects.toBeInstanceOf(ApiError);
    expect(events).toContain("gexart:unauthenticated");
  });
});

describe("offline invoice queue", () => {
  beforeEach(() => void browser());
  afterEach(() => vi.unstubAllGlobals());
  it("sends what it can, drops what the server rejects, and keeps the rest", async () => {
    queueInvoiceRequest({ n: 1 }, "A");
    queueInvoiceRequest({ n: 2 }, "B");
    queueInvoiceRequest({ n: 3 }, "C");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(200, {})).mockResolvedValueOnce(reply(400, { error: "bad" })).mockRejectedValueOnce(new TypeError("offline")));
    expect(await flushQueue()).toEqual({ sent: 1, dropped: 1, left: 1 });
  });
  it("keeps a request while signed out", async () => {
    queueInvoiceRequest({ n: 1 }, "A");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(401, { error: "Sign in" })));
    await flushQueue();
    expect(queuedCount()).toBe(1);
  });
});
