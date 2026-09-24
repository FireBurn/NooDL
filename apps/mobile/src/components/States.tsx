import { ActivityIndicator, View } from 'react-native';
import { useTheme } from '@/theme';
import { EmptyBowl } from './Brand';
import { Button } from './Button';
import { Illustration } from './Illustration';
import { Text } from './Text';

export function LoadingState({ label = 'Loading' }: { label?: string }) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: t.space.sm,
        padding: t.space.xl,
      }}
    >
      <ActivityIndicator size="large" color={t.colours.text} />
      <Text muted>{label}</Text>
    </View>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: { label: string; onPress: () => void };
}) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: t.space.md, padding: t.space.xl }}>
      <EmptyBowl width={200} />
      <Text variant="heading" align="center">
        {title}
      </Text>
      <Text muted align="center">
        {body}
      </Text>
      {action ? (
        <Button label={action.label} onPress={action.onPress} kind="secondary" fullWidth={false} />
      ) : null}
    </View>
  );
}

export function ErrorState({
  message,
  onRetry,
  offline,
}: {
  message: string;
  onRetry?: () => void;
  offline?: boolean;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ alignItems: 'center', gap: t.space.md, padding: t.space.xl }}
    >
      <Illustration name={offline ? 'offline' : 'error'} width={220} />
      <Text variant="heading" align="center">
        {offline ? 'You seem to be offline' : 'That did not work'}
      </Text>
      <Text muted align="center">
        {message}
      </Text>
      {onRetry ? (
        <Button label="Try again" onPress={onRetry} kind="secondary" fullWidth={false} />
      ) : null}
    </View>
  );
}
