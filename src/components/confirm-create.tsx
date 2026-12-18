import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, Select } from "./ui";
import { EntityTag } from "./entity";
import { inr, useBillingAccess } from "../lib/billing";
import { api } from "../lib/api";
import { getEntity } from "../lib/entity";
import { entityById, preferredEntity, type EntityId } from "../../shared/billing/entities";

export interface ConfirmRequest {
  /** "invoice", "quotation", "credit note"... */
  what: string;
  title?: string;
  button?: string;
  /** A number already decided, or the kind of series to look up. */
  number?: string;
  numberType?: string;
  date?: string;
  partyId?: string;
  party?: string;
  amountPaise?: number;
  note?: string;
  /** Let the person pick the business here (invoice requests and approvals). Preselects `initial`. */
  choose?: boolean;
  initial?: EntityId;
}

let pending: { req: ConfirmRequest; done: (v: EntityId | null) => void } | null = null;
const listeners = new Set<() => void>();
const set = (v: typeof pending) => {
  pending = v;
  listeners.forEach((l) => l());
};

/** "You are about to create this, from this business." Resolves to the business chosen, or null if they go back. */
export function confirmCreate(req: ConfirmRequest): Promise<EntityId | null> {
  pending?.done(null);
  return new Promise((done) => set({ req, done }));
}

export function ConfirmCreateHost() {
  const current = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => pending);
  const { access } = useBillingAccess();
  const [picked, setPicked] = useState<EntityId | null>(null);
  useEffect(() => setPicked(null), [current]);

  const req = current?.req;
  const mine = access?.entities ?? [];
  const here = getEntity() ?? (access ? preferredEntity(mine, access.defaultEntity) : null) ?? "default";
  const start = req?.initial && mine.includes(req.initial) ? req.initial : here;
  const entity = picked ?? start;
  const number = useQuery({
    queryKey: ["billing-next", entity, req?.numberType, req?.date, req?.partyId],
    queryFn: () => api.get<{ number: string }>(`/billing/next-number?type=${req!.numberType}${req!.date ? `&date=${req!.date}` : ""}${req!.partyId ? `&partyId=${req!.partyId}` : ""}`, { "X-Company-Id": entity }),
    enabled: !!req && !!req.numberType && !req.number,
    staleTime: 0,
    gcTime: 0,
  });
  if (!current || !req) return null;
  const answer = (v: EntityId | null) => {
    set(null);
    current.done(v);
  };
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-[13px] text-muted">{label}</span>
      <span className="min-w-0 text-right text-[13px] font-semibold break-words">{value}</span>
    </div>
  );
  return (
    <Dialog open onClose={() => answer(null)} title={req.title ?? `Create this ${req.what}?`} footer={<><Button onClick={() => answer(null)}>Go back</Button><Button variant="primary" onClick={() => answer(entity)}>{req.button ?? "Yes, create"}</Button></>}>
      <div className="rounded-xl border border-line px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2"><span className="text-[13px] text-muted">From</span><EntityTag id={entity} /></div>
        {req.choose && mine.length > 1
          ? <Select aria-label="Business" className="mt-1.5 w-full" value={entity} onChange={(e) => setPicked(e.target.value as EntityId)} options={mine.map((id) => ({ value: id, label: entityById(id).name }))} />
          : <div className="mt-0.5 text-[15px] font-semibold">{entityById(entity).name}</div>}
      </div>
      <div className="mt-2 divide-y divide-line">
        {(req.number || req.numberType) && row("Number", req.number || number.data?.number || "…")}
        {req.party && row(req.what.startsWith("purchase") || req.what === "debit note" ? "Vendor" : req.what === "expense" ? "Paid to" : "Customer", req.party)}
        {req.amountPaise !== undefined && row("Amount", inr(req.amountPaise))}
      </div>
      {req.note && <p className="mt-2 text-xs text-muted">{req.note}</p>}
    </Dialog>
  );
}
