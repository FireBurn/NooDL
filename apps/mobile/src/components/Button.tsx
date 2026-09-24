import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { useTheme } from '@/theme';
import { Text } from './Text';

type Kind = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string;
  kind?: Kind;
  loading?: boolean;
  icon?: React.ReactNode;
  accessibilityHint?: string;
  fullWidth?: boolean;
}

export function Button({
  label,
  kind = 'primary',
  loading,
  disabled,
  icon,
  fullWidth = true,
  ...rest
}: ButtonProps) {
  const t = useTheme();
  const c = t.colours;
  const palette: Record<Kind, { bg: string; fg: string; border: string }> = {
    primary: { bg: c.primary, fg: c.onPrimary, border: c.primary },
    secondary: { bg: 'transparent', fg: c.text, border: c.text },
    ghost: { bg: 'transparent', fg: c.text, border: 'transparent' },
    danger: { bg: 'transparent', fg: c.danger, border: c.danger },
  };
  const p = palette[kind];
  const inactive = disabled || loading;
  // Keyboard and switch users need a visible focus ring.
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(inactive), busy: Boolean(loading) }}
      disabled={inactive}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: t.minTouchTarget,
          borderRadius: t.radius.pill,
          backgroundColor: p.bg,
          borderColor: focused ? c.focus : p.border,
          borderWidth: focused ? 3 : kind === 'ghost' ? 0 : 2,
          opacity: inactive ? 0.55 : pressed ? 0.85 : 1,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          paddingHorizontal: t.space.lg,
        },
      ]}
      {...rest}
    >
      <View style={styles.row}>
        {loading ? <ActivityIndicator color={p.fg} accessibilityElementsHidden /> : icon}
        <Text variant="bodyBold" colour={p.fg}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { justifyContent: 'center', paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
