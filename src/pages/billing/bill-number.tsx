import { cn } from "../../components/ui";

/** "GX/26/26-27" -> prefix "GX/", number "26", suffix "/26-27". A number without that shape stays in the middle box. */
export function splitBillNumber(value: string): [string, string, string] {
  const m = /^(.*?)(\d+)((?:[/-]\d{2}-\d{2})?)$/.exec(value);
  return m ? [m[1]!, m[2]!, m[3]!] : ["", value, ""];
}

const box = "h-11 min-w-0 border border-line bg-canvas text-[15px] font-semibold tabular-nums outline-none focus:relative focus:z-10 focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-500/20 dark:focus:bg-night";

/** Three joined boxes, every part editable: prefix, running number, year. */
export function BillNumberInput({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [prefix, number, suffix] = splitBillNumber(value);
  const set = (p: string, n: string, s: string) => onChange(`${p}${n}${s}`);
  return (
    <div className="flex w-full max-w-md">
      <input aria-label="Number prefix" disabled={disabled} className={cn(box, "w-24 shrink rounded-l-lg px-3 text-right text-muted")} value={prefix} onChange={(e) => set(e.target.value, number, suffix)} />
      <input aria-label="Invoice number" disabled={disabled} inputMode="numeric" className={cn(box, "-ml-px w-20 flex-1 px-3 text-ink")} value={number} onChange={(e) => set(prefix, e.target.value, suffix)} />
      <input aria-label="Number suffix" disabled={disabled} className={cn(box, "-ml-px w-28 shrink rounded-r-lg px-3 text-muted")} value={suffix} onChange={(e) => set(prefix, number, e.target.value)} />
    </div>
  );
}
