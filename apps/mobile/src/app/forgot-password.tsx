import { Link, Stack } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { Banner, Screen } from '@/components/Layout';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage } from '@/lib/api';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setState('busy');
    setError(null);
    try {
      await api.requestPasswordReset(email);
      setState('sent');
    } catch (e) {
      setError(errorMessage(e));
      setState('idle');
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Reset password' }} />
      <Text variant="title">Reset your password</Text>
      {state === 'sent' ? (
        <Banner tone="success" title="Check your email">
          If there is an account for that address, we have sent a link. It works for 30 minutes and
          signs you out everywhere.
        </Banner>
      ) : (
        <>
          {error ? <Banner tone="danger" title={error} /> : null}
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <Button
            label="Send reset link"
            onPress={submit}
            loading={state === 'busy'}
            disabled={!email}
          />
          <Link href="/recover-account" style={{ alignSelf: 'center', padding: 12 }}>
            <Text variant="bodyBold">I cannot use that email address any more</Text>
          </Link>
        </>
      )}
    </Screen>
  );
}
