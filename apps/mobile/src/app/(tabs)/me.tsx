import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Card, ListRow, Screen, Section } from '@/components/Layout';
import { BadgeRow } from '@/components/PersonCard';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';
import { RemoteImage } from '@/lib/media';
import { useMe, useSignOut } from '@/lib/session';
import { useTheme } from '@/theme';

export default function Me() {
  const t = useTheme();
  const me = useMe();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.ownProfile() });
  const photos = useQuery({ queryKey: ['photos'], queryFn: () => api.photos() });
  const signOut = useSignOut();
  const badges = (me.data?.verification.checks ?? [])
    .filter((c) => c.state === 'passed' && c.decidedAt)
    .map((c) => ({
      label: {
        age: 'Age checked',
        liveness: 'Live person checked',
        identity: 'Identity document checked',
        photo: 'Profile photos confirmed',
      }[c.check],
      checkedOn: (c.decidedAt ?? '').slice(0, 10),
    }));
  return (
    <Screen>
      <Card>
        <View style={{ flexDirection: 'row', gap: t.space.md, alignItems: 'center' }}>
          <RemoteImage
            id={photos.data?.photos.find((p) => p.status === 'ready')?.id}
            width={72}
            height={72}
            radius={36}
            label="Your main photo"
            fallbackSeed={me.data?.id ?? 'me'}
          />
          <View style={{ flex: 1 }}>
            <Text variant="title">{profile.data?.profile?.nickname ?? 'You'}</Text>
            <Text muted>{me.data?.age ? `${me.data.age} · ${me.data.country.name}` : ''}</Text>
          </View>
        </View>
        <BadgeRow badges={badges} />
      </Card>
      <Section title="Profile">
        <ListRow
          icon="user"
          label="Edit profile"
          description="Nickname, intents, interests and who sees each part"
          onPress={() => router.push('/settings/profile')}
        />
        <ListRow
          icon="image"
          label="Photos"
          description="Optional. Choose who sees each photo"
          onPress={() => router.push('/settings/photos')}
        />
        {me.data?.features.vouches ? (
          <ListRow
            icon="heart"
            label="Vouches"
            description="What friends you have met say about you"
            onPress={() => router.push('/settings/vouches')}
          />
        ) : null}
        <ListRow
          icon="eye"
          label="Preview your profile"
          description="See it as everyone, matches or people you choose would"
          onPress={() => router.push('/settings/preview')}
        />
        <ListRow
          icon="heart"
          label="What appeals to you"
          description="Private. Raises people in your suggestions; never hides anyone"
          onPress={() => router.push('/settings/appeal')}
        />
        <ListRow
          icon="shield"
          label="Verification"
          description="Your checks and badges"
          onPress={() => router.push('/settings/verification')}
        />
      </Section>
      <Section title="Safety and privacy">
        <ListRow
          icon="lock"
          label="Privacy centre"
          description="Consents, visibility and your data in one place"
          onPress={() => router.push('/settings/privacy-centre')}
        />
        <ListRow
          icon="chat"
          label="Messages and contact"
          description="Who can contact you and what they can send"
          onPress={() => router.push('/settings/contact')}
        />
        <ListRow
          icon="location"
          label="Location and visibility"
          description="Approximate area, travel mode, hiding"
          onPress={() => router.push('/settings/privacy')}
        />
        <ListRow
          icon="block"
          label="Blocked people"
          onPress={() => router.push('/settings/blocks')}
        />
        <ListRow
          icon="flag"
          label="Your reports and notices"
          onPress={() => router.push('/settings/notices')}
        />
      </Section>
      <Section title="Health">
        <ListRow
          icon="health"
          label="Testing reminders and services"
          description="Private. Never shown to anyone"
          onPress={() => router.push('/settings/health')}
        />
      </Section>
      <Section title="Account">
        <ListRow
          icon="lock"
          label="Signed-in devices"
          onPress={() => router.push('/settings/sessions')}
        />
        <ListRow
          icon="settings"
          label="Password, data and deletion"
          onPress={() => router.push('/settings/account')}
        />
      </Section>
      <Button
        label="Sign out"
        kind="secondary"
        onPress={() => signOut.mutate(false, { onSettled: () => router.replace('/welcome') })}
      />
    </Screen>
  );
}
