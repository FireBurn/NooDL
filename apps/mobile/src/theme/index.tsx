import {
  dark,
  fonts,
  light,
  minTouchTarget,
  radius,
  space,
  typeScale,
  type ColourScheme,
} from '@noodl/design';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';

export interface Theme {
  colours: ColourScheme;
  scheme: 'light' | 'dark';
  space: typeof space;
  radius: typeof radius;
  type: typeof typeScale;
  fonts: {
    display: string;
    displayBold: string;
    body: string;
    bodyBold: string;
  };
  minTouchTarget: number;
  reduceMotion: boolean;
}

/** Font family names registered in the root layout. */
export const FONT_FILES = {
  display: `${fonts.display}_600SemiBold`,
  displayBold: `${fonts.display}_800ExtraBold`,
  body: `${fonts.body}_400Regular`,
  bodyBold: `${fonts.body}_700Bold`,
} as const;

const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (mounted) setReduceMotion(value);
      })
      .catch(() => setReduceMotion(false));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  const theme: Theme = {
    colours: scheme === 'dark' ? dark : light,
    scheme,
    space,
    radius,
    type: typeScale,
    fonts: FONT_FILES,
    minTouchTarget,
    reduceMotion,
  };
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('useTheme must be used inside ThemeProvider');
  return theme;
}
