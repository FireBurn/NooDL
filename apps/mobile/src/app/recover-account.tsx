import { Stack } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { Banner, Screen } from '@/components/Layout';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage } from '@/lib/api';

export default function RecoverAccount() {
  const [email, setEmail] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [details, setDetails] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setState('busy');
    setError(null);
    try {
      await api.requestRecovery(email, newEmail, details);
      setState('sent');
    } catch (e) {
      setError(errorMessage(e));
      setState('idle');
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Recover your account' }} />
      <Text variant="title">Lost access to your email?</Text>
      <Text muted>
        A person at NooDL reviews every request, which can take a few days. To protect you, we may
        ask you to complete a live face check that we compare with your confirmed photos.
      </Text>
      {state === 'sent' ? (
        <Banner tone="success" title="Request received">
          We will reply to your new email address.
        </Banner>
      ) : (
        <>
          {error ? <Banner tone="danger" title={error} /> : null}
          <TextField
            label="The email address on your account"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <TextField
            label="An email address you can use now"
            value={newEmail}
            onChangeText={setNewEmail}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <TextField
            label="What happened?"
            hint="At least a sentence or two. Do not include passwords or document numbers."
            value={details}
            onChangeText={setDetails}
            multiline
            maxLength={2000}
            style={{ minHeight: 100, textAlignVertical: 'top' }}
          />
          <Button
            label="Send request"
            onPress={submit}
            loading={state === 'busy'}
            disabled={!email || !newEmail || details.trim().length < 20}
          />
        </>
      )}
    </Screen>
  );
}
