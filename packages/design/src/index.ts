export * from './illustrations.js';
/**
 * NooDL design tokens. Every text and background pairing used by components
 * meets WCAG 2.2 AA (4.5:1 for body text); ratios are noted where they matter.
 * Status is never conveyed by colour alone: components pair colour with an
 * icon and a text label.
 */

export const palette = {
  plum950: '#1A0F24',
  plum900: '#2A1638',
  plum800: '#3A2449',
  plum600: '#5E4A6B',
  plum300: '#B9A7C9',
  plum100: '#E8DCF2',
  plum50: '#F3E9FF',
  cream: '#FFF6EA',
  oat: '#F4E9DA',
  oatLine: '#E3D5C3',
  gold: '#FFC94D',
  coral: '#FF7A59',
  coralLight: '#FF9A7F',
  teal: '#16655D',
  tealLight: '#5CC8B8',
  red: '#B3261E',
  redLight: '#FFB4A9',
  white: '#FFFFFF',
} as const;

export interface ColourScheme {
  background: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  onPrimary: string;
  accent: string;
  onAccent: string;
  success: string;
  danger: string;
  focus: string;
  noodleStart: string;
  noodleEnd: string;
}

export const light: ColourScheme = {
  background: palette.cream,
  surface: palette.white,
  surfaceAlt: palette.oat,
  border: palette.oatLine,
  text: palette.plum900, // 15.4:1 on background
  textMuted: palette.plum600, // 7.4:1 on background
  primary: palette.plum900,
  onPrimary: palette.cream,
  accent: palette.gold,
  onAccent: palette.plum900, // 10.8:1
  success: palette.teal, // 6.9:1 with white
  danger: palette.red, // 6.1:1 on background
  focus: palette.coral,
  noodleStart: palette.gold,
  noodleEnd: palette.coral,
};

export const dark: ColourScheme = {
  background: palette.plum950,
  surface: palette.plum900,
  surfaceAlt: palette.plum800,
  border: '#4A3459',
  text: palette.plum50, // 15.7:1 on background
  textMuted: palette.plum300, // 8.3:1 on background
  primary: palette.gold,
  onPrimary: palette.plum950, // 12.1:1
  accent: palette.gold,
  onAccent: palette.plum950,
  success: palette.tealLight, // 9.2:1 on background
  danger: palette.redLight, // 10.9:1 on background
  focus: palette.gold,
  noodleStart: palette.gold,
  noodleEnd: palette.coralLight,
};

/** 4-point spacing scale. */
export const space = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32, xxl: 48 } as const;

export const radius = { sm: 8, md: 14, lg: 22, pill: 999 } as const;

/** Minimum touch target: 48 dp (Android), which also exceeds Apple's 44 pt. */
export const minTouchTarget = 48;

export const fonts = {
  display: 'BricolageGrotesque',
  body: 'AtkinsonHyperlegibleNext',
} as const;

/** Sizes in points before the platform's text scaling is applied. Never disable scaling. */
export const typeScale = {
  display: { fontSize: 34, lineHeight: 40 },
  title: { fontSize: 26, lineHeight: 32 },
  heading: { fontSize: 20, lineHeight: 26 },
  body: { fontSize: 17, lineHeight: 24 },
  small: { fontSize: 15, lineHeight: 21 },
  caption: { fontSize: 13, lineHeight: 18 },
} as const;

/** Motion durations; components use 0 when the person has asked for reduced motion. */
export const motion = { quick: 120, standard: 220, gentle: 360 } as const;
