import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { Button } from '@/components/Button';
import { Banner, Card, Screen, Section } from '@/components/Layout';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api, errorMessage } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useSignOut } from '@/lib/session';
import { addPasskey, passkeysAvailable } from '@/lib/passkeys';
import { useState } from 'react';

export default function Sessions() {
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.sessions() });
  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeSession(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const signOut = useSignOut();
  const keys = useQuery({ queryKey: ['passkeys'], queryFn: () => api.passkeys() });
  const [keyMessage, setKeyMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null,
  );
  const removeKey = useMutation({
    mutationFn: (id: string) => api.deletePasskey(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['passkeys'] }),
  });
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
      <Section
        title="Passkeys"
        description="Sign in with your fingerprint, face or device PIN instead of a password. Nothing biometric leaves your device."
      >
        {keyMessage ? <Banner tone={keyMessage.tone} title={keyMessage.text} /> : null}
        {keys.data?.passkeys.map((k) => (
          <Card key={k.id}>
            <Text variant="bodyBold">{k.label}</Text>
            <Text variant="small" muted>
              Added {k.createdAt.slice(0, 10)}
              {k.lastUsedAt ? ` · last used ${k.lastUsedAt.slice(0, 10)}` : ''}
            </Text>
            <Button label="Remove" kind="danger" onPress={() => removeKey.mutate(k.id)} />
          </Card>
        ))}
        {passkeysAvailable ? (
          <Button
            label="Add a passkey"
            kind="secondary"
            onPress={async () => {
              try {
                await addPasskey('Passkey');
                await queryClient.invalidateQueries({ queryKey: ['passkeys'] });
                setKeyMessage({ tone: 'success', text: 'Passkey added.' });
              } catch (e) {
                setKeyMessage({
                  tone: 'danger',
                  text:
                    e instanceof Error && e.name === 'NotAllowedError'
                      ? 'Cancelled.'
                      : errorMessage(e),
                });
              }
            }}
          />
        ) : (
          <Text variant="small" muted>
            Passkeys can be added on the NooDL website for now.
          </Text>
        )}
      </Section>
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
