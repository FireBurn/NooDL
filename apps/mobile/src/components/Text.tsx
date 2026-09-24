import type { ReactNode } from 'react';
import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';
import { useTheme } from '@/theme';

type Variant = 'display' | 'title' | 'heading' | 'body' | 'bodyBold' | 'small' | 'caption';

export interface TextProps extends RNTextProps {
  variant?: Variant;
  muted?: boolean;
  colour?: string;
  align?: TextStyle['textAlign'];
  children: ReactNode;
}

/**
 * All text in the app goes through this component so that fonts, colours and
 * scaling stay consistent. Font scaling is always allowed.
 */
export function Text({ variant = 'body', muted, colour, align, style, ...rest }: TextProps) {
  const t = useTheme();
  const base: Record<Variant, TextStyle> = {
    display: { ...t.type.display, fontFamily: t.fonts.displayBold },
    title: { ...t.type.title, fontFamily: t.fonts.displayBold },
    heading: { ...t.type.heading, fontFamily: t.fonts.display },
    body: { ...t.type.body, fontFamily: t.fonts.body },
    bodyBold: { ...t.type.body, fontFamily: t.fonts.bodyBold },
    small: { ...t.type.small, fontFamily: t.fonts.body },
    caption: { ...t.type.caption, fontFamily: t.fonts.body },
  };
  const isHeading = variant === 'display' || variant === 'title' || variant === 'heading';
  return (
    <RNText
      accessibilityRole={isHeading ? 'header' : undefined}
      // The navigation header is the page's level-1 heading, so in-page titles start at level 2.
      aria-level={variant === 'heading' ? 3 : isHeading ? 2 : undefined}
      maxFontSizeMultiplier={isHeading ? 2 : 3}
      style={[
        base[variant],
        { color: colour ?? (muted ? t.colours.textMuted : t.colours.text), textAlign: align },
        style,
      ]}
      {...rest}
    />
  );
}
