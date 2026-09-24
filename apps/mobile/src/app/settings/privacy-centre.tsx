import { useQuery } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { Card, ListRow, Screen, Section } from '@/components/Layout';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';

const PURPOSE_TEXT: Record<string, { label: string; description: string; manage: string }> = {
  terms: {
    label: 'Terms and community standards',
    description: 'Needed to use NooDL.',
    manage: '/settings/account',
  },
  location: {
    label: 'Approximate location',
    description: 'Used only to show people nearby as distance bands.',
    manage: '/settings/privacy',
  },
  intimate_images: {
    label: 'Intimate images',
    description: 'Still needs your yes in each conversation.',
    manage: '/settings/contact',
  },
  health_reminders: {
    label: 'Health reminders',
    description: 'Private; never shared or used for suggestions.',
    manage: '/settings/health',
  },
  notifications: {
    label: 'Notifications',
    description: 'Generic wording only.',
    manage: '/settings/contact',
  },
};

export default function PrivacyCentre() {
  const consents = useQuery({ queryKey: ['consents'], queryFn: () => api.consents() });
  if (consents.isPending) return <LoadingState />;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Privacy centre' }} />
      <Text muted>
        Everything about your data in one place. NooDL never sells your data or uses your health,
        sexuality, identity checks or location for advertising.
      </Text>
      <Section title="What you have agreed to">
        {Object.entries(PURPOSE_TEXT).map(([purpose, text]) => (
          <Card
            key={purpose}
            accessibilityLabel={`${text.label}: ${consents.data?.current[purpose as keyof typeof consents.data.current] ? 'on' : 'off'}`}
          >
            <Text variant="bodyBold">
              {text.label}:{' '}
              {consents.data?.current[purpose as keyof typeof consents.data.current] ? 'On' : 'Off'}
            </Text>
            <Text variant="small" muted>
              {text.description}
            </Text>
            <ListRow
              label="Change this"
              onPress={() => router.push(text.manage as '/settings/privacy')}
            />
          </Card>
        ))}
      </Section>
      <Section title="Who sees what">
        <ListRow
          icon="eye"
          label="Preview your profile"
          onPress={() => router.push('/settings/preview')}
        />
        <ListRow
          icon="user"
          label="Field and photo visibility"
          onPress={() => router.push('/settings/profile')}
        />
        <ListRow
          icon="location"
          label="Location and discovery"
          onPress={() => router.push('/settings/privacy')}
        />
      </Section>
      <Section title="Your data">
        <ListRow
          icon="settings"
          label="Download or delete your data"
          onPress={() => router.push('/settings/account')}
        />
      </Section>
      {consents.data?.history.length ? (
        <Section title="History">
          {consents.data.history.slice(0, 20).map((h) => (
            <Text key={`${h.purpose}-${h.at}`} variant="small" muted>
              {h.at.slice(0, 10)}: {PURPOSE_TEXT[h.purpose]?.label ?? h.purpose}{' '}
              {h.granted ? 'turned on' : 'turned off'}
            </Text>
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}
