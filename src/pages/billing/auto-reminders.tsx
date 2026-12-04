import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, useToast } from "../../components/ui";
import { bill, errMsg } from "../../lib/billing";
import { date } from "../../lib/format";

/** The switch on an unpaid invoice that emails the customer before and after the due date until it is paid. */
export function AutoReminders({ invoiceId }: { invoiceId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ["billing-invoice-reminders", invoiceId];
  const q = useQuery({ queryKey: key, queryFn: () => bill.get(`/sales/invoices/${invoiceId}/reminders`) });
  const set = useMutation({
    mutationFn: (on: boolean) => bill.put(`/sales/invoices/${invoiceId}/reminders`, { on }),
    onSuccess: (r) => (qc.setQueryData(key, r), toast("success", r.on ? "Automatic reminders are on" : "Automatic reminders are off")),
    onError: (e) => toast("error", errMsg(e)),
  });
  const r = q.data;
  if (!r) return null;
  return (
    <Card className="p-3.5">
      <label className="flex cursor-pointer items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-medium">Notify the client automatically</span>
          <span className="block text-xs text-muted">{r.available ? `Email reminders ${r.schedule}, until it is paid.` : "Reminders are switched off in Billing settings, Reminders."}</span>
          {r.on && r.next && <span className="mt-0.5 block text-xs font-medium text-emerald-700 dark:text-emerald-300">Next reminder: {date(r.next)}</span>}
          {r.on && !r.email && <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-300">Add an email address to this customer, or nothing can be sent.</span>}
        </span>
        <input type="checkbox" role="switch" className="mt-1 size-5 shrink-0 accent-brand-600" checked={r.on} disabled={!r.available || set.isPending} onChange={(e) => set.mutate(e.target.checked)} />
      </label>
    </Card>
  );
}
