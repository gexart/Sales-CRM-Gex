import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, FileUp, Upload } from "lucide-react";
import { api } from "../lib/api";
import { Button, cn, Dialog, ErrorState, useToast } from "./ui";

interface Result {
  counts: { valid: number; duplicate: number; error: number; accounts: number };
  rows?: { row: number; status: "valid" | "duplicate" | "error"; name: string; email: string; phone: string; company: string; note: string }[];
  created?: number;
}

/** "Import" on the Contacts list: pick a CSV, see what will happen, then confirm. */
export function ContactImport() {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [createAccounts, setCreateAccounts] = useState(true);
  const toast = useToast();
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: (v: { csv: string; commit: boolean; create_accounts: boolean }) => api.post<{ data: Result }>("/imports/contacts", v).then((r) => r.data),
    onSuccess: (data, v) => {
      if (!v.commit) return;
      qc.invalidateQueries({ queryKey: ["contacts"] });
      qc.invalidateQueries({ queryKey: ["accounts"] });
      toast("success", `Imported ${data.created} contact(s)`);
      close();
    },
  });
  const close = () => {
    setOpen(false);
    setFile(null);
    run.reset();
  };
  const preview = run.data?.rows ? run.data : null;
  const check = (csv: string, create_accounts: boolean) => run.mutate({ csv, commit: false, create_accounts });

  return (
    <>
      <Button icon={FileUp} onClick={() => setOpen(true)} aria-label="Import contacts">
        <span className="max-sm:hidden">Import</span>
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="Import contacts"
        width="max-w-2xl"
        footer={
          <>
            <Button onClick={close}>Cancel</Button>
            <Button variant="primary" disabled={!preview?.counts.valid} loading={run.isPending && !!run.variables?.commit} onClick={() => file && run.mutate({ csv: file.csv, commit: true, create_accounts: createAccounts })}>
              Import {preview?.counts.valid ?? ""} contact(s)
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-muted">
            Upload a CSV file with a Name column, and if you have them Email, Phone, Job title, Company and Notes. From Excel, use Save As → CSV. Google and Outlook contact exports work too.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-line px-4 py-3 text-[13px] hover:border-brand-300">
              <Upload className="size-4 text-slate-500" />
              <span>{file?.name ?? "Choose a CSV file"}</span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  if (f.size > 1_000_000) return toast("error", "CSV files up to 1 MB");
                  const csv = await f.text();
                  setFile({ name: f.name, csv });
                  check(csv, createAccounts);
                }}
              />
            </label>
            <a href="/api/v1/imports/contacts/template.csv" className="inline-flex items-center gap-1 text-xs font-medium text-ink">
              <Download className="size-3.5" /> Download a sample file
            </a>
          </div>
          <label className="flex items-center gap-1.5 text-[13px]">
            <input
              type="checkbox"
              className="accent-brand-600"
              checked={createAccounts}
              onChange={(e) => {
                setCreateAccounts(e.target.checked);
                if (file) check(file.csv, e.target.checked);
              }}
            />
            Add companies that are not in Accounts yet
          </label>
          {run.isPending && !run.variables?.commit && <p className="text-[13px] text-muted">Checking the file…</p>}
          {run.error && <ErrorState error={run.error} />}
          {preview && (
            <>
              <p className="text-[13px] font-medium">
                {preview.counts.valid} ready · {preview.counts.duplicate} duplicate (skipped) · {preview.counts.error} with problems (skipped)
                {preview.counts.accounts > 0 && ` · ${preview.counts.accounts} new company(ies)`}
              </p>
              <ul className="max-h-60 divide-y divide-line overflow-auto rounded-md border border-line">
                {preview.rows!.slice(0, 200).map((r) => (
                  <li key={r.row} className={cn("px-3 py-1.5 text-[13px]", r.status !== "valid" && "opacity-60")}>
                    <p className="font-medium">{r.name || `Row ${r.row}`}</p>
                    <p className="text-xs break-words text-muted">{[r.company, r.email, r.phone].filter(Boolean).join(" · ")}</p>
                    {r.note && <p className={cn("text-xs", r.status === "error" ? "text-red-600" : "text-slate-500")}>{r.note}</p>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}
