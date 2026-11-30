// The Gexart One app icon: the hexagon G on a deep midnight field with a warm glow.
//   node scripts/app-icons.mjs
// Writes the Android launcher and splash art, and the installable web app icons.
import { mkdirSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { markSvg, MARK_VIEWBOX } from "../shared/brand.ts";

const png = (svg, width) => new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
const ratio = MARK_VIEWBOX.h / MARK_VIEWBOX.w;

/** The mark placed in a square of `size`, `scale` = its height as a share of the square. */
function mark(size, scale, uid) {
  const h = size * scale;
  const w = h / ratio;
  const svg = markSvg({ variant: "dark", uid, size: w });
  return svg.replace("<svg ", `<svg x="${(size - w) / 2}" y="${(size - h) / 2}" `);
}

const field = (s, uid) => `
<defs>
<linearGradient id="${uid}bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22345A"/><stop offset=".48" stop-color="#101A30"/><stop offset="1" stop-color="#070B15"/></linearGradient>
<radialGradient id="${uid}glow" cx=".5" cy=".58" r=".46"><stop offset="0" stop-color="#F47A20" stop-opacity=".55"/><stop offset=".55" stop-color="#F47A20" stop-opacity=".14"/><stop offset="1" stop-color="#F47A20" stop-opacity="0"/></radialGradient>
<linearGradient id="${uid}sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>
<rect width="${s}" height="${s}" fill="url(#${uid}bg)"/>
<rect width="${s}" height="${s}" fill="url(#${uid}glow)"/>
<rect width="${s}" height="${s}" fill="url(#${uid}sheen)"/>`;

const doc = (s, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">${body}</svg>`;

// Web / installable app
writeFileSync("public/icon-v3-192.png", png(doc(512, field(512, "a") + mark(512, 0.62, "m1")), 192));
writeFileSync("public/icon-v3-512.png", png(doc(512, field(512, "b") + mark(512, 0.62, "m2")), 512));
writeFileSync("public/icon-v3-maskable-512.png", png(doc(512, field(512, "c") + mark(512, 0.5, "m3")), 512));
writeFileSync("public/apple-touch-icon.png", png(doc(512, field(512, "d") + mark(512, 0.6, "m4")), 180));

// Android: adaptive background + foreground (108dp canvas, mark inside the 66dp safe circle) and the splash logo
const res = "android/app/src/main/res";
mkdirSync(`${res}/drawable-nodpi`, { recursive: true });
writeFileSync(`${res}/drawable-nodpi/ic_launcher_bg.png`, png(doc(432, field(432, "e")), 432));
writeFileSync(`${res}/drawable-nodpi/splash_logo.png`, png(doc(432, mark(432, 0.5, "m5")), 432));
for (const [d, px] of Object.entries({ mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 })) {
  writeFileSync(`${res}/mipmap-${d}/ic_launcher_foreground.png`, png(doc(432, mark(432, 0.42, `an${d}`)), px));
}
// A preview of how the launcher shows it (rounded square)
const preview = doc(512, `<clipPath id="r"><rect width="512" height="512" rx="116"/></clipPath><g clip-path="url(#r)">${field(512, "p")}${mark(512, 0.62, "m6")}</g>`);
writeFileSync(process.env.ICON_PREVIEW || "icon-preview.png", png(preview, 384));
console.log("app icons written");
