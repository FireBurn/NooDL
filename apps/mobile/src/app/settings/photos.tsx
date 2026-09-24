import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Banner, Card, Screen } from '@/components/Layout';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { VisibilityPicker } from '@/components/VisibilityPicker';
import { api, errorMessage } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { RemoteImage } from '@/lib/media';
import { pickImage } from '@/lib/pick';
import { useTheme } from '@/theme';

const STATUS: Record<string, string> = {
  ready: 'Visible to the people you chose',
  pending_review: 'Waiting for a check before anyone else can see it',
  rejected: 'Not accepted',
  processing: 'Processing',
};

export default function Photos() {
  const t = useTheme();
  const queryClient = useQueryClient();
  const photos = useQuery({ queryKey: ['photos'], queryFn: () => api.photos() });
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['photos'] });
  const add = async (source: 'camera' | 'library') => {
    setError(null);
    try {
      const file = await pickImage(source);
      if (file) await api.uploadPhoto(file, 'matches');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const update = useMutation({
    mutationFn: ({ id, visibility }: { id: string; visibility: string }) =>
      api.updatePhoto(id, { visibility }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deletePhoto(id),
    onSuccess: refresh,
  });
  if (photos.isPending) return <LoadingState />;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Photos' }} />
      <Text muted>
        Photos are optional, and they do not need to show your face. Location and other details are
        removed from every photo. New photos start as visible to matches only.
      </Text>
      <Banner title="Adding a photo removes the 'Profile photos confirmed' badge until the new photo is checked." />
      {error ? <Banner tone="danger" title={error} /> : null}
      {photos.data?.photos.map((p, i) => (
        <Card key={p.id}>
          <View style={{ flexDirection: 'row', gap: t.space.md }}>
            <RemoteImage
              id={p.id}
              width={96}
              height={120}
              label={`Your photo ${i + 1}`}
              fallbackSeed={p.id}
            />
            <View style={{ flex: 1, gap: 4 }}>
              <Text variant="bodyBold">Photo {i + 1}</Text>
              <Text variant="small" muted>
                {STATUS[p.status] ?? p.status}
              </Text>
            </View>
          </View>
          <VisibilityPicker
            label={`photo ${i + 1}`}
            value={p.visibility ?? 'matches'}
            onChange={(v) => update.mutate({ id: p.id, visibility: v })}
          />
          <Button
            label="Remove photo"
            kind="danger"
            onPress={() =>
              confirmAction('Remove', 'Remove this photo from your profile?', () =>
                remove.mutate(p.id),
              )
            }
          />
        </Card>
      ))}
      <Button label="Take a photo" onPress={() => add('camera')} />
      <Button label="Choose a photo" kind="secondary" onPress={() => add('library')} />
    </Screen>
  );
}
