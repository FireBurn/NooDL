import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { ChipGroup } from '@/components/Choice';
import { TextField } from '@/components/TextField';
import { Button } from '@/components/Button';
import { PersonCard } from '@/components/PersonCard';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { ApiError, api, errorMessage, isOffline } from '@/lib/api';
import { useMe } from '@/lib/session';
import { Banner } from '@/components/Layout';
import { useTheme } from '@/theme';

export default function Discover() {
  const t = useTheme();
  const me = useMe();
  const soon = Date.now() + 30 * 24 * 3600 * 1000;
  const lapsing = (me.data?.verification.checks ?? []).filter(
    (c) =>
      me.data?.verification.requiredForActivation.includes(c.check) &&
      (c.state === 'expired' ||
        (c.state === 'passed' && c.expiresAt !== null && new Date(c.expiresAt).getTime() < soon)),
  );
  const [mode, setMode] = useState<'anywhere' | 'nearby'>('anywhere');
  const [interestInput, setInterestInput] = useState('');
  const [interest, setInterest] = useState('');
  const people = useQuery({
    queryKey: ['discover', mode, interest],
    queryFn: () => api.discover(mode, 30, interest || undefined),
  });

  const header = (
    <View style={{ gap: t.space.sm, paddingBottom: t.space.sm }}>
      {lapsing.length > 0 ? (
        <Banner tone="warning" title="Time to renew a check">
          One of your private checks has expired or expires soon. Renew it from You, then
          Verification, to keep your badges.
        </Banner>
      ) : null}
      <ChipGroup
        label="Where to look"
        multiple={false}
        options={[
          { value: 'anywhere', label: 'By interests' },
          { value: 'nearby', label: 'Nearby' },
        ]}
        selected={[mode]}
        onChange={(next) => setMode(next[0] ?? 'anywhere')}
      />
      <TextField
        label="Find people who like…"
        hint="For example hiking or gaming. Only interests people show to everyone are searched."
        value={interestInput}
        onChangeText={setInterestInput}
        onSubmitEditing={() => setInterest(interestInput.trim())}
        returnKeyType="search"
      />
      {interest ? (
        <Button
          label={`Showing people who like ${interest}. Clear`}
          kind="ghost"
          onPress={() => {
            setInterest('');
            setInterestInput('');
          }}
        />
      ) : null}
    </View>
  );

  if (people.isPending) return <LoadingState label="Finding people" />;
  if (people.isError) {
    const needsLocation =
      people.error instanceof ApiError && people.error.code === 'location_needed';
    const needsProfile =
      people.error instanceof ApiError && people.error.code === 'profile_missing';
    return (
      <View style={{ flex: 1, padding: t.space.md }}>
        {header}
        {needsLocation ? (
          <EmptyState
            title="Share an approximate area"
            body="Nearby uses a rough area of about 5 km, never your exact position. You can hide it again at any time."
            action={{ label: 'Location settings', onPress: () => router.push('/settings/privacy') }}
          />
        ) : needsProfile ? (
          <EmptyState
            title="Create your profile first"
            body="People can find you once you have a nickname and have said what you are here for."
            action={{ label: 'Create profile', onPress: () => router.push('/settings/profile') }}
          />
        ) : (
          <ErrorState
            offline={isOffline(people.error)}
            message={errorMessage(people.error)}
            onRetry={() => people.refetch()}
          />
        )}
      </View>
    );
  }
  return (
    <FlatList
      contentContainerStyle={{
        padding: t.space.md,
        gap: t.space.md,
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}
      data={people.data.people}
      keyExtractor={(p) => p.id}
      ListHeaderComponent={header}
      refreshControl={
        <RefreshControl refreshing={people.isRefetching} onRefresh={() => people.refetch()} />
      }
      renderItem={({ item }) => (
        <PersonCard
          person={item}
          onPress={() => router.push({ pathname: '/person/[id]', params: { id: item.id } })}
        />
      )}
      ListEmptyComponent={
        <EmptyState
          title="No one new right now"
          body="Try the other view, add interests to your profile, or come back later. Suggestions only include people whose preferences include you too."
        />
      }
    />
  );
}
