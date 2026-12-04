/**
 * Tax deducted at source is stored as a payment into the TDS account (mode BANK), with its section and rate in the
 * note. People should see it as "TDS 10%", not as money in the bank, so every list that shows payments uses this.
 */
const MARK = 'TDS deducted ';

/** SQL for the mode to group and filter by: "TDS" for tax deducted, otherwise how the money moved. */
export const shownModeSql = (prefix = '') => `CASE WHEN ${prefix}notes LIKE '${MARK}%' THEN 'TDS' ELSE ${prefix}mode END`;

/** The same row with `mode` replaced by "TDS 10%" when it is tax deducted. */
export function shownPayment<T extends Record<string, any>>(p: T): T {
  const notes = String(p.notes ?? '');
  if (!notes.startsWith(MARK)) return p;
  const rate = Number(/([\d.]+)%\)/.exec(notes)?.[1] ?? 0);
  return { ...p, mode: rate > 0 ? `TDS ${rate}%` : 'TDS' };
}

/** The rate to write down: the one chosen, or worked out from an exact amount typed in. */
export const tdsRate = (taxablePaise: number, amountPaise: number | undefined, chosen: number) =>
  amountPaise && taxablePaise > 0 ? Math.round((amountPaise * 10000) / taxablePaise) / 100 : chosen;
