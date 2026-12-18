import { getCookie } from "hono/cookie";
import type { Context } from "hono";
import type { AppEnv, Env } from "../env";
import { ApiError } from "../lib/http";
import { ALL_ENTITIES, entityById, isEntity, parseEntityList, preferredEntity, type EntityId } from "../../shared/billing/entities";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Books = any;

const ready = new Set<string>();

/** The books of one entity, set up on first use. A new entity starts with the existing customers and products. */
export async function booksFor(env: Env, id: EntityId): Promise<Books> {
  const stub: Books = env.BILLING_DO.get(env.BILLING_DO.idFromName(id));
  if (ready.has(id)) return stub;
  await stub.initBusiness({
    businessId: id,
    businessName: id === "default" ? env.APP_NAME || "Gexart" : entityById(id).legalName,
    stateCode: "19",
    address: "",
    phone: "",
    ...(id === "default" ? {} : { invoicePrefix: "GXPL/26-27/", seriesTag: "PL" }),
  });
  if (id !== "default") await copyFromOriginal(env, id, stub);
  ready.add(id);
  return stub;
}

/** Once per new entity. Safe to run twice: rows that are already there are left alone. */
async function copyFromOriginal(env: Env, id: EntityId, stub: Books) {
  const key = `copied:${id}`;
  if (await env.DB.prepare("SELECT 1 FROM billing_state WHERE key = ?").bind(key).first()) return;
  const original = await booksFor(env, "default");
  await stub.importShared(await original.exportShared(), entityById(id).legalName);
  await env.DB.prepare("INSERT OR IGNORE INTO billing_state (key, value) VALUES (?, ?)").bind(key, new Date().toISOString()).run();
}

export async function defaultEntity(db: D1Database): Promise<EntityId> {
  const row = await db.prepare("SELECT value FROM billing_state WHERE key = 'default_entity'").first<{ value: string }>();
  return isEntity(row?.value) ? row.value : "default";
}

export async function setDefaultEntity(db: D1Database, id: EntityId) {
  await db.prepare("INSERT INTO billing_state (key, value) VALUES ('default_entity', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(id).run();
}

/** Which entities this person may use. Administrators are limited by the same list. */
export async function entitiesOfUser(db: D1Database, userId: string): Promise<EntityId[]> {
  const row = await db.prepare("SELECT billing_entities FROM users WHERE id = ?").bind(userId).first<{ billing_entities: string | null }>();
  return row ? parseEntityList(row.billing_entities) : [];
}

export function assertEntity(allowed: EntityId[], id: string): EntityId {
  if (!isEntity(id)) throw new ApiError(400, "unknown_entity", "That billing entity does not exist");
  if (!allowed.includes(id)) throw new ApiError(403, "entity_forbidden", `You do not have access to ${entityById(id).name}`);
  return id;
}

/**
 * The entity a request is about. The header (or ?entity= on a download link) is an explicit choice and is refused if
 * not allowed. The cookie only remembers the last choice for plain links, so it is ignored when it no longer applies.
 */
export async function requestEntity(c: Context<AppEnv>, allowed?: EntityId[]): Promise<EntityId> {
  const mine = allowed ?? (await entitiesOfUser(c.env.DB, c.get("user").id));
  const asked = c.req.header("X-Company-Id") || c.req.query("entity");
  if (asked) return assertEntity(mine, asked);
  const remembered = getCookie(c, "gx_entity");
  if (isEntity(remembered) && mine.includes(remembered)) return remembered;
  const id = preferredEntity(mine, await defaultEntity(c.env.DB));
  if (!id) throw new ApiError(403, "entity_forbidden", "You do not have access to any billing entity");
  return id;
}

export { ALL_ENTITIES, entityById, type EntityId };
