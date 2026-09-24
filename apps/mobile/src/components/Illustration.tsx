import { ILLUSTRATIONS } from '@noodl/design';
import { SvgXml } from 'react-native-svg';

/** Decorative illustrations; hidden from screen readers because the text beside them says the same thing. */
export function Illustration({
  name,
  width = 240,
}: {
  name: keyof typeof ILLUSTRATIONS;
  width?: number;
}) {
  const xml = ILLUSTRATIONS[name];
  const [, , w, h] = (/viewBox="([\d .]+)"/.exec(xml)?.[1] ?? '0 0 320 220').split(' ').map(Number);
  return (
    <SvgXml
      xml={xml}
      width={width}
      height={(width * (h ?? 220)) / (w ?? 320)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
