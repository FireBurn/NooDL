import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { Banner, Card, Screen } from '@/components/Layout';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api, errorMessage } from '@/lib/api';

const STATE: Record<string, string> = {
  not_started: 'Not done',
  submitted: 'Waiting for review',
  in_review: 'Being reviewed',
  passed: 'Passed',
  failed: 'Not passed',
  expired: 'Expired',
  withdrawn: 'Withdrawn',
};
const TITLE: Record<string, string> = {
  age: 'Age check',
  liveness: 'Live face check',
  identity: 'Identity document check',
  photo: 'Profile photo check',
};

export default function Verification() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ['verification'], queryFn: () => api.verification() });
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  if (status.isPending) return <LoadingState />;
  const requestPhoto = async () => {
    try {
      await api.requestPhotoCheck();
      setMessage({ tone: 'success', text: 'Sent for review.' });
      await queryClient.invalidateQueries({ queryKey: ['verification'] });
    } catch (e) {
      setMessage({ tone: 'danger', text: errorMessage(e) });
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Verification' }} />
      <Text muted>
        Badges show exactly what was checked and when. They never mean someone is guaranteed safe.
        Your check photos and documents are never shown to anyone.
      </Text>
      {message ? <Banner tone={message.tone} title={message.text} /> : null}
      {status.data?.checks.map((c) => (
        <Card key={c.check} accessibilityLabel={`${TITLE[c.check]}: ${STATE[c.state]}`}>
          <Text variant="heading">{TITLE[c.check]}</Text>
          <Text variant="small" muted>
            {c.description}
          </Text>
          <Text variant="bodyBold">
            {STATE[c.state]}
            {c.decidedAt && c.state === 'passed' ? ` on ${c.decidedAt.slice(0, 10)}` : ''}
          </Text>
          {c.check === 'photo' &&
          c.state !== 'passed' &&
          c.state !== 'submitted' &&
          c.state !== 'in_review' ? (
            <Button label="Ask for a photo check" kind="secondary" onPress={requestPhoto} />
          ) : null}
          {c.check === 'identity' && c.state === 'not_started' ? (
            <Button
              label="Add an identity document"
              kind="secondary"
              onPress={() => router.push('/setup/document')}
            />
          ) : null}
          {(c.check === 'liveness' || c.check === 'age') &&
          (c.state === 'failed' || c.state === 'expired') ? (
            <Button
              label="Check again"
              kind="secondary"
              onPress={() => router.push(c.check === 'age' ? '/setup/document' : '/setup/liveness')}
            />
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
