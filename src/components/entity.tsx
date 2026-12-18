import { useEffect } from "react";
import { Building2 } from "lucide-react";
import { useBillingAccess } from "../lib/billing";
import { getEntity, setEntity } from "../lib/entity";
import { cn } from "./ui";
import { entityById, preferredEntity, type EntityId } from "../../shared/billing/entities";

/** Each business has its own colour, so it is obvious which books are open. */
const TONE: Record<EntityId, { chip: string; active: string }> = {
  default: { chip: "bg-orange-100 text-orange-800 dark:!bg-orange-500/20 dark:!text-orange-200", active: "bg-orange-600 text-white shadow-sm" },
  pvt: { chip: "bg-blue-100 text-blue-800 dark:!bg-blue-500/25 dark:!text-blue-100", active: "bg-blue-700 text-white shadow-sm" },
};

export function EntityTag({ id, className }: { id: string; className?: string }) {
  const e = entityById(id);
  return <span className={cn("inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE[e.id].chip, className)}>{e.short}</span>;
}

/** The same page in the other business. A single record only exists in its own books, so that falls back to its list. */
const samePage = () => window.location.pathname.replace(/^(\/billing\/(?:invoices|parties))\/(?!new$).+$/, "$1");

/** Open a business: everything on screen is reloaded, so nothing from the other one can linger. */
export function openEntity(id: EntityId, path = "/billing") {
  setEntity(id);
  window.location.assign(path);
}

/** Sits on top of every billing page. Also makes sure this tab is on a business the person may use. */
export function EntityBar({ visible }: { visible: boolean }) {
  const { access } = useBillingAccess();
  const entities = access?.entities;
  const current = getEntity();
  const fallback = access ? preferredEntity(access.entities, access.defaultEntity) : null;
  useEffect(() => {
    if (!entities || !fallback) return;
    if (!current) setEntity(fallback);
    else if (!entities.includes(current)) openEntity(fallback, samePage());
  }, [entities, current, fallback]);
  if (!visible || !access || !fallback) return null;
  const shown = current && access.entities.includes(current) ? current : fallback;
  return (
    <div className="flex items-center gap-2 px-4 pt-3 sm:px-6">
      <Building2 className="size-4 shrink-0 text-muted" />
      {access.entities.length === 1 ? (
        <span className="truncate text-[13px] font-semibold">{entityById(shown).name}</span>
      ) : (
        <div role="group" aria-label="Business" className="flex min-w-0 flex-1 gap-1 rounded-xl border border-line bg-white p-1 sm:flex-none">
          {access.entities.map((id) => (
            <button key={id} type="button" aria-pressed={id === shown} onClick={() => id !== shown && openEntity(id, samePage())} className={cn("min-h-8 min-w-0 flex-1 truncate rounded-lg px-3 text-[13px] font-semibold transition sm:flex-none", id === shown ? TONE[id].active : "text-muted hover:text-ink")}>
              <span className="sm:hidden">{entityById(id).short}</span>
              <span className="hidden sm:inline">{entityById(id).name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Which businesses a customer or vendor is available in. */
export function EntityTicks({ value, onChange }: { value: EntityId[]; onChange: (v: EntityId[]) => void }) {
  const { access } = useBillingAccess();
  if (!access || access.entities.length < 2) return null;
  return (
    <fieldset className="rounded-lg border border-line p-2.5">
      <legend className="px-1 text-[13px] font-medium">Add to</legend>
      {access.entities.map((id) => (
        <label key={id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px]">
          <input type="checkbox" className="size-4" checked={value.includes(id)} disabled={value.length === 1 && value[0] === id} onChange={(e) => onChange(e.target.checked ? [...value, id] : value.filter((x) => x !== id))} />
          {entityById(id).name}
        </label>
      ))}
    </fieldset>
  );
}
