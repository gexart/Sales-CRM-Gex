import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Ban, CheckSquare, Hash, Download, FileText, Pencil, Square, Trash2, Mail, MessageCircle, Phone, Plus, Printer, Search, Send, Wallet } from "lucide-react";
import { PageHeader } from "../../components/layout";
import { useDebounced } from "../../components/forms";
import { Avatar, Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Select, Skeleton, Tabs, useToast } from "../../components/ui";
import { date as fmtDate } from "../../lib/format";
import { telHref, hasDigits } from "../../lib/contact-links";
import { invoiceLink, invoiceMessage, openWhatsApp, reminderMessage } from "../../lib/invoice-share";
import { fillReminder } from "../../../shared/billing/reminder";
import { AutoReminders } from "./auto-reminders";
import { PERIODS, periodDates, type Period } from "../../../shared/billing/period";
import { INVOICE_STATUS_TONE, access, bill, errMsg, fileUrl, inr, today, useBillingAccess } from "../../lib/billing";
import { rupeesToPaise } from "./parts";
import { Attachments } from "./Attachments";
import { BillNumberInput } from "./bill-number";
import { BillsTabs, Fab } from "./ui";
import { RepeatFields } from "./Subscriptions";
import { TdsDialog } from "./tds";
import { confirmCreate } from "../../components/confirm-create";
import { withEntity } from "../../lib/entity";

/** Names typed or imported in capitals read better as normal words. */
const niceName = (n: string) => (n && n === n.toUpperCase() && /[A-Z]{3}/.test(n) ? n.toLowerCase().replace(/(^|[\s(&/-])([a-z])/g, (_m, a, b) => a + b.toUpperCase()) : n);
/** Short rupees for narrow cards: 12.07 L, 1.2 Cr. */
const inrShort = (paise: number) => {
  const r = Math.abs(paise) / 100;
  const sign = paise < 0 ? "-" : "";
  if (r >= 1e7) return `${sign}₹${(r / 1e7).toFixed(2).replace(/\.?0+$/, "")} Cr`;
  if (r >= 1e5) return `${sign}₹${(r / 1e5).toFixed(2).replace(/\.?0+$/, "")} L`;
  return inr(paise);
};

type Tab = "ALL" | "PENDING" | "OVERDUE" | "PAID" | "DRAFTS";

export function InvoicesPage() {
  const { can } = useBillingAccess();
  const [sp, setSp] = useSearchParams();
  const [tab, setTab] = useState<Tab>(sp.get("tab") === "drafts" ? "DRAFTS" : "ALL");
  const [search, setSearch] = useState("");
  const dq = useDebounced(search, 300);
  // The period lives in the address, so it is still there after opening an invoice and coming back.
  const period = PERIODS.find((p) => p.value === sp.get("period"))?.value ?? "all";
  const range = periodDates(period, new Date(), { from: sp.get("from") ?? "", to: sp.get("to") ?? "" });
  const setParam = (key: string, value: string) => {
    setPicked(new Set());
    setSp((old) => { const n = new URLSearchParams(old); if (value && value !== "all") n.set(key, value); else n.delete(key); return n; }, { replace: true });
  };
  const q = useQuery({ queryKey: ["billing-invoices", tab, dq, range.from, range.to], queryFn: () => bill.get(`/sales/invoices?status=${tab === "DRAFTS" ? "ALL" : tab}&search=${encodeURIComponent(dq)}&limit=100${range.from ? `&startDate=${range.from}` : ""}${range.to ? `&endDate=${range.to}` : ""}`), enabled: tab !== "DRAFTS", placeholderData: (prev) => prev });
  const drafts = useQuery({ queryKey: ["billing-drafts"], queryFn: () => access.get("/drafts?kind=invoice") });
  const rows: any[] = q.data?.invoices ?? []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const counts = q.data?.counts;
  const totals = q.data?.totals;
  const direct = can("invoice.create");
  const toast = useToast();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = (rid: string) => setPicked((p) => { const n = new Set(p); if (n.has(rid)) n.delete(rid); else n.add(rid); return n; });
  /** The PDFs are fetched one by one and zipped on this device, so there is no limit on the server. */
  const downloadZip = async () => {
    const chosen = rows.filter((r) => picked.has(r.id));
    if (!chosen.length) return;
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      let done = 0;
      setBusy(`0 of ${chosen.length}`);
      for (const r of chosen) {
        const res = await fetch(fileUrl(`/sales/invoices/${r.id}`, "pdf"), { credentials: "same-origin" });
        if (!res.ok) throw new Error(`${r.invoice_no} could not be downloaded`);
        zip.file(`${String(r.invoice_no).replace(/[\\/:*?"<>|]/g, "-")} ${String(r.party_name).replace(/[\\/:*?"<>|]/g, "").slice(0, 30)}.pdf`, await res.arrayBuffer());
        setBusy(`${++done} of ${chosen.length}`);
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `invoices-${today()}.zip`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast("success", `${chosen.length} invoices downloaded`);
      setSelecting(false);
      setPicked(new Set());
    } catch (e) {
      toast("error", errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="pb-8">
      <PageHeader title="Sales invoices" icon={FileText} actions={<>{can("invoice.view") && tab !== "DRAFTS" && rows.length > 0 && <Button icon={selecting ? CheckSquare : Square} onClick={() => (setSelecting(!selecting), setPicked(new Set()))}>{selecting ? "Done" : "Select"}</Button>}{(direct || can("invoice.request")) && <Link to="/billing/invoices/new"><Button variant="primary" icon={Plus}>{direct ? "New invoice" : "Request invoice"}</Button></Link>}</>} />
      <div className="px-4 sm:px-6">
        <BillsTabs />
        {tab !== "DRAFTS" && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Select aria-label="Period" className="w-52" value={period} onChange={(e) => setParam("period", e.target.value as Period)} options={[...PERIODS]} />
            {period === "custom" ? (
              <>
                <input type="date" aria-label="From date" className="input w-40" value={range.from} max={range.to || undefined} onChange={(e) => setParam("from", e.target.value)} />
                <input type="date" aria-label="To date" className="input w-40" value={range.to} min={range.from || undefined} onChange={(e) => setParam("to", e.target.value)} />
              </>
            ) : (
              range.from && <span className="text-xs text-muted">{fmtDate(range.from)} to {fmtDate(range.to)}</span>
            )}
          </div>
        )}
        {totals && tab !== "DRAFTS" && (
          <div className="mb-3 grid grid-cols-3 gap-2">
            {[["Billed", totals.totalSalesPaise, "bg-brand-500"], ["Received", totals.totalPaidPaise, "bg-emerald-500"], ["Pending", totals.totalPendingPaise, "bg-amber-500"]].map(([l, v, dot]) => (
              <Card key={l as string} className="p-3 sm:p-4"><div className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-[0.07em] text-muted uppercase"><span aria-hidden className={`size-1.5 rounded-full ${dot}`} />{l}</div><div className="mt-1 text-[17px] font-semibold tracking-[-0.02em] tabular-nums sm:text-[22px]"><span className="sm:hidden">{inrShort(v as number)}</span><span className="hidden sm:inline">{inr(v as number)}</span></div></Card>
            ))}
          </div>
        )}
        <Tabs<Tab> value={tab} onChange={setTab} tabs={(["ALL", "PENDING", "OVERDUE", "PAID", "DRAFTS"] as Tab[]).map((v) => ({ value: v, label: v === "ALL" ? "All" : v[0] + v.slice(1).toLowerCase(), count: v === "DRAFTS" ? drafts.data?.data?.length || undefined : counts?.[v] }))} />
        <div className="relative my-3"><Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-slate-400" /><input className="input pl-8" placeholder="Search invoice number or customer" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        {tab === "DRAFTS" ? <DraftList drafts={drafts.data?.data ?? []} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-24" /> : rows.length === 0 ? (
          <Card><EmptyState icon={FileText} title={period === "all" ? "No invoices" : "No invoices in this period"} body={period !== "all" ? "Choose another period or All time." : direct ? "Create your first invoice." : can("invoice.request") ? "Request an invoice. It appears here once approved." : undefined} /></Card>
        ) : (
          <Card className="divide-y divide-line overflow-hidden">
            {rows.map((r) => (
              <Link key={r.id} to={`/billing/invoices/${r.id}`} onClick={selecting ? (e) => (e.preventDefault(), toggle(r.id)) : undefined} className={`flex items-center gap-3 px-3.5 py-3.5 hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-white/5 ${selecting && picked.has(r.id) ? "bg-brand-50 dark:bg-white/5" : ""}`}>
                {selecting && <input type="checkbox" readOnly checked={picked.has(r.id)} className="size-5 shrink-0 accent-brand-600" aria-label={`Select ${r.invoice_no}`} />}
                {!selecting && <Avatar name={r.party_name} size="lg" />}
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-2 font-medium leading-snug">{niceName(r.party_name)}</div>
                  <div className="text-xs text-muted">{r.invoice_no} · {fmtDate(r.date)}{r.status !== "PAID" && r.status !== "CANCELLED" && r.balance_amount_paise > 0 && r.due_date ? ` · due ${fmtDate(r.due_date)}` : ""}</div>
                </div>
                <div className="flex flex-col items-end gap-1"><div className="text-[14px] font-semibold tabular-nums">{inr(r.total_paise)}</div><Badge tone={INVOICE_STATUS_TONE[r.status] ?? "gray"}>{r.status}</Badge></div>
              </Link>
            ))}
          </Card>
        )}
      </div>
      {selecting && (
        <div className="fixed inset-x-0 bottom-14 z-30 border-t border-line bg-white p-3 lg:bottom-0 lg:left-60 dark:bg-night">
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            <div className="min-w-0 flex-1 text-[13px]"><b>{picked.size}</b> selected</div>
            <Button onClick={() => setPicked(picked.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)))}>{picked.size === rows.length ? "Clear" : "Select all"}</Button>
            <Button variant="primary" icon={Download} disabled={picked.size === 0 || !!busy} loading={!!busy} onClick={downloadZip}>{busy ? busy : "Download PDFs"}</Button>
          </div>
        </div>
      )}
      {!selecting && (direct || can("invoice.request")) && <Fab to="/billing/invoices/new" label="New invoice" mobileOnly />}
    </div>
  );
}

export function InvoiceDetailPage() {
  const { id } = useParams();
  const { can } = useBillingAccess();
  const qc = useQueryClient();
  const toast = useToast();
  const [pay, setPay] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [del, setDel] = useState(false);
  const [numberOpen, setNumberOpen] = useState(false);
  const [newNo, setNewNo] = useState("");
  const [newRef, setNewRef] = useState("");
  const [rmPay, setRmPay] = useState<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const nav = useNavigate();
  const [amt, setAmt] = useState("");
  const [pmode, setPmode] = useState("UPI");
  const [pdate, setPdate] = useState(today());
  const [putr, setPutr] = useState("");
  const [receiptMail, setReceiptMail] = useState<boolean | null>(null); // null = follow the company setting
  const [mailPay, setMailPay] = useState<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [reason, setReason] = useState("");
  const [cn, setCn] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [rep, setRep] = useState(false);
  const [tds, setTds] = useState(false);
  const [repFreq, setRepFreq] = useState("monthly");
  const [repFirst, setRepFirst] = useState("");
  const [repEnd, setRepEnd] = useState("");
  const [mailTo, setMailTo] = useState("");
  const [remind, setRemind] = useState(false);
  const billing = useQuery({ queryKey: ["billing-settings"], queryFn: () => bill.get("/settings/billing"), staleTime: 60_000, enabled: remind || pay });
  const [cnReason, setCnReason] = useState("");
  const [cnAmt, setCnAmt] = useState("");
  const q = useQuery({ queryKey: ["billing-invoice", id], queryFn: () => bill.get(`/sales/invoices/${id}`) });
  const inv = q.data?.invoice;
  const refresh = () => (qc.invalidateQueries({ queryKey: ["billing-invoice", id] }), qc.invalidateQueries({ queryKey: ["billing-invoices"] }));
  const payM = useMutation({
    mutationFn: () => bill.post(`/sales/invoices/${id}/payments`, { amountPaise: rupeesToPaise(amt), paymentMode: pmode, branchId: inv.branch_id, date: pdate, referenceNo: putr.trim() || undefined, notifyCustomer: receiptMail ?? undefined }),
    onSuccess: () => (toast("success", "Payment recorded"), setPay(false), setAmt(""), setPutr(""), setPdate(today()), setReceiptMail(null), refresh()),
    onError: (e) => toast("error", errMsg(e)),
  });
  const cancelM = useMutation({
    mutationFn: () => bill.post(`/sales/invoices/${id}/cancel`, { reason }),
    onSuccess: () => (toast("success", "Invoice cancelled"), setCancel(false), refresh()),
    onError: (e) => toast("error", errMsg(e)),
  });
  const numberM = useMutation({
    mutationFn: () => bill.put(`/sales/invoices/${id}/details`, { invoiceNo: newNo.trim(), reference: newRef.trim() }),
    onSuccess: () => (toast("success", "Saved"), setNumberOpen(false), refresh()),
    onError: (e) => toast("error", errMsg(e)),
  });
  const delM = useMutation({
    mutationFn: () => bill.del(`/sales/invoices/${id}`, { reason }),
    onSuccess: (r) => (toast("success", `Invoice deleted. ${r.invoiceNo ?? "Its"} number can be used again.`), qc.invalidateQueries({ queryKey: ["billing-invoices"] }), qc.invalidateQueries({ queryKey: ["billing-free-numbers"] }), nav("/billing/invoices")),
    onError: (e) => toast("error", errMsg(e)),
  });
  const rmM = useMutation({
    mutationFn: () => bill.del(`/sales/payments/${rmPay.id}`, { reason }),
    onSuccess: () => (toast("success", "Payment removed"), setRmPay(null), setReason(""), refresh()),
    onError: (e) => toast("error", errMsg(e)),
  });
  const cnM = useMutation({
    mutationFn: () => bill.post(`/sales/invoices/${id}/credit-note`, { branchId: inv.branch_id, date: today(), reason: cnReason, totalAmountPaise: cnAmt ? rupeesToPaise(cnAmt) : undefined }),
    onSuccess: () => (toast("success", "Credit note created"), setCn(false), setCnReason(""), setCnAmt(""), refresh(), qc.invalidateQueries({ queryKey: ["billing-credit-notes"] })),
    onError: (e) => toast("error", errMsg(e)),
  });
  const mailM = useMutation({
    mutationFn: () => bill.post(`/sales/invoices/${id}/email`, { to: mailTo || undefined }),
    onSuccess: (r) => (toast("success", `Email sent${r.provider ? ` via ${r.provider}` : ""}`), setMailOpen(false)),
    onError: (e) => toast("error", errMsg(e)),
  });
  const remindM = useMutation({
    mutationFn: () => bill.post(`/sales/invoices/${id}/email`, { kind: "reminder", to: mailTo || undefined }),
    onSuccess: () => (toast("success", "Reminder emailed"), setRemind(false)),
    onError: (e) => toast("error", errMsg(e)),
  });
  const receiptM = useMutation({
    mutationFn: () => bill.post(`/sales/invoices/${id}/payments/${mailPay.id}/email`, { to: mailTo || undefined }),
    onSuccess: () => (toast("success", "Receipt emailed"), setMailPay(null)),
    onError: (e) => toast("error", errMsg(e)),
  });
  const repM = useMutation({
    mutationFn: () => access.post("/recurring", { invoiceId: id, frequency: repFreq, firstRun: repFirst, endDate: repEnd || undefined }),
    onSuccess: () => (toast("success", "Scheduled. See Subscriptions."), setRep(false)),
    onError: (e) => toast("error", errMsg(e)),
  });
  const crmM = useMutation({
    mutationFn: () => bill.post(`/sales/invoices/${id}/crm`, {}),
    onSuccess: (r) => toast("success", r.message || "Sent to the CRM"),
    onError: (e) => toast("error", errMsg(e)),
  });
  if (q.isError) return <div className="p-4"><ErrorState error={q.error} /></div>;
  if (q.isLoading || !inv) return <div className="p-4"><Skeleton className="h-48" /></div>;
  const open = inv.status !== "CANCELLED" && inv.balance_amount_paise > 0;
  return (
    <div className="pb-10">
      <PageHeader title={inv.invoice_no} crumbs={[{ label: "Invoices", to: "/billing/invoices" }, { label: inv.invoice_no }]} subtitle={<Badge tone={INVOICE_STATUS_TONE[inv.status] ?? "gray"}>{inv.status}</Badge>}
        actions={<>
          {hasDigits(inv.party_phone ?? "") && <a href={telHref(inv.party_phone)}><Button icon={Phone}>Call</Button></a>}
          {hasDigits(inv.party_phone ?? "") && inv.status !== "CANCELLED" && <Button icon={MessageCircle} onClick={() => openWhatsApp(inv.party_phone, inv.balance_amount_paise > 0 && inv.paid_amount_paise === 0 && new Date(inv.due_date) < new Date() ? reminderMessage({ party: inv.party_name, outstandingPaise: inv.balance_amount_paise }) : invoiceMessage({ party: inv.party_name, invoiceNo: inv.invoice_no, totalPaise: inv.total_paise, balancePaise: inv.balance_amount_paise, dueDate: inv.due_date, token: inv.shareToken }))}>WhatsApp</Button>}
          <Button icon={Printer} onClick={() => window.open(fileUrl(`/sales/invoices/${inv.id}`, "pdf", true, inv.invoice_no), "_blank", "noopener")}>PDF</Button>
          <a href={fileUrl(`/sales/invoices/${inv.id}`, "docx", false, inv.invoice_no)}><Button icon={Download}>Word</Button></a>
          <Button onClick={() => window.open(withEntity(`/api/v1/billing/sales/invoices/${inv.id}/thermal?inline=1`), "_blank", "noopener")}>Receipt</Button>
          {can("payment.receive") && open && <Button onClick={() => setTds(true)}>TDS</Button>}
          {inv.status !== "CANCELLED" && <Button icon={Mail} onClick={() => (setMailTo(inv.party_email ?? ""), setMailOpen(true))}>Email</Button>}
          {open && <Button icon={BellRing} onClick={() => (setMailTo(inv.party_email ?? ""), setRemind(true))}>Remind</Button>}
          {can("invoice.approve") && inv.status !== "CANCELLED" && <Button icon={Send} loading={crmM.isPending} onClick={() => crmM.mutate()}>Send to CRM</Button>}
          {can("invoice.create") && inv.status !== "CANCELLED" && <Button onClick={() => (setRepFirst(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)), setRep(true))}>Repeat</Button>}
          {can("invoice.credit_note") && inv.status !== "CANCELLED" && <Button onClick={() => setCn(true)}>Credit note</Button>}
          {can("payment.receive") && open && <Button variant="primary" icon={Wallet} onClick={() => (setAmt(String(inv.balance_amount_paise / 100)), setPay(true))}>Record payment</Button>}
          {can("invoice.edit") && inv.paid_amount_paise === 0 && <Link to={`/billing/invoices/new?edit=${inv.id}`}><Button icon={Pencil}>Edit</Button></Link>}
          {can("invoice.edit") && <Button icon={Hash} onClick={() => (setNewNo(inv.invoice_no), setNewRef(inv.reference_no ?? ""), setNumberOpen(true))}>Number &amp; ref</Button>}
          {can("invoice.cancel") && inv.status !== "CANCELLED" && <Button icon={Ban} onClick={() => setCancel(true)}>Cancel</Button>}
          {can("invoice.delete") && <Button variant="danger" icon={Trash2} onClick={() => (setReason(""), setDel(true))}>Delete</Button>}
        </>} />
      <div className="mx-auto max-w-3xl space-y-3 px-4 sm:px-6">
        <Card className="p-3.5">
          <div className="flex justify-between gap-3">
            <div><div className="text-xs text-muted">Billed to</div><div className="font-semibold">{inv.party_name}</div><div className="text-xs text-muted">{inv.party_phone}{inv.party_gstin ? ` · GSTIN ${inv.party_gstin}` : ""}</div></div>
            <div className="text-right text-xs text-muted"><div>Date {fmtDate(inv.date)}</div><div>Due {fmtDate(inv.due_date)}</div>{inv.reference_no && <div className="mt-0.5 font-medium text-ink">Ref {inv.reference_no}</div>}</div>
          </div>
        </Card>
        {open && <AutoReminders invoiceId={inv.id} />}
        <Card className="divide-y divide-line">
          {inv.lines.map((l: any) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
            <div key={l.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0"><div className="font-medium">{l.name}</div><div className="text-xs text-muted">{l.quantity_thousandths / 1000} × {inr(l.unit_price_paise)}{l.discount_paise ? ` − ${inr(l.discount_paise)}` : ""} · GST {l.tax_rate_basis_points / 100}%{l.hsn_sac ? ` · HSN ${l.hsn_sac}` : ""}</div></div>
              <div className="font-medium tabular-nums">{inr(l.line_total_paise)}</div>
            </div>
          ))}
        </Card>
        <Card className="space-y-1 p-3.5 text-[13px]">
          {[["Subtotal", inv.subtotal_paise], ["Discount", -inv.discount_paise], ["GST", inv.tax_total_paise], ["Round off", inv.round_off_paise]].filter(([, v]) => v).map(([l, v]) => (
            <div key={l as string} className="flex justify-between"><span className="text-muted">{l}</span><span className="tabular-nums">{inr(v as number)}</span></div>
          ))}
          <div className="flex justify-between border-t border-line pt-2 text-base font-semibold"><span>Total</span><span className="tabular-nums">{inr(inv.total_paise)}</span></div>
          <div className="flex justify-between"><span className="text-muted">Received</span><span className="tabular-nums">{inr(inv.paid_amount_paise)}</span></div>
          <div className="flex justify-between font-medium"><span>Balance</span><span className="tabular-nums">{inr(inv.balance_amount_paise)}</span></div>
          {inv.amountInWords && <div className="pt-1 text-xs text-muted">{inv.amountInWords}</div>}
        </Card>
        {(inv.payments ?? []).length > 0 && (
          <Card className="divide-y divide-line">
            <div className="px-3.5 py-2 text-xs font-medium text-muted">Payments received</div>
            {inv.payments.map((p: any) => ( // eslint-disable-line @typescript-eslint/no-explicit-any
              <div key={p.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]">
                <div className="min-w-0"><div className="font-medium">{inr(p.amount_paise)} <span className="font-normal text-muted">· {p.mode}</span></div><div className="text-xs text-muted">{p.payment_no} · {fmtDate(p.date)}</div></div>
                <div className="flex shrink-0 items-center gap-1"><Button size="sm" variant="ghost" onClick={() => window.open(withEntity(`/api/v1/billing/payments/${p.id}/receipt?inline=1&name=${encodeURIComponent(p.payment_no)}`), "_blank", "noopener")}>Receipt</Button>
                {inv.status !== "CANCELLED" && <Button size="sm" variant="ghost" icon={Mail} onClick={() => (setMailTo(inv.party_email ?? ""), setMailPay(p))}>Email</Button>}
                {can("payment.remove") && <Button size="sm" variant="ghost" icon={Trash2} onClick={() => (setReason(""), setRmPay(p))}>Remove</Button>}</div>
              </div>
            ))}
          </Card>
        )}
        {inv.notes && <Card className="p-3.5 text-[13px]"><div className="mb-0.5 text-xs text-muted">Notes</div>{inv.notes}</Card>}
        <Attachments type="invoice" id={inv.id} />
      </div>
      <Dialog open={pay} onClose={() => setPay(false)} title="Record payment" footer={<><Button onClick={() => setPay(false)}>Cancel</Button><Button variant="primary" loading={payM.isPending} disabled={rupeesToPaise(amt) <= 0 || !pdate} onClick={() => payM.mutate()}>Save</Button></>}>
        <div className="space-y-3">
          <Field label="Amount (₹)"><input className="input" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Payment date"><input className="input" type="date" max={today()} value={pdate} onChange={(e) => setPdate(e.target.value)} /></Field>
            <Field label="Mode"><Select value={pmode} onChange={(e) => setPmode(e.target.value)} options={["UPI", "CASH", "BANK", "CARD", "NET_BANKING", "CHEQUE"].map((v) => ({ value: v, label: v.replace("_", " ") }))} /></Field>
          </div>
          <Field label="UTR / transaction no. (optional)" help="For UPI or bank transfers. For a cheque, the cheque number."><input className="input" value={putr} maxLength={60} onChange={(e) => setPutr(e.target.value)} placeholder="e.g. 412345678901" /></Field>
          <label className="flex min-h-9 cursor-pointer items-start gap-2.5 text-[13px]">
            <input type="checkbox" className="mt-0.5 size-4" checked={receiptMail ?? billing.data?.emailInvoiceAuto ?? true} onChange={(e) => setReceiptMail(e.target.checked)} />
            <span>Email the receipt to the customer<span className="block text-xs text-muted">{inv.party_email ? `To ${inv.party_email}` : "Sent only if this customer has an email address saved"}</span></span>
          </label>
        </div>
      </Dialog>
      <Dialog open={!!mailPay} onClose={() => setMailPay(null)} title="Email the receipt" footer={<><Button onClick={() => setMailPay(null)}>Cancel</Button><Button variant="primary" icon={Mail} loading={receiptM.isPending} disabled={!/^\S+@\S+\.\S+$/.test(mailTo)} onClick={() => receiptM.mutate()}>Send email</Button></>}>
        <div className="space-y-3">
          <p className="text-[13px] text-muted">{mailPay && `${inr(mailPay.amount_paise)} received on ${fmtDate(mailPay.date)} (${mailPay.payment_no}).`}</p>
          <Field label="Send to"><input className="input" type="email" inputMode="email" autoFocus value={mailTo} onChange={(e) => setMailTo(e.target.value)} placeholder="client@company.com" /></Field>
        </div>
      </Dialog>
      <TdsDialog open={tds} onClose={() => setTds(false)} kind="sale" path={`/sales/invoices/${inv.id}/tds`} taxablePaise={inv.subtotal_paise - inv.discount_paise} duePaise={inv.balance_amount_paise} onDone={refresh} />
      <Dialog open={rep} onClose={() => setRep(false)} title="Repeat this invoice" footer={<><Button onClick={() => setRep(false)}>Cancel</Button><Button variant="primary" loading={repM.isPending} disabled={!repFirst} onClick={() => repM.mutate()}>Start schedule</Button></>}>
        <RepeatFields frequency={repFreq} setFrequency={setRepFreq} firstRun={repFirst} setFirstRun={setRepFirst} endDate={repEnd} setEndDate={setRepEnd} />
      </Dialog>
      <Dialog open={mailOpen} onClose={() => setMailOpen(false)} title="Email this invoice" footer={<><Button onClick={() => setMailOpen(false)}>Cancel</Button><Button variant="primary" loading={mailM.isPending} disabled={!/^\S+@\S+\.\S+$/.test(mailTo)} onClick={() => mailM.mutate()}>Send email</Button></>}>
        <Field label="Send to" help="The client gets a link to view and pay the invoice"><input className="input" type="email" inputMode="email" autoFocus value={mailTo} onChange={(e) => setMailTo(e.target.value)} placeholder="client@company.com" /></Field>
      </Dialog>
      <Dialog open={remind} onClose={() => setRemind(false)} title="Payment reminder" footer={<>
          {hasDigits(inv.party_phone ?? "") && <Button icon={MessageCircle} disabled={billing.isLoading} onClick={() => (openWhatsApp(inv.party_phone, billing.data ? fillReminder(billing.data.billing.reminders.message, { customer: inv.party_name, invoice: inv.invoice_no, amount: inr(inv.balance_amount_paise), due: fmtDate(inv.due_date), link: invoiceLink(inv.shareToken) }) : reminderMessage({ party: inv.party_name, outstandingPaise: inv.balance_amount_paise })), setRemind(false))}>WhatsApp</Button>}
          <Button variant="primary" icon={Mail} loading={remindM.isPending} disabled={!/^\S+@\S+\.\S+$/.test(mailTo)} onClick={() => remindM.mutate()}>Email reminder</Button>
        </>}>
        <div className="space-y-3">
          <p className="text-[13px] text-muted">{inr(inv.balance_amount_paise)} is due on {fmtDate(inv.due_date)}. The wording comes from Billing settings, Reminders.</p>
          <Field label="Email to"><input className="input" type="email" inputMode="email" autoFocus value={mailTo} onChange={(e) => setMailTo(e.target.value)} placeholder="client@company.com" /></Field>
        </div>
      </Dialog>
      <Dialog open={cn} onClose={() => setCn(false)} title="Credit note" footer={<><Button onClick={() => setCn(false)}>Cancel</Button><Button variant="primary" loading={cnM.isPending} disabled={cnReason.trim().length < 3} onClick={async () => { if (await confirmCreate({ what: "credit note", numberType: "CREDIT_NOTE", party: inv.party_name, amountPaise: cnAmt ? rupeesToPaise(cnAmt) : inv.total_paise, note: `Against invoice ${inv.invoice_no}` })) cnM.mutate(); }}>Create</Button></>}>
        <div className="space-y-3">
          <Field label="Reason" required><input className="input" value={cnReason} onChange={(e) => setCnReason(e.target.value)} placeholder="e.g. Service not delivered" /></Field>
          <Field label="Amount (₹)" help="Leave empty to credit the whole invoice"><input className="input" inputMode="decimal" value={cnAmt} onChange={(e) => setCnAmt(e.target.value)} /></Field>
        </div>
      </Dialog>
      <Dialog open={numberOpen} onClose={() => setNumberOpen(false)} title="Invoice number and reference" footer={<><Button onClick={() => setNumberOpen(false)}>Cancel</Button><Button variant="primary" loading={numberM.isPending} disabled={!newNo.trim()} onClick={() => numberM.mutate()}>Save</Button></>}>
        <div className="space-y-4">
          <div><div className="mb-1.5 text-[13px] font-medium">Invoice number</div><BillNumberInput value={newNo} onChange={setNewNo} /></div>
          <Field label="Reference (optional)"><input className="input" value={newRef} maxLength={120} onChange={(e) => setNewRef(e.target.value)} placeholder="PO or order number" /></Field>
          {newNo.trim() !== inv.invoice_no && <p className="rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-800">Changing the number changes what prints on this invoice. If the customer already has it, or it was filed or pushed to the CRM under {inv.invoice_no}, tell them the new number.</p>}
        </div>
      </Dialog>
      <Dialog open={del} onClose={() => setDel(false)} title="Delete this invoice?" footer={<><Button onClick={() => setDel(false)}>Keep it</Button><Button variant="danger" loading={delM.isPending} disabled={reason.trim().length < 3} onClick={() => delM.mutate()}>Delete invoice</Button></>}>
        <div className="space-y-3">
          <p className="text-[13px] text-muted">Delete removes the invoice completely and frees the bill number <b>{inv.invoice_no}</b> for a new invoice. If you only want to stop using it, use <b>Cancel</b>: the number stays on a cancelled invoice that you can edit and give to another client later.</p>
          {inv.paid_amount_paise > 0 && <p className="rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-800">This invoice has payments. Remove the payment records first (the Remove buttons under Payments received), then delete it.</p>}
          <Field label="Reason"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is it being deleted?" /></Field>
        </div>
      </Dialog>
      <Dialog open={!!rmPay} onClose={() => setRmPay(null)} title="Remove this payment?" footer={<><Button onClick={() => setRmPay(null)}>Keep it</Button><Button variant="danger" loading={rmM.isPending} disabled={reason.trim().length < 3} onClick={() => rmM.mutate()}>Remove payment</Button></>}>
        <div className="space-y-3">
          <p className="text-[13px] text-muted">{rmPay ? `${inr(rmPay.amount_paise)} (${rmPay.mode}, ${rmPay.payment_no}) is taken back out of ${String(rmPay.mode).startsWith("TDS") ? "TDS receivable" : "cash or bank"}, and the customer owes it again.` : ""}</p>
          <Field label="Reason"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice, cheque bounced..." /></Field>
        </div>
      </Dialog>
      <Dialog open={cancel} onClose={() => setCancel(false)} title="Cancel this invoice?" footer={<><Button onClick={() => setCancel(false)}>Keep it</Button><Button variant="danger" loading={cancelM.isPending} disabled={reason.trim().length < 3} onClick={() => cancelM.mutate()}>Cancel invoice</Button></>}>
        <Field label="Reason" required><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Dialog>
    </div>
  );
}

void Download;

function DraftList({ drafts }: { drafts: any[] }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const qc = useQueryClient();
  const del = useMutation({ mutationFn: (id: string) => access.del(`/drafts/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["billing-drafts"] }) });
  if (!drafts.length) return <Card><EmptyState icon={FileText} title="No drafts" body="Use Save as draft on the new invoice screen to keep one for later." /></Card>;
  return (
    <Card className="divide-y divide-line">
      {drafts.map((d) => (
        <div key={d.id} className="flex items-center gap-3 px-3.5 py-3">
          <Link to={`/billing/invoices/new?draft=${d.id}`} className="min-w-0 flex-1"><div className="truncate font-medium">{d.title || "Untitled invoice"}</div><div className="text-xs text-muted">Saved {fmtDate(d.updated_at)}</div></Link>
          <Button size="sm" variant="ghost" onClick={() => del.mutate(d.id)}>Delete</Button>
        </div>
      ))}
    </Card>
  );
}
