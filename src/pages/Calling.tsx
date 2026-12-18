// The daily calling screen: who to call today, log how each call went, set the follow-up, add a lead.
import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone, PhoneCall, Plus } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { AssignCalls, LeadImport } from "../components/leads";
import { PageHeader } from "../components/layout";
import { Badge, Button, Card, cn, Dialog, EmptyState, ErrorState, Field, Select, Skeleton, Tabs, useToast } from "../components/ui";

interface Call {
  id: string; due_at: string | null; outcome: string | null; account_id: string; company: string; category: string | null;
  person: string; phone: string | null; owner_name: string; last_note: string | null;
}
interface Today { due: Call[]; later: Call[]; done: Call[]; team: { id: string; name: string; pending: number; done: number }[] }

const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("en-CA");
};
const at = (date: string, time: string) => new Date(`${date}T${time}`).toISOString();
const show = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "");

function useRefresh() {
  const qc = useQueryClient();
  return () => ["calling", "leads", "accounts", "contacts", "tasks"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
}

const OUTCOMES = [
  { value: "interested", label: "Interested", next: 2 },
  { value: "callback", label: "Call back", next: 1 },
  { value: "no_answer", label: "No answer", next: 1 },
  { value: "not_interested", label: "Not interested", next: null },
] as const;

function LogCall({ call, onClose }: { call: Call; onClose: () => void }) {
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number]["value"] | "">("");
  const [note, setNote] = useState("");
  const [next, setNext] = useState("");
  const toast = useToast();
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: () => api.post(`/leads/calls/${call.id}/outcome`, { outcome, note, next_at: next ? at(next, "18:00") : undefined }),
    onSuccess: () => {
      refresh();
      toast("success", next ? `Saved. Follow-up on ${show(at(next, "12:00"))}` : "Call saved");
      onClose();
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={`How did it go? ${call.company}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!outcome || (outcome === "callback" && !next)} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {OUTCOMES.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={outcome === o.value}
              className={cn("rounded-lg border px-3 py-2.5 text-[13px] font-medium", outcome === o.value ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line hover:bg-slate-50")}
              onClick={() => {
                setOutcome(o.value);
                setNext(o.next === null ? "" : day(o.next));
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
        <Field label="Notes">
          <textarea className="input min-h-20 w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did they say?" />
        </Field>
        {outcome && outcome !== "not_interested" && (
          <Field label="Follow-up date" help="Leave empty if no follow-up is needed">
            <input type="date" className="input w-full" min={day()} value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
        )}
        {save.error && <ErrorState error={save.error} />}
      </div>
    </Dialog>
  );
}

function AddLead({ users }: { users: { id: string; name: string }[] }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const empty = { company: "", person: "", phone: "", email: "", category: "", note: "", owner_id: "", date: day() };
  const [f, setF] = useState(empty);
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const toast = useToast();
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: () => api.post("/leads/new", { ...f, date: undefined, owner_id: f.owner_id || undefined, due_at: at(f.date, "18:00") }),
    onSuccess: () => {
      refresh();
      toast("success", "Lead added to the call list");
      setOpen(false);
      setF(empty);
    },
  });
  const input = (label: string, k: keyof typeof empty, type = "text", required = false) => (
    <Field label={label} required={required}>
      <input type={type} className="input w-full" value={f[k]} onChange={set(k)} />
    </Field>
  );
  return (
    <>
      <Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>Add lead</Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Add lead"
        width="max-w-lg"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!f.company.trim() || !f.phone.trim() || !f.date} loading={save.isPending} onClick={() => save.mutate()}>Add lead</Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {input("Company or name", "company", "text", true)}
          {input("Contact person", "person")}
          {input("Phone", "phone", "tel", true)}
          {input("Email", "email", "email")}
          {input("Category", "category")}
          {input("Call on", "date", "date", true)}
          {user?.role !== "rep" && (
            <Field label="Who calls" className="sm:col-span-2">
              <Select value={f.owner_id} onChange={set("owner_id")} options={[{ value: "", label: "Me" }, ...users.filter((u) => u.id !== user?.id).map((u) => ({ value: u.id, label: u.name }))]} />
            </Field>
          )}
          <Field label="Notes" className="sm:col-span-2">
            <textarea className="input min-h-16 w-full" value={f.note} onChange={set("note")} />
          </Field>
          {save.error && <div className="sm:col-span-2"><ErrorState error={save.error} /></div>}
        </div>
      </Dialog>
    </>
  );
}

export function CallingPage() {
  const { user } = useAuth();
  const boss = !!user && user.role !== "rep";
  const [tab, setTab] = useState<"due" | "later" | "done">("due");
  const [who, setWho] = useState("");
  const [logging, setLogging] = useState<Call | null>(null);
  const users = useQuery({ queryKey: ["users", "callers"], enabled: boss, queryFn: () => api.get<{ data: { id: string; name: string }[] }>("/users").then((r) => r.data) });
  const today = day();
  const q = useQuery({
    queryKey: ["calling", today, who],
    queryFn: () => api.get<{ data: Today }>(`/leads/today?since=${encodeURIComponent(at(today, "00:00"))}&until=${encodeURIComponent(at(today, "23:59:59"))}${who ? `&who=${who}` : ""}`).then((r) => r.data),
  });
  const list = q.data?.[tab] ?? [];
  const showOwner = who === "all";

  return (
    <div className="pb-10">
      <PageHeader
        title="Daily calls"
        icon={PhoneCall}
        subtitle="Today's calls and follow-ups"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {boss && <LeadImport />}
            {boss && <AssignCalls />}
            <AddLead users={users.data ?? []} />
          </div>
        }
      />
      <div className="space-y-3 px-4 sm:px-6">
        {boss && (
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Whose calls" className="w-48" value={who} onChange={(e) => setWho(e.target.value)} options={[{ value: "", label: "My calls" }, { value: "all", label: "Everyone" }, ...(users.data ?? []).filter((u) => u.id !== user?.id).map((u) => ({ value: u.id, label: u.name }))]} />
            {q.data?.team.map((m) => (
              <button key={m.id} type="button" onClick={() => setWho(m.id === user?.id ? "" : m.id)} className="rounded-full border border-line px-3 py-1 text-xs hover:bg-slate-50">
                <span className="font-medium">{m.name}</span> · {m.done} done · {m.pending} left
              </button>
            ))}
          </div>
        )}
        <Card>
          <Tabs value={tab} onChange={setTab} tabs={[{ value: "due", label: "To call today", count: q.data?.due.length }, { value: "later", label: "Upcoming", count: q.data?.later.length }, { value: "done", label: "Done today", count: q.data?.done.length }]} />
          {q.isLoading ? (
            <div className="space-y-2 p-4"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
          ) : q.error ? (
            <ErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : !list.length ? (
            <EmptyState icon={PhoneCall} title={tab === "done" ? "No calls logged today" : tab === "later" ? "No follow-ups coming up" : "No calls due today"} body={tab === "due" ? "Add a lead, or ask your manager to assign calls." : undefined} />
          ) : (
            <ul className="divide-y divide-line">
              {list.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      <Link to={`/accounts/${c.account_id}`} className="hover:underline">{c.company}</Link>
                      {c.category && <Badge>{c.category}</Badge>}
                      {tab === "due" && c.due_at && c.due_at < at(today, "00:00") && <Badge tone="amber">Since {show(c.due_at)}</Badge>}
                      {tab === "later" && <Badge>{show(c.due_at)}</Badge>}
                    </p>
                    <p className="text-[13px] text-muted">{[c.person.trim(), c.phone, showOwner ? c.owner_name : ""].filter(Boolean).join(" · ")}</p>
                    {(tab === "done" ? c.outcome : c.last_note) && <p className="text-xs break-words text-slate-500">{tab === "done" ? c.outcome : `Last time: ${c.last_note}`}</p>}
                  </div>
                  {tab !== "done" && (
                    <div className="flex items-center gap-2">
                      {c.phone && (
                        <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-[13px] font-medium hover:bg-slate-50">
                          <Phone className="size-3.5" /> Call
                        </a>
                      )}
                      <Button variant="primary" onClick={() => setLogging(c)}>Log result</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {logging && <LogCall key={logging.id} call={logging} onClose={() => setLogging(null)} />}
    </div>
  );
}
