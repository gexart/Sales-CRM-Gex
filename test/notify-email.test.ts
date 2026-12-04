// Staff notification emails: one message per person, nothing old on first switch-on, and retry after a failure.
import { afterEach, describe, expect, it, vi } from "vitest";
import { digests, emailNotifications, type PendingNote } from "../worker/lib/notify-email";
import type { Env } from "../worker/env";

const note = (id: string, email: string, title: string): PendingNote => ({ id, email, title, body: null, name: "Asha Roy", created_at: new Date().toISOString() });

function fake(notes: PendingNote[], mark: string | null, settings: Record<string, string> = {}) {
  const state = { mark };
  const DB = {
    prepare: (sql: string) => ({
      bind: (...args: string[]) => ({
        first: async () => (state.mark === null ? null : { value: state.mark }),
        all: async () => ({ results: notes }),
        run: async () => void (sql.startsWith("INSERT INTO app_settings") && (state.mark = args[1]!)),
      }),
    }),
  };
  const env = { DB, NOTIFY_EMAIL: "on", RESEND_API_KEY: "test-key", RESEND_SENDER_EMAIL: "a@gexart.test", ...settings } as unknown as Env;
  return { env, state };
}

describe("notification emails", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("groups notifications into one message per person and escapes them", () => {
    const out = digests([note("1", "a@x.test", "Due soon: call"), note("2", "a@x.test", "<b>bad</b>"), note("3", "b@x.test", "Approved")], "Gexart One", "https://x.test");
    expect(out.map((m) => [m.to, m.subject])).toEqual([["a@x.test", "2 new notifications from Gexart One"], ["b@x.test", "Approved"]]);
    expect(out[0]!.html).toContain("&lt;b&gt;bad");
    expect(out[0]!.text).toContain("Open Gexart One: https://x.test");
  });

  it("does nothing while switched off, and sends no history on the first run", async () => {
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    expect(await emailNotifications(fake([note("1", "a@x.test", "t")], "2020|", { NOTIFY_EMAIL: "off" }).env)).toEqual({ sent: 0 });
    const first = fake([note("1", "a@x.test", "t")], null);
    await emailNotifications(first.env);
    expect(first.state.mark).toMatch(/\|$/);
    expect(send).not.toHaveBeenCalled();
  });

  it("moves on only after Resend accepts the batch", async () => {
    const { env, state } = fake([note("9", "a@x.test", "t")], "2020|");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("domain not verified", { status: 403 })).mockResolvedValueOnce(new Response("{}")));
    expect((await emailNotifications(env)).error).toContain("403");
    expect(state.mark).toBe("2020|");
    expect(await emailNotifications(env)).toEqual({ sent: 1 });
    expect(state.mark).toMatch(/\|9$/);
  });
});
