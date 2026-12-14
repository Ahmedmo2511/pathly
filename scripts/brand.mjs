import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const purple = "#7029F5",
  navy = "#09052B",
  white = "#FFFFFF",
  lavender = "#B58AFF";
const svg = (w, h, children) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${children}</svg>`;
const mark = (
  color,
) => `<g fill="none" stroke="${color}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round">
  <path d="M6 15A20 20 0 1 1 5 30"/>
  <path d="M15 33V16h14M15 24h8l4 4 9-10"/>
</g>`;
// Outlined lettering keeps standalone exports independent of installed fonts.
const word = (
  ink,
  accent,
) => `<g fill="none" stroke="${ink}" stroke-width="4.8">
  <path d="M61 37V11h18M61 23h15"/>
  <circle cx="88" cy="27" r="8.5"/>
  <path d="M116 22a8.5 8.5 0 1 0 0 10M122 17v11q0 7.5 7 7.5t7-7.5V17m0 0v20"/>
  <g stroke="${accent}" stroke-linejoin="round">${[141, 160, 179].map((x) => `<path d="M${x} 19.5h14l-14 15h15"/>`).join("")}</g>
</g>`;
const full = (color, ink = color) =>
  svg(200, 48, mark(color) + word(ink, color));
const assets = {
  "logo-light": full(purple, navy),
  "logo-dark": full(lavender, white),
  "logo-symbol": svg(48, 48, mark(purple)),
  "logo-purple": full(purple),
  "logo-white": full(white),
  "logo-navy": full(navy),
  "app-icon": svg(
    64,
    64,
    `<rect width="64" height="64" rx="16" fill="${purple}"/><g transform="translate(8 8)">${mark(white)}</g>`,
  ),
  favicon: svg(48, 48, mark(purple)),
  splash: svg(
    240,
    180,
    `<g transform="translate(72 8) scale(2)">${mark(purple)}</g><g transform="translate(-6 99) scale(1.25)">${word(navy, purple)}</g>`,
  ),
  "social-preview": svg(
    1200,
    630,
    `<rect width="1200" height="630" fill="#F0E9FF"/><g transform="translate(200 177) scale(4)">${mark(purple) + word(navy, purple)}</g><text x="600" y="460" fill="${navy}" font-family="sans-serif" font-weight="bold" font-size="48" text-anchor="middle">Focus better. Achieve more.</text>`,
  ),
};
mkdirSync("public/brand", { recursive: true });
for (const [name, content] of Object.entries(assets))
  writeFileSync("public/brand/" + name + ".svg", content + "\n");
writeFileSync("src/app/icon.svg", assets.favicon + "\n");
await sharp(Buffer.from(assets["social-preview"]))
  .png()
  .toFile("public/brand/social-preview.png");
await sharp(Buffer.from(assets["app-icon"]))
  .resize(512)
  .png()
  .toFile("public/brand/app-icon.png");
