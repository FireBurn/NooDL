import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Button } from '@/components/Button';
import { Banner, Screen } from '@/components/Layout';
import { Text } from '@/components/Text';
import { api, errorMessage } from '@/lib/api';
import { useSignOut } from '@/lib/session';
import { clearLinkToken, useLinkToken } from '@/lib/links';

export default function ConfirmEmail() {
  const params = useLocalSearchParams<{ token?: string }>();
  const token = useLinkToken(params);
  const [state, setState] = useState<'waiting' | 'confirming' | 'confirmed' | 'error'>(
    token ? 'confirming' : 'waiting',
  );
  const [message, setMessage] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const signOut = useSignOut();

  useEffect(() => {
    if (!token) return;
    setState('confirming');
    api
      .confirmEmail(token)
      .then(async () => {
        clearLinkToken();
        await queryClient.refetchQueries({ queryKey: ['me'] });
        setState('confirmed');
      })
      .catch((e: unknown) => {
        clearLinkToken();
        setState('error');
        setMessage(errorMessage(e));
      });
  }, [token, queryClient]);

  const resend = async () => {
    try {
      await api.resendConfirmation();
      setMessage('We have sent a new link. Older links no longer work.');
    } catch (e) {
      setMessage(errorMessage(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Confirm your email' }} />
      <Text variant="title">Confirm your email</Text>
      {state === 'confirmed' ? (
        <>
          <Banner tone="success" title="Email confirmed" />
          <Button label="Continue" onPress={() => router.replace('/')} />
        </>
      ) : state === 'confirming' ? (
        <Text>Confirming…</Text>
      ) : (
        <>
          <Text muted>
            We sent a link to your email address. Open it on this device to continue. It works for
            24 hours.
          </Text>
          {message ? <Banner tone={state === 'error' ? 'danger' : 'info'} title={message} /> : null}
          <Button label="Send a new link" kind="secondary" onPress={resend} />
          <Button
            label="I have confirmed it"
            onPress={() =>
              queryClient.invalidateQueries({ queryKey: ['me'] }).then(() => router.replace('/'))
            }
          />
          <Button
            label="Sign out"
            kind="ghost"
            onPress={() => signOut.mutate(false, { onSettled: () => router.replace('/welcome') })}
          />
        </>
      )}
    </Screen>
  );
}
