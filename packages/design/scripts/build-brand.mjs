// Composes marketing artwork from the editable SVG sources and exports PNGs.
// Requires rsvg-convert (librsvg). Run with `npm run build:brand -w @noodl/design`.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (path) => readFileSync(join(root, path), 'utf8');
const out = join(root, 'brand/export');
// Illustrations are authored in src/illustrations.ts (shared with the apps); write them out as SVG files first.
const { ILLUSTRATIONS } = await import('../dist/index.js');
for (const [name, xml] of Object.entries(ILLUSTRATIONS))
  writeFileSync(join(root, `illustrations/src/${name}.svg`), xml);
mkdirSync(out, { recursive: true });
mkdirSync(join(root, 'brand/generated'), { recursive: true });

/** Place a source SVG inside another at the given box, keeping its viewBox. */
function nest(svg, x, y, width, height) {
  return svg.replace(/^<svg /, `<svg x="${x}" y="${y}" width="${width}" height="${height}" `);
}

const FONT =
  "font-family=\"'Atkinson Hyperlegible Next', 'Atkinson Hyperlegible', system-ui, sans-serif\"";

function banner({ width, height, tagline, sub }) {
  const wordmark = nest(
    src('brand/src/wordmark-light.svg'),
    72,
    height * 0.2,
    width * 0.36,
    width * 0.36 * (136 / 420),
  );
  const people = nest(
    src('illustrations/src/pebble-people.svg'),
    width * 0.5,
    height * 0.14,
    width * 0.46,
    width * 0.46 * (360 / 560),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <rect width="${width}" height="${height}" fill="#FFF6EA"/>
  <circle cx="${width * 0.93}" cy="${height * 0.08}" r="${height * 0.22}" fill="#FFC94D" opacity="0.25"/>
  ${wordmark}
  <text x="80" y="${height * 0.62}" ${FONT} font-size="${width * 0.032}" font-weight="700" fill="#2A1638">${tagline}</text>
  <text x="80" y="${height * 0.62 + width * 0.042}" ${FONT} font-size="${width * 0.02}" fill="#5E4A6B">${sub}</text>
  ${people}
</svg>
`;
}

const artwork = {
  'readme-banner': banner({
    width: 1280,
    height: 480,
    tagline: 'Friends, dates and more.',
    sub: 'On your terms, with consent built in.',
  }),
  'social-card': banner({
    width: 1200,
    height: 630,
    tagline: 'Friends, dates and more.',
    sub: 'On your terms, with consent built in.',
  }),
  splash: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1284 2778" width="1284" height="2778">
  <rect width="1284" height="2778" fill="#2A1638"/>
  ${nest(src('brand/src/wordmark-dark.svg'), 242, 1250, 800, 800 * (136 / 420))}
</svg>
`,
};

for (const [name, svg] of Object.entries(artwork)) {
  writeFileSync(join(root, `brand/generated/${name}.svg`), svg);
  execFileSync('rsvg-convert', [
    join(root, `brand/generated/${name}.svg`),
    '-o',
    join(out, `${name}.png`),
  ]);
}

const icons = [
  ['brand/src/icon.svg', 'icon-1024.png', 1024],
  ['brand/src/icon-rounded.svg', 'icon-rounded-512.png', 512],
  ['brand/src/icon-foreground.svg', 'adaptive-foreground-1024.png', 1024],
  ['brand/src/icon-background.svg', 'adaptive-background-1024.png', 1024],
  ['brand/src/icon-monochrome.svg', 'adaptive-monochrome-1024.png', 1024],
  ['brand/src/icon-rounded.svg', 'favicon-192.png', 192],
  ['brand/src/icon-rounded.svg', 'favicon-32.png', 32],
  ['brand/src/icon.svg', 'apple-touch-icon-180.png', 180],
  ['brand/src/wordmark-light.svg', 'wordmark-light-1200.png', 1200],
  ['brand/src/wordmark-dark.svg', 'wordmark-dark-1200.png', 1200],
  ['illustrations/src/pebble-people.svg', 'pebble-people-1120.png', 1120],
  ['illustrations/src/verification.svg', 'verification-960.png', 960],
  ['illustrations/src/error.svg', 'error-960.png', 960],
  ['illustrations/src/offline.svg', 'offline-960.png', 960],
  ['illustrations/src/intents.svg', 'intents-960.png', 960],
];
for (const [from, to, size] of icons) {
  execFileSync('rsvg-convert', ['-w', String(size), join(root, from), '-o', join(out, to)]);
}
process.stdout.write(
  `Exported ${Object.keys(artwork).length + icons.length} files to brand/export\n`,
);
