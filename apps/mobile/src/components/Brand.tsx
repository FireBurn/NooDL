import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useTheme } from '@/theme';

const MARK =
  'M 30 184 C 52 184 70 164 90 164 A 38 38 0 0 0 90 88 A 38 38 0 0 0 90 164 L 160 164 A 38 38 0 0 0 160 88 A 38 38 0 0 0 160 164 C 180 164 198 184 220 184';

function Noodle({ id }: { id: string }) {
  const t = useTheme();
  return (
    <Defs>
      <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor={t.colours.noodleStart} />
        <Stop offset="1" stopColor={t.colours.noodleEnd} />
      </LinearGradient>
    </Defs>
  );
}

export function LogoMark({ size = 64 }: { size?: number }) {
  return (
    <Svg
      width={size}
      height={(size * 124) / 210}
      viewBox="20 70 210 124"
      accessibilityLabel="NooDL"
      accessible
    >
      <Noodle id="mark" />
      <Path
        d={MARK}
        fill="none"
        stroke="url(#mark)"
        strokeWidth={16}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function Wordmark({ width = 180 }: { width?: number }) {
  const t = useTheme();
  const ink = t.colours.text;
  return (
    <Svg
      width={width}
      height={(width * 136) / 420}
      viewBox="4 14 420 136"
      accessibilityLabel="NooDL"
      accessible
    >
      <Noodle id="word" />
      <Path
        d="M 28 128 L 28 36 L 84 124 L 84 32"
        stroke={ink}
        strokeWidth={16}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M 110 128 L 146 128 A 28 28 0 0 0 146 72 A 28 28 0 0 0 146 128 L 190 128 A 28 28 0 0 0 190 72 A 28 28 0 0 0 190 128 L 224 128"
        stroke="url(#word)"
        strokeWidth={16}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M 252 32 L 252 128 L 274 128 A 48 48 0 0 0 274 32 Z"
        stroke={ink}
        strokeWidth={16}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M 348 32 L 348 128 L 396 128"
        stroke={ink}
        strokeWidth={16}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const PEBBLES = ['#5CC8B8', '#B9A7C9', '#FF9A7F', '#FFC94D'];

/** A faceless, genderless placeholder used wherever someone has no visible photo. */
export function Pebble({ seed, size = 56 }: { seed: string; size?: number }) {
  const index = [...seed].reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % PEBBLES.length;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Circle cx={50} cy={50} r={50} fill="#FFF6EA" />
      <Path d="M 18 100 C 14 64 30 26 50 25 C 70 24 86 64 82 100 Z" fill={PEBBLES[index]} />
      <Circle cx={42} cy={52} r={3.5} fill="#1A0F24" />
      <Circle cx={58} cy={52} r={3.5} fill="#1A0F24" />
      <Path
        d="M 43 62 Q 50 68 57 62"
        stroke="#1A0F24"
        strokeWidth={3}
        fill="none"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** Three characters joined by a noodle: the welcome illustration. */
export function PebblePeople({ width = 300 }: { width?: number }) {
  const t = useTheme();
  const ink = '#1A0F24';
  return (
    <Svg
      width={width}
      height={(width * 360) / 560}
      viewBox="0 0 560 360"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Noodle id="people" />
      <Path d="M 60 300 C 44 230 70 150 128 146 C 188 142 206 226 196 300 Z" fill="#5CC8B8" />
      <Circle cx={112} cy={206} r={7} fill={ink} />
      <Circle cx={146} cy={206} r={7} fill={ink} />
      <Path
        d="M 114 230 Q 129 242 144 230"
        fill="none"
        stroke={ink}
        strokeWidth={6}
        strokeLinecap="round"
      />
      <Path d="M 216 300 C 208 200 236 96 290 92 C 346 88 368 196 360 300 Z" fill="#B9A7C9" />
      <Circle cx={274} cy={160} r={7} fill={ink} />
      <Circle cx={308} cy={160} r={7} fill={ink} />
      <Path
        d="M 276 184 Q 291 196 306 184"
        fill="none"
        stroke={ink}
        strokeWidth={6}
        strokeLinecap="round"
      />
      <Path d="M 380 300 C 372 250 392 184 440 180 C 492 176 508 244 500 300 Z" fill="#FF9A7F" />
      <Circle cx={428} cy={232} r={7} fill={ink} />
      <Circle cx={460} cy={232} r={7} fill={ink} />
      <Path
        d="M 430 254 Q 444 264 458 254"
        fill="none"
        stroke={ink}
        strokeWidth={6}
        strokeLinecap="round"
      />
      <Path
        d="M 20 320 C 90 320 120 300 190 262 C 240 236 250 290 222 296 C 196 302 210 250 262 246 C 330 240 340 280 384 262 C 430 244 470 300 540 320"
        fill="none"
        stroke="url(#people)"
        strokeWidth={12}
        strokeLinecap="round"
      />
      <Path d="M 0 302 H 560" stroke={t.colours.border} strokeWidth={4} />
    </Svg>
  );
}

/** A single pebble looking at an empty bowl: used for empty states. */
export function EmptyBowl({ width = 200 }: { width?: number }) {
  const ink = '#1A0F24';
  return (
    <Svg
      width={width}
      height={(width * 160) / 240}
      viewBox="0 0 240 160"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Noodle id="bowl" />
      <Path d="M 30 150 C 24 110 40 66 72 64 C 104 62 118 110 112 150 Z" fill="#B9A7C9" />
      <Circle cx={66} cy={98} r={4.5} fill={ink} />
      <Circle cx={86} cy={98} r={4.5} fill={ink} />
      <Path
        d="M 68 116 Q 76 112 84 116"
        fill="none"
        stroke={ink}
        strokeWidth={4}
        strokeLinecap="round"
      />
      <Path
        d="M 128 112 H 222 C 222 138 202 150 175 150 C 148 150 128 138 128 112 Z"
        fill="#FFC94D"
      />
      <Path
        d="M 150 100 C 156 88 164 104 170 92 C 176 80 184 96 190 86"
        fill="none"
        stroke="url(#bowl)"
        strokeWidth={6}
        strokeLinecap="round"
      />
    </Svg>
  );
}
