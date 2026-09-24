/**
 * Original NooDL illustrations as SVG source. Pebble characters are
 * deliberately abstract: no gender, skin tone, age or body type implied.
 * Colours are fixed so the drawings read the same in light and dark themes.
 */
const INK = '#1A0F24';
const TEAL = '#5CC8B8';
const LILAC = '#B9A7C9';
const CORAL = '#FF9A7F';
const GOLD = '#FFC94D';

const noodle = (id: string) =>
  `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFC94D"/><stop offset="1" stop-color="#FF7A59"/></linearGradient></defs>`;

function face(cx: number, cy: number, mood: 'smile' | 'flat' | 'o' = 'smile'): string {
  const eyes = `<circle cx="${cx - 12}" cy="${cy}" r="5" fill="${INK}"/><circle cx="${cx + 12}" cy="${cy}" r="5" fill="${INK}"/>`;
  const mouth =
    mood === 'smile'
      ? `<path d="M ${cx - 10} ${cy + 16} Q ${cx} ${cy + 24} ${cx + 10} ${cy + 16}" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`
      : mood === 'flat'
        ? `<path d="M ${cx - 8} ${cy + 18} H ${cx + 8}" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>`
        : `<circle cx="${cx}" cy="${cy + 18}" r="5" fill="none" stroke="${INK}" stroke-width="4"/>`;
  return eyes + mouth;
}

function pebble(x: number, base: number, width: number, height: number, colour: string): string {
  const l = x;
  const r = x + width;
  const top = base - height;
  return `<path d="M ${l} ${base} C ${l - 8} ${base - height * 0.55} ${l + width * 0.15} ${top} ${x + width / 2} ${top} C ${r - width * 0.15} ${top} ${r + 8} ${base - height * 0.55} ${r} ${base} Z" fill="${colour}"/>`;
}

const svg = (w: number, h: number, body: string, label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${body}</svg>`;

/** Two pebbles and a shield: private checks. */
export const verificationIllustration = svg(
  320,
  220,
  noodle('v') +
    pebble(40, 200, 110, 150, TEAL) +
    face(95, 110) +
    `<path d="M 230 40 L 280 58 V 104 C 280 140 258 164 230 178 C 202 164 180 140 180 104 V 58 Z" fill="${GOLD}"/>` +
    `<path d="M 208 108 L 224 124 L 254 92" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M 10 206 C 90 206 140 196 190 186 C 230 178 270 196 310 206" fill="none" stroke="url(#v)" stroke-width="8" stroke-linecap="round"/>`,
  'A character beside a shield with a tick',
);

/** A pebble holding a tangled noodle: something went wrong. */
export const errorIllustration = svg(
  320,
  220,
  noodle('e') +
    pebble(100, 200, 120, 150, LILAC) +
    face(160, 110, 'o') +
    `<path d="M 40 180 C 60 120 110 190 90 140 C 70 90 150 120 130 80 C 115 50 175 60 165 95 C 155 130 215 90 220 130 C 226 170 270 120 285 170" fill="none" stroke="url(#e)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`,
  'A character tangled in a noodle',
);

/** A pebble with a cloud and a broken line: offline. */
export const offlineIllustration = svg(
  320,
  220,
  noodle('o') +
    pebble(50, 200, 110, 140, CORAL) +
    face(105, 115, 'flat') +
    `<path d="M 205 90 C 190 90 182 78 190 66 C 186 48 208 40 220 52 C 228 34 258 36 262 58 C 280 58 286 82 270 90 Z" fill="${LILAC}"/>` +
    `<path d="M 170 180 C 190 170 200 160 212 150" fill="none" stroke="url(#o)" stroke-width="8" stroke-linecap="round"/>` +
    `<path d="M 236 128 C 248 118 258 112 272 108" fill="none" stroke="url(#o)" stroke-width="8" stroke-linecap="round"/>`,
  'A character next to a cloud and a broken line',
);

/** Three pebbles with speech, heart and star shapes: different intents. */
export const intentsIllustration = svg(
  360,
  220,
  pebble(20, 205, 96, 120, TEAL) +
    face(68, 128) +
    pebble(132, 205, 96, 150, GOLD) +
    face(180, 100) +
    pebble(244, 205, 96, 130, CORAL) +
    face(292, 118) +
    `<path d="M 44 50 H 94 V 78 H 70 L 58 90 V 78 H 44 Z" fill="${LILAC}"/>` +
    `<path d="M 180 42 C 168 28 150 40 160 56 L 180 74 L 200 56 C 210 40 192 28 180 42 Z" fill="${CORAL}"/>` +
    `<path d="M 292 32 L 299 48 L 316 49 L 303 60 L 308 77 L 292 67 L 276 77 L 281 60 L 268 49 L 285 48 Z" fill="${GOLD}"/>`,
  'Three characters with a speech bubble, a heart and a star',
);

export const ILLUSTRATIONS = {
  verification: verificationIllustration,
  error: errorIllustration,
  offline: offlineIllustration,
  intents: intentsIllustration,
} as const;
