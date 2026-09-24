import Svg, { Circle, Path } from 'react-native-svg';

/**
 * NooDL's own line icons on a 24-unit grid, drawn with rounded ends to match
 * the logo. Icons are decorative unless given a label by the caller.
 */
const PATHS = {
  alert: ['M12 3 L22 20 H2 Z', 'M12 10 V14', 'M12 17 V17.5'],
  check: ['M4 12.5 L9.5 18 L20 6.5'],
  close: ['M6 6 L18 18', 'M18 6 L6 18'],
  heart: [
    'M12 20 C5 15 3 11.5 3 8.5 C3 6 5 4 7.5 4 C9.5 4 11 5 12 6.8 C13 5 14.5 4 16.5 4 C19 4 21 6 21 8.5 C21 11.5 19 15 12 20 Z',
  ],
  chat: ['M4 5 H20 V16 H11 L6 20 V16 H4 Z'],
  compass: ['M15.5 8.5 L13.5 13.5 L8.5 15.5 L10.5 10.5 Z'],
  user: ['M4 20 C4 16 7.5 14 12 14 C16.5 14 20 16 20 20'],
  shield: ['M12 3 L19 6 V11 C19 15.5 16 19 12 21 C8 19 5 15.5 5 11 V6 Z', 'M9 12 L11 14 L15 10'],
  lock: ['M6 11 H18 V20 H6 Z', 'M8.5 11 V8 C8.5 6 10 4.5 12 4.5 C14 4.5 15.5 6 15.5 8 V11'],
  eye: ['M2 12 C5 7 8.5 5 12 5 C15.5 5 19 7 22 12 C19 17 15.5 19 12 19 C8.5 19 5 17 2 12 Z'],
  eyeOff: [
    'M3 3 L21 21',
    'M10.5 5.2 C11 5.1 11.5 5 12 5 C15.5 5 19 7 22 12 C21.3 13.2 20.5 14.2 19.6 15.1',
    'M6.5 6.8 C4.8 8 3.3 9.7 2 12 C5 17 8.5 19 12 19 C13.7 19 15.3 18.5 16.8 17.6',
  ],
  camera: ['M4 8 H8 L9.5 5.5 H14.5 L16 8 H20 V19 H4 Z'],
  image: ['M4 5 H20 V19 H4 Z', 'M4 16 L9 11 L13 15 L15.5 12.5 L20 17'],
  flag: ['M6 21 V4', 'M6 4 H17 L15 8 L17 12 H6'],
  block: ['M5.5 5.5 L18.5 18.5'],
  settings: ['M4 7 H14', 'M18 7 H20', 'M4 17 H6', 'M10 17 H20'],
  chevronRight: ['M9 5 L16 12 L9 19'],
  back: ['M15 5 L8 12 L15 19'],
  location: [
    'M12 21 C8 16.5 6 13 6 10 C6 6.7 8.7 4 12 4 C15.3 4 18 6.7 18 10 C18 13 16 16.5 12 21 Z',
  ],
  info: ['M12 11 V17', 'M12 7.5 V8'],
  send: ['M4 12 L20 4 L14 20 L11 13 Z'],
  plus: ['M12 5 V19', 'M5 12 H19'],
  trash: ['M5 7 H19', 'M9 7 V4.5 H15 V7', 'M7 7 L8 20 H16 L17 7'],
  clock: ['M12 7 V12 L15.5 14'],
  health: ['M3 12 H7 L9 8 L12 16 L14.5 10 L16 12 H21'],
  hand: [
    'M8 13 V6.5 C8 5.7 8.7 5 9.5 5 C10.3 5 11 5.7 11 6.5 V11',
    'M11 11 V5 C11 4.2 11.7 3.5 12.5 3.5 C13.3 3.5 14 4.2 14 5 V11',
    'M14 11 V6 C14 5.2 14.7 4.5 15.5 4.5 C16.3 4.5 17 5.2 17 6 V14 C17 18 14.5 20.5 11.5 20.5 C9 20.5 7.5 19 6 16.5 L4.5 13.5 C4 12.6 4.4 11.6 5.3 11.3 C6 11 6.7 11.3 7.1 11.9 L8 13',
  ],
  search: ['M20 20 L15.5 15.5'],
  undo: ['M9 7 L4 12 L9 17', 'M4 12 H14 C17.3 12 20 14.7 20 18'],
} as const;

const CIRCLES: Partial<Record<keyof typeof PATHS, { cx: number; cy: number; r: number }[]>> = {
  compass: [{ cx: 12, cy: 12, r: 9 }],
  user: [{ cx: 12, cy: 8, r: 4 }],
  eye: [{ cx: 12, cy: 12, r: 3 }],
  camera: [{ cx: 12, cy: 13.5, r: 3.5 }],
  block: [{ cx: 12, cy: 12, r: 9 }],
  settings: [
    { cx: 16, cy: 7, r: 2 },
    { cx: 8, cy: 17, r: 2 },
  ],
  location: [{ cx: 12, cy: 10, r: 2.5 }],
  info: [{ cx: 12, cy: 12, r: 9 }],
  clock: [{ cx: 12, cy: 12, r: 9 }],
  search: [{ cx: 10.5, cy: 10.5, r: 6.5 }],
};

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 24,
  colour,
  label,
}: {
  name: IconName;
  size?: number;
  colour: string;
  label?: string;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessible={Boolean(label)}
      accessibilityLabel={label}
      accessibilityElementsHidden={!label}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
    >
      {PATHS[name].map((d) => (
        <Path
          key={d}
          d={d}
          fill="none"
          stroke={colour}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {(CIRCLES[name] ?? []).map((c) => (
        <Circle key={`${c.cx}-${c.cy}`} {...c} fill="none" stroke={colour} strokeWidth={2} />
      ))}
    </Svg>
  );
}
