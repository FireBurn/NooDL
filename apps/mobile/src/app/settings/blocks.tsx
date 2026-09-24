import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Card, Screen } from '@/components/Layout';
import { EmptyState, LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';

export default function Blocks() {
  const queryClient = useQueryClient();
  const blocks = useQuery({ queryKey: ['blocks'], queryFn: () => api.blocks() });
  const unblock = useMutation({
    mutationFn: (id: string) => api.unblock(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['blocks'] }),
  });
  if (blocks.isPending) return <LoadingState />;
  const list = blocks.data?.blocks ?? [];
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Blocked people' }} />
      {list.length === 0 ? (
        <EmptyState
          title="Nobody blocked"
          body="When you block someone, they cannot see you, contact you or find you, and they are not told."
        />
      ) : (
        list.map((b) => (
          <Card key={b.userId}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyBold">{b.nickname ?? 'Former member'}</Text>
                <Text variant="caption" muted>
                  Blocked on {b.blockedAt.slice(0, 10)}
                </Text>
              </View>
            </View>
            <Text variant="small" muted>
              Unblocking lets you find each other again. Old conversations stay closed.
            </Text>
            <Button label="Unblock" kind="secondary" onPress={() => unblock.mutate(b.userId)} />
          </Card>
        ))
      )}
    </Screen>
  );
}
