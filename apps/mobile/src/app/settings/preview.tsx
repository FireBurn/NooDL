import { DISTANCE_BAND_LABELS, INTENT_LABELS } from '@noodl/shared';
import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { ChipGroup } from '@/components/Choice';
import { Card, Screen } from '@/components/Layout';
import { BadgeRow } from '@/components/PersonCard';
import { ErrorState, LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api, errorMessage, isOffline } from '@/lib/api';
import { RemoteImage } from '@/lib/media';
import { useTheme } from '@/theme';

const AUDIENCES = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'matches', label: 'Matches' },
  { value: 'chosen', label: 'People I choose' },
] as const;

export default function Preview() {
  const t = useTheme();
  const [as, setAs] = useState<'everyone' | 'matches' | 'chosen'>('everyone');
  const preview = useQuery({ queryKey: ['preview', as], queryFn: () => api.previewProfile(as) });
  const p = preview.data;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Preview your profile' }} />
      <Text muted>
        See your profile exactly as each group sees it. Anything missing here is hidden from them.
      </Text>
      <ChipGroup
        label="Seen by"
        multiple={false}
        options={AUDIENCES}
        selected={[as]}
        onChange={(next) => setAs(next[0] ?? 'everyone')}
      />
      {preview.isPending ? <LoadingState /> : null}
      {preview.isError ? (
        <ErrorState offline={isOffline(preview.error)} message={errorMessage(preview.error)} />
      ) : null}
      {p ? (
        <>
          <ScrollView horizontal contentContainerStyle={{ gap: t.space.sm }}>
            {p.photos.length > 0 ? (
              p.photos.map((photo) => (
                <RemoteImage
                  key={photo.id}
                  id={photo.id}
                  width={160}
                  height={200}
                  label="Your photo"
                  fallbackSeed={p.id}
                />
              ))
            ) : (
              <RemoteImage
                id={undefined}
                width={160}
                height={200}
                label="No photos visible to this group"
                fallbackSeed={p.id}
              />
            )}
          </ScrollView>
          <Text variant="title">
            {p.nickname}
            {p.age ? `, ${p.age}` : ''}
          </Text>
          <BadgeRow badges={p.badges} />
          <Card>
            <Text variant="bodyBold">Here for</Text>
            <Text>{p.intents.map((i) => INTENT_LABELS[i]).join(', ')}</Text>
            {Object.entries(p.fields).map(([key, value]) => (
              <Text key={key}>
                <Text variant="bodyBold">{key.replace(/([A-Z])/g, ' $1').toLowerCase()}: </Text>
                {Array.isArray(value)
                  ? value.join(', ')
                  : typeof value === 'object' && value
                    ? [
                        ...(value as { options: string[] }).options,
                        ...(value as { selfDescribed: string[] }).selfDescribed,
                      ].join(', ')
                    : String(value)}
              </Text>
            ))}
            {p.distance ? <Text>{DISTANCE_BAND_LABELS[p.distance]}</Text> : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
