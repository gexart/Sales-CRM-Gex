// Lead report: how far leads get (all time) and what each agent's calls produced (chosen period).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Filter } from "lucide-react";
import { api } from "../lib/api";
import { money } from "../lib/format";
import { PageHeader } from "../components/layout";
import { Card, CardHeader, ErrorState, Select, Skeleton } from "../components/ui";

interface Cat { category: string; total: number; called: number; interested: number; customers: number; lost: number }
interface Agent { id: string; name: string; calls: number; interested: number; callback: number; no_answer: number; not_interested: number }
interface Won { id: string; name: string; won: number; value_minor: number }

const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("en-CA");
};
const pct = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(part && part / whole < 0.1 ? 1 : 0)}%` : "–");

export function LeadReportPage() {
  const [from, setFrom] = useState(() => day(-29));
  const [to, setTo] = useState(() => day());
  const [category, setCategory] = useState("");
  const q = useQuery({
    queryKey: ["leads", "report", from, to, category],
    enabled: !!from && !!to,
    queryFn: () => api.get<{ data: { categories: Cat[]; agents: Agent[]; won: Won[] } }>(`/leads/report?from=${encodeURIComponent(new Date(`${from}T00:00:00`).toISOString())}&to=${encodeURIComponent(new Date(`${to}T23:59:59`).toISOString())}&category=${encodeURIComponent(category)}`).then((r) => r.data),
  });
  const cats = q.data?.categories ?? [];
  const shown = category ? cats.filter((c) => c.category === category) : cats;
  const sum = (k: keyof Omit<Cat, "category">) => shown.reduce((n, c) => n + c[k], 0);
  const total = sum("total");
  const steps = [
    { label: "Total leads", n: total, of: "" },
    { label: "Called", n: sum("called"), of: `${pct(sum("called"), total)} of leads` },
    { label: "Interested", n: sum("interested"), of: `${pct(sum("interested"), sum("called"))} of called` },
    { label: "Customers", n: sum("customers"), of: `${pct(sum("customers"), sum("interested"))} of interested` },
  ];
  // Someone can win a deal in the period without logging a call in it, so the rows are both lists together.
  const agents = q.data?.agents ?? [];
  const won = new Map((q.data?.won ?? []).map((w) => [w.id, w]));
  const rows: Agent[] = [...agents, ...[...won.values()].filter((w) => !agents.some((a) => a.id === w.id)).map((w) => ({ id: w.id, name: w.name, calls: 0, interested: 0, callback: 0, no_answer: 0, not_interested: 0 }))];
  const head = (cells: string[]) => (
    <thead className="border-b border-line bg-slate-50">
      <tr>{cells.map((h, i) => <th key={h} className={i ? "th text-right" : "th"}>{h}</th>)}</tr>
    </thead>
  );

  return (
    <div className="pb-10">
      <PageHeader title="Lead report" icon={Filter} subtitle="How leads turn into customers" />
      <div className="space-y-4 px-4 sm:px-6">
        <Select
          aria-label="Category"
          className="w-64"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          options={[{ value: "", label: "All categories" }, ...cats.filter((c) => c.category).map((c) => ({ value: c.category, label: `${c.category} (${c.total})` }))]}
        />
        {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {q.isLoading && <Skeleton className="h-32" />}
        {q.data && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {steps.map((s) => (
                <Card key={s.label} className="p-4">
                  <p className="text-xs text-muted">{s.label}</p>
                  <p className="text-2xl font-semibold text-ink">{s.n.toLocaleString("en-IN")}</p>
                  <p className="text-xs text-muted">{s.of || `${sum("lost")} not interested`}</p>
                </Card>
              ))}
            </div>
            <Card>
              <CardHeader
                title="Agent-wise"
                subtitle="Calls logged and deals won between these dates"
                action={
                  <div className="flex items-center gap-1.5">
                    <input aria-label="From date" type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
                    <input aria-label="To date" type="date" className="input" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
                  </div>
                }
              />
              <div className="overflow-x-auto">
                <table className="w-full">
                  {head(["Agent", "Calls", "Interested", "Call back", "No answer", "Not interested", "Deals won", "Value"])}
                  <tbody className="divide-y divide-line">
                    {rows.map((a) => (
                      <tr key={a.id}>
                        <td className="td font-medium">{a.name}</td>
                        {[a.calls, a.interested, a.callback, a.no_answer, a.not_interested, won.get(a.id)?.won ?? 0].map((n, i) => <td key={i} className="td text-right">{n}</td>)}
                        <td className="td text-right">{money(won.get(a.id)?.value_minor ?? 0)}</td>
                      </tr>
                    ))}
                    {!rows.length && <tr><td className="td text-muted" colSpan={8}>No calls logged in these dates.</td></tr>}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card>
              <CardHeader title="Category-wise" subtitle="All time" />
              <div className="overflow-x-auto">
                <table className="w-full">
                  {head(["Category", "Leads", "Called", "Interested", "Interest rate", "Customers", "Not interested"])}
                  <tbody className="divide-y divide-line">
                    {shown.map((c) => (
                      <tr key={c.category}>
                        <td className="td font-medium">{c.category || "No category"}</td>
                        {[c.total, c.called, c.interested, pct(c.interested, c.called), c.customers, c.lost].map((n, i) => <td key={i} className="td text-right">{n}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
