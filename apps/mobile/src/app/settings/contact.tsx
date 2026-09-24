import type { ContactPreferences } from '@noodl/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { RadioList } from '@/components/Choice';
import { Banner, Card, Screen, Section, ToggleRow } from '@/components/Layout';
import { ErrorState, LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/session';

export default function Contact() {
  const queryClient = useQueryClient();
  const me = useMe();
  const prefs = useQuery({ queryKey: ['contact'], queryFn: () => api.contactPreferences() });
  const save = useMutation({
    mutationFn: (update: Partial<ContactPreferences>) => api.saveContactPreferences(update),
    onSuccess: (data) => queryClient.setQueryData(['contact'], data),
  });
  if (prefs.isPending) return <LoadingState />;
  if (prefs.isError)
    return <ErrorState message={errorMessage(prefs.error)} onRetry={() => prefs.refetch()} />;
  const p = prefs.data;
  const intimateAvailable = Boolean(me.data?.features.intimate_media);
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Messages and contact' }} />
      {save.isError ? <Banner tone="danger" title={errorMessage(save.error)} /> : null}
      <Section title="Who can start a chat">
        <RadioList
          label="Who can start a chat"
          value={p.firstContact}
          onChange={(firstContact) => save.mutate({ firstContact })}
          options={[
            {
              value: 'matches_only',
              label: 'Only matches',
              description:
                'People can chat only after you both like each other. This is the default.',
            },
            {
              value: 'verified_only',
              label: 'Matches, and requests from people with confirmed photos',
            },
            {
              value: 'anyone_eligible',
              label: 'Matches, and requests from anyone who fits your preferences',
            },
          ]}
        />
        <ToggleRow
          label="Ask for a face photo with requests"
          description="Requests must include a face photo that only you can see. It is never shown publicly."
          value={p.requireFacePhotoForRequests}
          onChange={(requireFacePhotoForRequests) => save.mutate({ requireFacePhotoForRequests })}
        />
      </Section>
      <Section title="Images you receive">
        <RadioList
          label="Images you receive"
          value={p.images}
          onChange={(images) => save.mutate({ images })}
          options={[
            { value: 'none', label: 'No images', description: 'Nobody can send you images.' },
            {
              value: 'non_explicit_only',
              label: 'Checked, non-explicit images only',
              description:
                'The default. Anything that might be intimate is held back before it reaches you.',
            },
            ...(intimateAvailable || p.images === 'including_intimate'
              ? [
                  {
                    value: 'including_intimate' as const,
                    label: 'Allow intimate images where I agree',
                    description:
                      'You still turn this on separately in each chat, and can turn it off at any time.',
                  },
                ]
              : []),
          ]}
        />
        {!intimateAvailable ? (
          <Text variant="small" muted>
            Intimate images are not available in this app. Where the law allows, they can be enabled
            on the NooDL website.
          </Text>
        ) : null}
      </Section>
      <Section title="Visibility in chats">
        <Card>
          <ToggleRow
            label="Read receipts"
            description="Shown only when both of you turn them on."
            value={p.readReceipts}
            onChange={(readReceipts) => save.mutate({ readReceipts })}
          />
          <ToggleRow
            label="Show when I am online"
            value={p.showOnlineStatus}
            onChange={(showOnlineStatus) => save.mutate({ showOnlineStatus })}
          />
        </Card>
      </Section>
    </Screen>
  );
}
