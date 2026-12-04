// The Gexart One app icon, "Sales Rise": the hexagon G with a rising arrow over sales bars on a deep midnight field.
//   node scripts/app-icons.mjs
// Writes the Android launcher, splash and in-app logo art, the favicon and the installable web app icons.
import { mkdirSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { markSvg, MARK_VIEWBOX } from "../shared/brand.ts";

const png = (svg, width) => new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
const ratio = MARK_VIEWBOX.h / MARK_VIEWBOX.w;
const BRIGHT = { "#EE6E14": "#FF5A00", "#F47A20": "#FF7A14", "#F68A3A": "#FF9A2E", "#F4B888": "#FFC15A", "#EADFD3": "#FFE29A" };

// Everything below is drawn on a 512 x 512 board.
function mark(uid) {
  const h = 512 * 0.46, w = h / ratio;
  const svg = Object.entries(BRIGHT).reduce((s, [a, b]) => s.replaceAll(`stop-color="${a}"`, `stop-color="${b}"`), markSvg({ variant: "dark", uid, size: w }));
  return svg.replace("<svg ", `<svg x="${222 - w / 2}" y="${220 - h / 2}" `);
}
const shadow = (id, dy, blur, color, a) => `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feDropShadow dx="0" dy="${dy}" stdDeviation="${blur}" flood-color="${color}" flood-opacity="${a}"/></filter>`;

/** The midnight field with its warm glow, filling the whole board. */
const field = (u) => `<defs>
<linearGradient id="${u}bg" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#182136"/><stop offset="1" stop-color="#03050A"/></linearGradient>
<radialGradient id="${u}gl" cx=".7" cy=".3" r=".55"><stop offset="0" stop-color="#FF6A00" stop-opacity=".5"/><stop offset="1" stop-color="#FF6A00" stop-opacity="0"/></radialGradient>
</defs><rect width="512" height="512" fill="url(#${u}bg)"/><rect width="512" height="512" fill="url(#${u}gl)"/>`;

/** The sales bars; `depth` is how far down they run, so a shrunk board still reaches the bottom edge. */
const bars = (u, depth = 540) => `<defs><linearGradient id="${u}bar" gradientUnits="userSpaceOnUse" x1="0" y1="218" x2="0" y2="540"><stop offset="0" stop-color="#FF8A28" stop-opacity=".75"/><stop offset="1" stop-color="#FF8A28" stop-opacity=".04"/></linearGradient></defs>
${[[70, 392], [152, 360], [234, 322], [316, 276], [398, 218]].map(([x, y]) => `<rect x="${x}" y="${y}" width="52" height="${depth - y}" rx="14" fill="url(#${u}bar)"/>`).join("")}`;

/** The G and the arrow. */
const rise = (u, arrow = "#FFD27A") => `<defs>${shadow(`${u}sh`, 18, 16, "#000000", 0.75)}${shadow(`${u}glow`, 0, 12, "#FF7A14", 0.95)}</defs>
<g filter="url(#${u}sh)">${mark(`${u}m`)}</g>
<g filter="url(#${u}glow)" fill="none" stroke="${arrow}" stroke-width="19" stroke-linecap="round" stroke-linejoin="round"><path d="M84 420L196 372L272 392L424 150"/><path d="M356 160L428 143L438 217"/></g>`;

/** Shrinks a drawing about the middle of the board, to keep it inside what a launcher shows. */
const shrink = (k, body) => `<g transform="translate(${256 * (1 - k)} ${256 * (1 - k)}) scale(${k})">${body}</g>`;
const doc = (body, view = "0 0 512 512") => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="${view}">${body}</svg>`;
const tile = (u, body) => doc(`<clipPath id="${u}r"><rect width="512" height="512" rx="116"/></clipPath><g clip-path="url(#${u}r)">${body}</g>`);
const full = (u) => field(u) + bars(u) + rise(u);

// Web / installable app. The version in the name makes phones and browsers fetch the new art.
writeFileSync("public/icon-v4-192.png", png(doc(full("a")), 192));
writeFileSync("public/icon-v4-512.png", png(doc(full("b")), 512));
writeFileSync("public/icon-v4-maskable-512.png", png(doc(field("c") + bars("c") + shrink(0.84, rise("c"))), 512));
writeFileSync("public/apple-touch-icon.png", png(doc(full("d")), 180));
writeFileSync("public/favicon.svg", tile("f", full("f")));
writeFileSync("public/favicon-32.png", png(tile("g", full("g")), 32));

// Android: the adaptive icon shows the middle two thirds of its layers, so the board is shrunk into that part.
const res = "android/app/src/main/res";
mkdirSync(`${res}/drawable-nodpi`, { recursive: true });
writeFileSync(`${res}/drawable-nodpi/ic_launcher_bg.png`, png(doc(field("e") + shrink(0.65, bars("e", 760))), 432));
for (const [d, px] of Object.entries({ mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 })) {
  writeFileSync(`${res}/mipmap-${d}/ic_launcher_foreground.png`, png(doc(shrink(0.65, rise(`an${d}`))), px));
}
// The system splash clips to a circle; inside the app the logo is cropped close. The arrow is deeper there to show on light screens too.
writeFileSync(`${res}/drawable-nodpi/splash_logo.png`, png(doc(shrink(0.63, rise("s", "#FFAA33"))), 432));
writeFileSync(`${res}/drawable-nodpi/app_logo.png`, png(doc(rise("l", "#FFAA33"), "66 66 400 400"), 432));

// A preview of how the launcher shows it (rounded square)
writeFileSync(process.env.ICON_PREVIEW || "icon-preview.png", png(tile("p", full("p")), 384));
console.log("app icons written");
