import { VOUCH_LABELS, type VouchKind } from '@noodl/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Card, Screen, Section } from '@/components/Layout';
import { EmptyState, LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';

export default function Vouches() {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ['vouches'], queryFn: () => api.myVouches() });
  if (list.isPending) return <LoadingState />;
  const set = async (id: string, status: 'accepted' | 'hidden') => {
    await api.setVouchStatus(id, status);
    await queryClient.invalidateQueries({ queryKey: ['vouches'] });
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Vouches' }} />
      <Text muted>
        Friends you have met can vouch for you. You decide which to show. Your profile shows only
        counts, and only once three people have said the same thing, so no one can tell who vouched.
      </Text>
      {list.data?.shown.length ? (
        <Section title="On your profile">
          {list.data.shown.map((v) => (
            <Text key={v.label}>
              {v.label} ({v.count})
            </Text>
          ))}
        </Section>
      ) : null}
      <Section title="Vouches for you">
        {list.data?.vouches.length === 0 ? (
          <EmptyState
            title="No vouches yet"
            body="After you and a friend both confirm you met, they can vouch for you."
          />
        ) : null}
        {list.data?.vouches.map((v) => (
          <Card key={v.id}>
            <Text variant="bodyBold">
              {v.kind === 'shared_interest' && v.interest
                ? `Great to share ${v.interest} with`
                : VOUCH_LABELS[v.kind as VouchKind]}
            </Text>
            <Text variant="small" muted>
              From {v.nickname ?? 'a former member'} ·{' '}
              {v.status === 'accepted'
                ? 'Shown'
                : v.status === 'hidden'
                  ? 'Hidden'
                  : 'Waiting for you'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button
                  label="Show"
                  kind={v.status === 'accepted' ? 'primary' : 'secondary'}
                  onPress={() => set(v.id, 'accepted')}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label="Hide"
                  kind={v.status === 'hidden' ? 'primary' : 'secondary'}
                  onPress={() => set(v.id, 'hidden')}
                />
              </View>
            </View>
          </Card>
        ))}
      </Section>
    </Screen>
  );
}
