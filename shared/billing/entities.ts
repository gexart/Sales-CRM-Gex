/**
 * The businesses that issue bills. Each has its own books (a separate Durable Object): invoices, numbering, GSTIN,
 * bank accounts and reports never mix. Customers are shared. "default" is the id of the original books
 * (the proprietorship); it is not the same thing as "the default entity", which an administrator chooses.
 */
export const ENTITIES = [
  { id: "pvt", name: "Gexart Ventures Private Limited", legalName: "Gexart Ventures Private Limited", short: "Private Limited" },
  { id: "default", name: "Gexart Ventures (Proprietorship)", legalName: "Gexart Ventures", short: "Proprietorship" },
] as const;

export type EntityId = (typeof ENTITIES)[number]["id"];
export const ALL_ENTITIES: EntityId[] = ENTITIES.map((e) => e.id);

export const isEntity = (v: unknown): v is EntityId => ALL_ENTITIES.includes(v as EntityId);
export const entityById = (id: string | null | undefined) => ENTITIES.find((e) => e.id === id) ?? ENTITIES.find((e) => e.id === "default")!;

/** What is stored on a user: a JSON array of entity ids. Nothing stored means every entity. */
export function parseEntityList(stored: string | null | undefined): EntityId[] {
  if (stored === null || stored === undefined || stored === "") return [...ALL_ENTITIES];
  try {
    const v: unknown = JSON.parse(stored);
    return Array.isArray(v) ? ALL_ENTITIES.filter((id) => v.includes(id)) : [];
  } catch {
    return []; // unreadable means no access, never everything
  }
}

/** The entity to use when the person has not picked one: the company default if they may use it, else their own. */
export function preferredEntity(allowed: EntityId[], companyDefault: EntityId): EntityId | null {
  return allowed.includes(companyDefault) ? companyDefault : (allowed[0] ?? null);
}
