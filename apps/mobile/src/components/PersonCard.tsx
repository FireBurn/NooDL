import type { Suggestion } from '@noodl/api-client';
import { DISTANCE_BAND_LABELS, INTENT_LABELS } from '@noodl/shared';
import { Pressable, View } from 'react-native';
import { RemoteImage } from '@/lib/media';
import { useTheme } from '@/theme';
import { Icon } from './Icon';
import { Text } from './Text';

export function BadgeRow({ badges }: { badges: { label: string; checkedOn: string }[] }) {
  const t = useTheme();
  if (badges.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {badges.map((b) => (
        <View
          key={b.label}
          accessibilityLabel={`${b.label} on ${b.checkedOn}`}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 10,
            paddingVertical: 4,
            borderRadius: t.radius.pill,
            backgroundColor: t.colours.surfaceAlt,
          }}
        >
          <Icon name="shield" size={16} colour={t.colours.success} />
          <Text variant="caption">{b.label}</Text>
        </View>
      ))}
    </View>
  );
}

export function PersonCard({ person, onPress }: { person: Suggestion; onPress: () => void }) {
  const t = useTheme();
  const intents = person.intents.map((i) => INTENT_LABELS[i]).join(', ');
  const summary = [
    person.nickname,
    person.age ? `${person.age}` : null,
    person.distance ? DISTANCE_BAND_LABELS[person.distance] : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${summary}. Here for ${intents}.`}
      accessibilityHint="Opens their profile"
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: t.colours.surface,
        borderRadius: t.radius.lg,
        borderWidth: 1,
        borderColor: t.colours.border,
        overflow: 'hidden',
        opacity: pressed ? 0.9 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', gap: t.space.md, padding: t.space.md }}>
        <RemoteImage
          id={person.photos[0]?.id}
          width={96}
          height={120}
          label={`${person.nickname}'s photo`}
          fallbackSeed={person.id}
        />
        <View style={{ flex: 1, gap: 6 }}>
          <Text variant="heading">
            {person.nickname}
            {person.age ? <Text variant="heading" muted>{`  ${person.age}`}</Text> : null}
          </Text>
          <Text variant="small" muted>
            {intents}
            {person.distance ? ` · ${DISTANCE_BAND_LABELS[person.distance]}` : ''}
          </Text>
          {person.fields.bio ? (
            <Text variant="small" numberOfLines={2}>
              {person.fields.bio}
            </Text>
          ) : null}
          <BadgeRow badges={person.badges} />
        </View>
      </View>
      {person.reasons.length > 0 ? (
        <View
          style={{
            backgroundColor: t.colours.surfaceAlt,
            paddingHorizontal: t.space.md,
            paddingVertical: t.space.xs,
          }}
        >
          <Text variant="caption">Why you are seeing them: {person.reasons.join(' · ')}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
