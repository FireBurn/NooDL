import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { Banner, Screen, ToggleRow } from '@/components/Layout';
import { Text } from '@/components/Text';
import { api, errorMessage } from '@/lib/api';
import { pickImage } from '@/lib/pick';

export default function DocumentCheck() {
  const queryClient = useQueryClient();
  const [alsoIdentity, setAlsoIdentity] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submit = async (source: 'camera' | 'library') => {
    setError(null);
    try {
      const file = await pickImage(source);
      if (!file) return;
      setBusy(true);
      await api.submitAgeDocument(file, alsoIdentity);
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
      <Stack.Screen options={{ title: 'Age check' }} />
      <Text variant="title">Age check</Text>
      {done ? (
        <>
          <Banner tone="success" title="Sent for review">
            A person at NooDL will compare the date of birth with the one you gave. The image is
            deleted after the review.
          </Banner>
          <Button label="Back to setup" onPress={() => router.back()} />
        </>
      ) : (
        <>
          <Text muted>
            Take a clear photo of a passport, driving licence or national identity card. Only your
            date of birth is needed for the age check; you may cover your document number.
          </Text>
          <Banner tone="warning" title="Prototype">
            This check is still being assessed. Use it only with test accounts until NooDL opens.
          </Banner>
          {error ? <Banner tone="danger" title={error} /> : null}
          <ToggleRow
            label="Also use it for an identity check"
            description="Optional. Adds an 'Identity document checked' badge. Your name is never shown."
            value={alsoIdentity}
            onChange={setAlsoIdentity}
          />
          <Button label="Take a photo" onPress={() => submit('camera')} loading={busy} />
          <Button
            label="Choose a photo"
            kind="secondary"
            onPress={() => submit('library')}
            disabled={busy}
          />
          <Button
            label="I cannot do this check"
            kind="ghost"
            onPress={() => router.replace('/setup/assisted')}
          />
        </>
      )}
    </Screen>
  );
}
