import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { Banner, Screen } from '@/components/Layout';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage } from '@/lib/api';
import { clearLinkToken, useLinkToken } from '@/lib/links';

export default function ResetPassword() {
  const params = useLocalSearchParams<{ token?: string }>();
  const token = useLinkToken(params);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    try {
      await api.resetPassword(token, password);
      clearLinkToken();
      router.replace('/sign-in');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Choose a new password' }} />
      <Text variant="title">Choose a new password</Text>
      {!token ? (
        <Banner
          tone="danger"
          title="This link is incomplete. Open the link from your email again."
        />
      ) : null}
      {error ? <Banner tone="danger" title={error} /> : null}
      <TextField
        label="New password"
        hint="At least 12 characters."
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
      />
      <Button
        label="Save password"
        onPress={submit}
        loading={busy}
        disabled={!token || password.length < 12}
      />
    </Screen>
  );
}
