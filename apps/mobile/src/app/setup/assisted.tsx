import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { RadioList } from '@/components/Choice';
import { Banner, Screen } from '@/components/Layout';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage } from '@/lib/api';

export default function Assisted() {
  const queryClient = useQueryClient();
  const [check, setCheck] = useState<'liveness' | 'age'>('liveness');
  const [needs, setNeeds] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.requestAssisted(check, needs);
      await queryClient.invalidateQueries({ queryKey: ['verification'] });
      setDone(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Assisted check' }} />
      <Text variant="title">Another way to check</Text>
      <Text muted>
        If the usual face or document check does not work for you, for example because of how you
        move, see or speak, a person at NooDL will arrange another way. It gives exactly the same
        result.
      </Text>
      {done ? (
        <>
          <Banner tone="success" title="Request sent">
            We will email you to arrange it.
          </Banner>
          <Button label="Back to setup" onPress={() => router.back()} />
        </>
      ) : (
        <>
          {error ? <Banner tone="danger" title={error} /> : null}
          <RadioList
            label="Which check"
            value={check}
            onChange={setCheck}
            options={[
              { value: 'liveness', label: 'Live face check' },
              { value: 'age', label: 'Age check' },
            ]}
          />
          <TextField
            label="What would work for you?"
            hint="For example a video call with captions, more time, or someone helping you. Only the reviewer sees this, and it is deleted after the check."
            value={needs}
            onChangeText={setNeeds}
            multiline
            maxLength={1000}
            style={{ minHeight: 100, textAlignVertical: 'top' }}
          />
          <Button
            label="Send request"
            onPress={submit}
            loading={busy}
            disabled={needs.trim().length < 5}
          />
        </>
      )}
    </Screen>
  );
}
