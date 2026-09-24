import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { Button } from '@/components/Button';
import { Card, Screen } from '@/components/Layout';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useSignOut } from '@/lib/session';

export default function Sessions() {
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.sessions() });
  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeSession(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const signOut = useSignOut();
  if (sessions.isPending) return <LoadingState />;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Signed-in devices' }} />
      {sessions.data?.sessions.map((s) => (
        <Card key={s.id}>
          <Text variant="bodyBold">
            {s.deviceLabel ?? s.platform}
            {s.current ? ' (this device)' : ''}
          </Text>
          <Text variant="small" muted>
            Signed in {s.createdAt.slice(0, 10)} · last used {s.lastSeenAt.slice(0, 10)}
          </Text>
          {!s.current ? (
            <Button
              label="Sign out this device"
              kind="secondary"
              onPress={() => revoke.mutate(s.id)}
            />
          ) : null}
        </Card>
      ))}
      <Button
        label="Sign out everywhere"
        kind="danger"
        onPress={() =>
          confirmAction(
            'Sign out everywhere',
            'Every device, including this one, will be signed out.',
            () => signOut.mutate(true, { onSettled: () => router.replace('/welcome') }),
          )
        }
      />
    </Screen>
  );
}
