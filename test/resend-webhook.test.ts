// Resend delivery events: only correctly signed, recent calls are accepted.
import { createHmac } from "node:crypto";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { resendWebhookRoutes, signedByResend } from "../worker/routes/resend-webhook";
import type { AppEnv } from "../worker/env";

const key = Buffer.from("local-test-signing-key");
const secret = `whsec_${key.toString("base64")}`;
const sign = (id: string, ts: string, body: string) => `v1,${createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64")}`;

describe("Resend webhook", () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ type: "email.bounced", data: { to: ["a@x.test"], subject: "Invoice" } });

  it("accepts a matching signature and refuses anything else", async () => {
    expect(await signedByResend(secret, "msg_1", ts, `v1,AAAA ${sign("msg_1", ts, body)}`, body)).toBe(true);
    expect(await signedByResend(secret, "msg_1", ts, sign("msg_1", ts, body), `${body} `)).toBe(false);
    expect(await signedByResend(secret, "msg_1", "1000", sign("msg_1", "1000", body), body)).toBe(false);
    expect(await signedByResend("whsec_???", "msg_1", ts, "v1,AAAA", body)).toBe(false);
  });

  it("tells each administrator about a bounce, once", async () => {
    const batches: unknown[][] = [];
    let seen = false;
    const DB = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          args,
          run: async () => {
            const changes = seen ? 0 : 1;
            seen = true;
            return { meta: { changes } };
          },
          all: async () => ({ results: sql.includes("FROM users") ? [{ id: "u1" }, { id: "u2" }] : [] }),
        }),
      }),
      batch: async (s: unknown[]) => void batches.push(s),
    };
    const app = new Hono<AppEnv>().route("/", resendWebhookRoutes);
    const call = () => app.request("/resend", { method: "POST", body, headers: { "svix-id": "msg_2", "svix-timestamp": ts, "svix-signature": sign("msg_2", ts, body) } }, { DB, RESEND_WEBHOOK_SECRET: secret });
    expect(await (await call()).json()).toEqual({ data: { processed: 1 } });
    expect(await (await call()).json()).toEqual({ data: { processed: 0 } });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
  });
});
