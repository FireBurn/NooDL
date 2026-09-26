import type { ContactPreferences } from '@noodl/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { RadioList } from '@/components/Choice';
import { Banner, Card, Screen, Section, ToggleRow } from '@/components/Layout';
import { ErrorState, LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api, errorMessage, isOffline } from '@/lib/api';
import { disablePushOnThisDevice, enablePushOnThisDevice } from '@/lib/push';
import { Button } from '@/components/Button';
import { useState } from 'react';
import { useMe } from '@/lib/session';

export default function Contact() {
  const queryClient = useQueryClient();
  const me = useMe();
  const prefs = useQuery({ queryKey: ['contact'], queryFn: () => api.contactPreferences() });
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (update: Partial<ContactPreferences>) => api.saveContactPreferences(update),
    onSuccess: (data) => queryClient.setQueryData(['contact'], data),
  });
  if (prefs.isPending) return <LoadingState />;
  if (prefs.isError)
    return (
      <ErrorState
        offline={isOffline(prefs.error)}
        message={errorMessage(prefs.error)}
        onRetry={() => prefs.refetch()}
      />
    );
  const p = prefs.data;
  const intimateAvailable = Boolean(me.data?.features.sexual_content_opt_in);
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
            To allow intimate images, turn this on in your settings on the NooDL website. Once it is
            on, you can see them in this app, blurred until you tap.
          </Text>
        ) : null}
      </Section>
      <Section
        title="Sexual messages"
        description="If NooDL's checks think a message is sexual and you have not allowed that, it is held back and you choose whether to see it. Friendship-only connections always hold them."
      >
        {me.data?.features.sexual_content_opt_in || p.explicitText ? (
          <ToggleRow
            label="Allow sexual messages"
            value={p.explicitText}
            onChange={(explicitText) => save.mutate({ explicitText })}
          />
        ) : (
          <Text variant="small" muted>
            To allow sexual messages, turn this on in your settings on the NooDL website.
          </Text>
        )}
      </Section>
      <Section
        title="Notifications"
        description="Notifications never show names, messages or anything about your health. They only say that something new is waiting."
      >
        <ToggleRow
          label="Send me notifications"
          value={p.notifications === 'generic'}
          onChange={(on) => save.mutate({ notifications: on ? 'generic' : 'off' })}
        />
        {pushMessage ? <Banner title={pushMessage} /> : null}
        <Button
          label="Turn on for this device"
          kind="secondary"
          onPress={async () => {
            try {
              setPushMessage(
                (await enablePushOnThisDevice()) ?? 'Notifications are on for this device.',
              );
            } catch (e) {
              setPushMessage(errorMessage(e));
            }
          }}
        />
        <Button
          label="Turn off for this device"
          kind="ghost"
          onPress={() =>
            disablePushOnThisDevice().then(() =>
              setPushMessage('Notifications are off for this device.'),
            )
          }
        />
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
