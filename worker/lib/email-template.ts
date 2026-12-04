// The one look for every email the app sends: invoices, reminders, receipts, account and notification mail.
// Tables and inline styles only, because mail programs ignore most modern CSS.
import { escapeHtml } from "../../shared/templating";

const NAVY = "#141E2E";
const ORANGE = "#F47A20";
const FONT = "-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif";

export type Tone = "orange" | "green" | "red" | "amber";
const TONES: Record<Tone, { bg: string; fg: string; edge: string }> = {
  orange: { bg: "#FFF4EA", fg: "#B45309", edge: ORANGE },
  amber: { bg: "#FFF8E6", fg: "#92600A", edge: "#E0A100" },
  green: { bg: "#EAF8F0", fg: "#127A47", edge: "#1F9D61" },
  red: { bg: "#FDEDED", fg: "#B3261E", edge: "#D93025" },
};

export const para = (html: string) => `<p style="margin:0 0 14px;white-space:pre-line">${html}</p>`;

/** The large figure with a status pill, and the facts under it. All values are escaped here. */
export function summaryCard(o: { label: string; amount: string; tone: Tone; badge?: string; rows: [string, string][] }) {
  const t = TONES[o.tone];
  const rows = o.rows
    .map(([k, v], i) => {
      const line = i ? "border-top:1px solid #EDF0F5;" : "";
      return `<tr><td style="padding:9px 0;${line}font:13px/1.4 ${FONT};color:#6B7686">${escapeHtml(k)}</td><td align="right" style="padding:9px 0;${line}font:600 13px/1.4 ${FONT};color:${NAVY}">${escapeHtml(v)}</td></tr>`;
    })
    .join("");
  const badge = o.badge ? `<div style="margin-top:10px"><span style="display:inline-block;padding:6px 12px;border-radius:99px;background:#ffffff;border:1px solid ${t.edge};font:700 12px/1 ${FONT};color:${t.fg}">${escapeHtml(o.badge)}</span></div>` : "";
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 8px;border:1px solid #E6E9F0;border-radius:12px;border-collapse:separate;overflow:hidden">
<tr><td style="padding:20px 22px;background:${t.bg};border-left:4px solid ${t.edge}">
<div style="font:700 11px/1 ${FONT};letter-spacing:1.2px;text-transform:uppercase;color:${t.fg}">${escapeHtml(o.label)}</div>
<div style="font:800 32px/1.2 ${FONT};color:${NAVY};margin-top:8px">${escapeHtml(o.amount)}</div>
${badge}
</td></tr>
<tr><td style="padding:6px 22px 8px;background:#ffffff"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rows}</table></td></tr>
</table>`;
}

export function emailShell(o: { brand: string; heading: string; preheader?: string; bodyHtml: string; cta?: { label: string; url: string }; footer?: string[]; /** Public address of the app, for the logo */ origin?: string }) {
  const origin = (o.origin ?? "").replace(/\/+$/, "");
  const logo = origin.startsWith("https://") ? `<td style="padding-right:12px"><img src="${escapeHtml(origin)}/apple-touch-icon.png" width="40" height="40" alt="" style="display:block;border-radius:10px;background:#ffffff"></td>` : "";
  const cta = o.cta
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:22px 0 6px"><tr><td align="center">
<a href="${escapeHtml(o.cta.url)}" style="display:block;padding:15px 28px;border-radius:10px;background:${ORANGE};font:700 15px/1 ${FONT};color:#ffffff;text-decoration:none;text-align:center">${escapeHtml(o.cta.label)} &rarr;</a>
</td></tr></table>
<p style="margin:12px 0 0;font:12px/1.5 ${FONT};color:#8A93A3;text-align:center">Button not working? Paste this link into your browser:<br><a href="${escapeHtml(o.cta.url)}" style="color:#8A93A3;word-break:break-all">${escapeHtml(o.cta.url)}</a></p>`
    : "";
  const footer = (o.footer ?? []).filter(Boolean).map(escapeHtml).join("<br>");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#F1F3F8">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(o.preheader ?? o.heading)}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#F1F3F8"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 18px rgba(20,30,46,.08)">
<tr><td style="background:${NAVY};padding:22px 28px"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>${logo}<td style="font:800 19px/1.25 ${FONT};color:#ffffff">${escapeHtml(o.brand)}</td></tr></table></td></tr>
<tr><td style="height:4px;background:${ORANGE};font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:30px 28px 28px;font:15px/1.65 ${FONT};color:#2B3648">
<h1 style="margin:0 0 14px;font:800 23px/1.3 ${FONT};color:${NAVY}">${escapeHtml(o.heading)}</h1>
${o.bodyHtml}
${cta}
</td></tr>
${footer ? `<tr><td style="padding:18px 28px 24px;background:#F8F9FC;border-top:1px solid #EDF0F5;font:12px/1.7 ${FONT};color:#8A93A3;text-align:center">${footer}</td></tr>` : ""}
</table></td></tr></table></body></html>`;
}
