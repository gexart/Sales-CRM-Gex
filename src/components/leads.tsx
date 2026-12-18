import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, PhoneCall, Upload } from "lucide-react";
import { leadsFromSheets, type Lead } from "../../shared/leads";
import { api } from "../lib/api";
import { readSheets } from "../lib/sheet";
import { Button, Dialog, ErrorState, Select, useToast } from "./ui";

type Counts = { accounts: number; contacts: number; existing: number };

/** Sends a long list in pieces of 150; companies are already merged, so pieces cannot overlap. */
async function send(leads: Lead[], commit: boolean, progress: (done: number) => void): Promise<Counts> {
  const total = { accounts: 0, contacts: 0, existing: 0 };
  for (let i = 0; i < leads.length; i += 150) {
    const r = await api.post<{ data: { counts: Counts } }>("/leads/accounts", { leads: leads.slice(i, i + 150), commit });
    for (const k of ["accounts", "contacts", "existing"] as const) total[k] += r.data.counts[k];
    progress(Math.min(leads.length, i + 150));
  }
  return total;
}

/** "Import" on the Accounts list: an Excel or CSV lead list, one account per company. */
export function LeadImport() {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<{ name: string; leads: Lead[]; rows: number } | null>(null);
  const [done, setDone] = useState(0);
  const toast = useToast();
  const qc = useQueryClient();
  const check = useMutation({
    mutationFn: async (f: File) => {
      const { leads, rows } = leadsFromSheets(await readSheets(f));
      if (!leads.length) throw new Error("No leads found. The file needs a Business (or Company, or Name) column.");
      setFile({ name: f.name, leads, rows });
      return send(leads, false, setDone);
    },
  });
  const save = useMutation({
    mutationFn: () => send(file!.leads, true, setDone),
    onSuccess: (n) => {
      qc.invalidateQueries({ queryKey: ["accounts"] });
      qc.invalidateQueries({ queryKey: ["contacts"] });
      toast("success", `Imported ${n.accounts} account(s) and ${n.contacts} contact(s)`);
      close();
    },
  });
  const close = () => {
    setOpen(false);
    setFile(null);
    check.reset();
    save.reset();
  };
  const n = check.data;
  const busy = check.isPending || save.isPending;

  return (
    <>
      <Button icon={FileUp} onClick={() => setOpen(true)} aria-label="Import leads">
        <span className="max-sm:hidden">Import</span>
      </Button>
      <Dialog
        open={open}
        onClose={() => !save.isPending && close()}
        title="Import leads"
        width="max-w-2xl"
        footer={
          <>
            <Button onClick={close} disabled={save.isPending}>Cancel</Button>
            <Button variant="primary" disabled={!n || (!n.accounts && !n.contacts) || busy} loading={save.isPending} onClick={() => save.mutate()}>
              Import {n?.accounts ?? ""} account(s)
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-muted">Upload an Excel (.xlsx) or CSV file with a Business or Company column, plus names, phone numbers and emails. All sheets are read, and rows for the same company become one account.</p>
          <label className="flex w-fit cursor-pointer items-center gap-2 rounded-md border border-dashed border-line px-4 py-3 text-[13px] hover:border-brand-300">
            <Upload className="size-4 text-slate-500" />
            <span>{file?.name ?? "Choose a file"}</span>
            <input
              type="file"
              accept=".xlsx,.csv"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (f.size > 5_000_000) return toast("error", "Files up to 5 MB");
                check.reset();
                save.reset();
                setFile(null);
                check.mutate(f);
              }}
            />
          </label>
          {busy && <p className="text-[13px] text-muted">{save.isPending ? "Importing" : "Checking"}… {done} of {file?.leads.length ?? "?"}</p>}
          {(check.error || save.error) && <ErrorState error={check.error || save.error} />}
          {n && file && (
            <>
              <p className="text-[13px] font-medium">
                {file.rows} rows → {file.leads.length} companies · {n.accounts} new account(s) · {n.contacts} contact(s)
                {n.existing > 0 && ` · ${n.existing} already in Accounts`}
              </p>
              <ul className="max-h-60 divide-y divide-line overflow-auto rounded-md border border-line">
                {file.leads.slice(0, 50).map((l) => (
                  <li key={l.company} className="px-3 py-1.5 text-[13px]">
                    <p className="font-medium">{l.company}</p>
                    <p className="text-xs break-words text-muted">{[l.category, l.people[0]?.name, l.phones[0], l.emails[0]].filter(Boolean).join(" · ")}</p>
                  </li>
                ))}
              </ul>
              {file.leads.length > 50 && <p className="text-xs text-muted">Showing the first 50.</p>}
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}

const today = () => new Date().toLocaleDateString("en-CA");

/** "Assign calls": hand each chosen person the next batch of leads nobody has called, as call tasks. */
export function AssignCalls() {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [perAgent, setPerAgent] = useState(25);
  const [category, setCategory] = useState("");
  const [date, setDate] = useState(today);
  const toast = useToast();
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ["users", "callers"], enabled: open, queryFn: () => api.get<{ data: { id: string; name: string; role: string }[] }>("/users").then((r) => r.data) });
  const pool = useQuery({ queryKey: ["leads", "pool"], enabled: open, queryFn: () => api.get<{ data: { total: number; categories: { category: string; n: number }[] } }>("/leads/calls").then((r) => r.data) });
  const available = category ? (pool.data?.categories.find((x) => x.category === category)?.n ?? 0) : (pool.data?.total ?? 0);
  const run = useMutation({
    mutationFn: () => api.post<{ data: { assigned: { name: string; count: number }[] } }>("/leads/calls", { agents: chosen, per_agent: perAgent, category: category || undefined, due_at: new Date(`${date}T23:59:00`).toISOString() }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["accounts"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
      toast("success", r.data.assigned.map((a) => `${a.name}: ${a.count}`).join(" · ") || "Nothing to assign");
      setOpen(false);
    },
  });

  return (
    <>
      <Button icon={PhoneCall} onClick={() => setOpen(true)} aria-label="Assign calls">
        <span className="max-sm:hidden">Assign calls</span>
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Assign calls"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!chosen.length || !available || !(perAgent >= 1 && perAgent <= 200) || !date} loading={run.isPending} onClick={() => run.mutate()}>
              Assign {Math.min(available, chosen.length * (perAgent || 0)) || ""} call(s)
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <p className="text-muted">{pool.data ? `${available} lead(s) have not been given to anyone yet.` : "Loading…"} Each person gets call tasks, and the account becomes theirs.</p>
          <div>
            <p className="mb-1 font-medium">Who is calling</p>
            <ul className="max-h-40 overflow-auto rounded-md border border-line">
              {users.data?.map((u) => (
                <li key={u.id}>
                  <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-slate-50">
                    <input type="checkbox" className="accent-brand-600" checked={chosen.includes(u.id)} onChange={() => setChosen((c) => (c.includes(u.id) ? c.filter((x) => x !== u.id) : [...c, u.id]))} />
                    {u.name} <span className="text-xs text-muted">{u.role === "rep" ? "Sales rep" : u.role === "admin" ? "Admin" : "Manager"}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-medium">Calls each</span>
              <input type="number" min={1} max={200} className="input w-full" value={perAgent || ""} onChange={(e) => setPerAgent(Number(e.target.value))} />
            </label>
            <label className="space-y-1">
              <span className="font-medium">For date</span>
              <input type="date" className="input w-full" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium">Category</span>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} options={[{ value: "", label: "All categories" }, ...(pool.data?.categories.filter((x) => x.category).map((x) => ({ value: x.category, label: `${x.category} (${x.n})` })) ?? [])]} />
          </label>
          {run.error && <ErrorState error={run.error} />}
        </div>
      </Dialog>
    </>
  );
}
