import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '@/theme';
import { Icon } from './Icon';
import { Text } from './Text';

export interface TextFieldProps extends TextInputProps {
  label: string;
  hint?: string;
  error?: string | undefined;
}

/** Label above, hint below, and errors shown with an icon and words, never colour alone. */
export function TextField({ label, hint, error, style, ...rest }: TextFieldProps) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: t.space.xxs }}>
      <Text variant="bodyBold">{label}</Text>
      {hint ? (
        <Text variant="small" muted>
          {hint}
        </Text>
      ) : null}
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        aria-invalid={Boolean(error)}
        placeholderTextColor={t.colours.textMuted}
        onFocus={(e) => {
          setFocused(true);
          rest.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          rest.onBlur?.(e);
        }}
        style={[
          styles.input,
          {
            minHeight: t.minTouchTarget,
            borderRadius: t.radius.md,
            borderColor: error ? t.colours.danger : focused ? t.colours.focus : t.colours.border,
            borderWidth: focused || error ? 2 : 1,
            backgroundColor: t.colours.surface,
            color: t.colours.text,
            fontFamily: t.fonts.body,
            fontSize: t.type.body.fontSize,
          },
          style,
        ]}
        {...rest}
      />
      {error ? (
        <View style={styles.error} accessibilityLiveRegion="polite">
          <Icon name="alert" size={18} colour={t.colours.danger} />
          <Text variant="small" colour={t.colours.danger} style={{ flex: 1 }}>
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { paddingHorizontal: 14, paddingVertical: 10 },
  error: { flexDirection: 'row', gap: 6, alignItems: 'center' },
});
