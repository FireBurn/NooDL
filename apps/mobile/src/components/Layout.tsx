import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** Standard screen: safe area, background, scrolling and a readable maximum width on large screens. */
export function Screen({
  children,
  scroll = true,
  padded = true,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
}) {
  const t = useTheme();
  const inner = (
    <View style={[styles.inner, padded && { padding: t.space.md, gap: t.space.md }]}>
      {children}
    </View>
  );
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: t.colours.background }}
      edges={['left', 'right', 'bottom']}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {scroll ? (
          <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
            {inner}
          </ScrollView>
        ) : (
          inner
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Card({
  children,
  accessibilityLabel,
}: {
  children: ReactNode;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      style={{
        backgroundColor: t.colours.surface,
        borderRadius: t.radius.lg,
        borderColor: t.colours.border,
        borderWidth: 1,
        padding: t.space.md,
        gap: t.space.sm,
      }}
    >
      {children}
    </View>
  );
}

type Tone = 'info' | 'success' | 'warning' | 'danger';

const TONE_ICON: Record<Tone, IconName> = {
  info: 'info',
  success: 'check',
  warning: 'alert',
  danger: 'alert',
};

/** A message box. Tone is carried by the icon and the words as well as colour. */
export function Banner({
  tone = 'info',
  title,
  children,
}: {
  tone?: Tone;
  title: string;
  children?: ReactNode;
}) {
  const t = useTheme();
  const colour =
    tone === 'danger' ? t.colours.danger : tone === 'success' ? t.colours.success : t.colours.text;
  return (
    <View
      accessibilityRole="summary"
      style={{
        flexDirection: 'row',
        gap: t.space.sm,
        padding: t.space.md,
        borderRadius: t.radius.md,
        backgroundColor: t.colours.surfaceAlt,
        borderLeftWidth: 4,
        borderLeftColor: tone === 'info' ? t.colours.accent : colour,
      }}
    >
      <Icon name={TONE_ICON[tone]} colour={colour} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text variant="bodyBold" colour={colour}>
          {title}
        </Text>
        {typeof children === 'string' ? <Text variant="small">{children}</Text> : children}
      </View>
    </View>
  );
}

export function Section({
  title,
  children,
  description,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      <Text variant="heading">{title}</Text>
      {description ? (
        <Text variant="small" muted>
          {description}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

export function ListRow({
  label,
  description,
  icon,
  onPress,
  danger,
}: {
  label: string;
  description?: string;
  icon?: IconName;
  onPress: () => void;
  danger?: boolean;
}) {
  const t = useTheme();
  const colour = danger ? t.colours.danger : t.colours.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={description}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: t.minTouchTarget + 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.sm,
        paddingVertical: t.space.sm,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {icon ? <Icon name={icon} colour={colour} /> : null}
      <View style={{ flex: 1 }}>
        <Text variant="bodyBold" colour={colour}>
          {label}
        </Text>
        {description ? (
          <Text variant="small" muted>
            {description}
          </Text>
        ) : null}
      </View>
      <Icon name="chevronRight" colour={t.colours.textMuted} />
    </Pressable>
  );
}

export function ToggleRow({
  label,
  description,
  value,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.sm,
        minHeight: t.minTouchTarget,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text variant="bodyBold">{label}</Text>
        {description ? (
          <Text variant="small" muted>
            {description}
          </Text>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={description}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: t.colours.success, false: t.colours.border }}
      />
      <Text variant="caption" muted accessibilityElementsHidden importantForAccessibility="no">
        {value ? 'On' : 'Off'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  inner: { flexGrow: 1, width: '100%', maxWidth: 640, alignSelf: 'center' },
});
