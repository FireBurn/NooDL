// Composes app screenshots into store-ready frames (1290 x 2796, the current
// largest iPhone size; Google Play accepts the same aspect ratio).
// Usage: node scripts/store-frames.mjs <screenshot-dir> <out-dir>
// Screenshots must show fictitious seed data only.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , inDir = 'screenshots', outDir = 'store-frames'] = process.argv;
mkdirSync(outDir, { recursive: true });

const CAPTIONS = {
  '01-welcome': ['Friends, dates and more.', 'On your terms.'],
  '03-discover': ['See why you match,', 'in plain words.'],
  '04-person': ['Badges say exactly', 'what was checked.'],
  '06-chat': ['Nothing intimate arrives', 'unless you say yes.'],
  '08-contact': ['You decide who can', 'contact you, and how.'],
  '10-health': ['Private reminders.', 'Never shared.'],
};

const W = 1290;
const H = 2796;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const FONT = "font-family=\"'Bricolage Grotesque', 'Atkinson Hyperlegible Next', sans-serif\"";

for (const file of readdirSync(inDir).filter((f) => f.startsWith('light-') && f.endsWith('.png'))) {
  const key = file.replace(/^light-/, '').replace(/\.png$/, '');
  const caption = CAPTIONS[key];
  if (!caption) continue;
  const png = readFileSync(join(inDir, file)).toString('base64');
  const shotW = 1030;
  const shotH = Math.round(shotW * (915 / 412));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="n" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFC94D"/><stop offset="1" stop-color="#FF7A59"/></linearGradient>
    <clipPath id="c"><rect x="${(W - shotW) / 2}" y="560" width="${shotW}" height="${shotH}" rx="64"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="#2A1638"/>
  <circle cx="${W - 120}" cy="160" r="260" fill="#FFC94D" opacity="0.12"/>
  <text x="${W / 2}" y="250" text-anchor="middle" ${FONT} font-weight="800" font-size="96" fill="#FFF6EA">${esc(caption[0])}</text>
  <text x="${W / 2}" y="370" text-anchor="middle" ${FONT} font-weight="800" font-size="96" fill="#FFC94D">${esc(caption[1])}</text>
  <path d="M 380 460 C 520 430 760 490 910 450" fill="none" stroke="url(#n)" stroke-width="14" stroke-linecap="round"/>
  <rect x="${(W - shotW) / 2 - 16}" y="544" width="${shotW + 32}" height="${shotH + 32}" rx="80" fill="#1A0F24"/>
  <image x="${(W - shotW) / 2}" y="560" width="${shotW}" height="${shotH}" clip-path="url(#c)" preserveAspectRatio="xMidYMin slice" xlink:href="data:image/png;base64,${png}"/>
</svg>`;
  const svgPath = join(outDir, `${key}.svg`);
  writeFileSync(svgPath, svg);
  execFileSync('rsvg-convert', [svgPath, '-o', join(outDir, `${key}.png`)]);
}
process.stdout.write(`Store frames written to ${outDir}\n`);
