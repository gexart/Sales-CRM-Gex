import { isEntity, type EntityId } from "../../shared/billing/entities";

/**
 * The business this browser tab is billing from. Kept per tab, so two tabs can show the two businesses side by side.
 * The cookie is only for plain links that cannot send a header.
 */
const KEY = "gexart-entity";
const cookie = (v: string) => (document.cookie = `gx_entity=${v}; path=/api; samesite=lax${v ? "" : "; max-age=0"}${location.protocol === "https:" ? "; secure" : ""}`);

export function getEntity(): EntityId | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return isEntity(v) ? v : null;
  } catch {
    return null;
  }
}

export function setEntity(id: EntityId) {
  try {
    sessionStorage.setItem(KEY, id);
  } catch {
    /* private mode: the cookie still carries the choice */
  }
  cookie(id);
}

/** The phone app opens pages with ?entity=; otherwise a fresh tab starts on the company default. */
if (typeof document !== "undefined") {
  const asked = new URLSearchParams(location.search).get("entity");
  if (isEntity(asked)) setEntity(asked);
  else if (!getEntity()) cookie("");
}

export const entityHeader = (): Record<string, string> => {
  const id = getEntity();
  return id ? { "X-Company-Id": id } : {};
};

/** For downloads and new windows, which cannot send the header. */
export const withEntity = (url: string, id = getEntity()) => (id ? `${url}${url.includes("?") ? "&" : "?"}entity=${id}` : url);
