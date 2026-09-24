import { encodeGeohash, LOCATION_PRECISION, TRAVEL_PLACES } from '@noodl/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { RadioList } from '@/components/Choice';
import { Banner, Card, Screen, Section, ToggleRow } from '@/components/Layout';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api, errorMessage } from '@/lib/api';

const MODE_TEXT = {
  hidden: 'Hidden. You do not appear in Nearby and nobody sees a distance.',
  nearby: 'Sharing an approximate area (about 5 km). Others see only rough distance bands.',
  travel: 'Travel mode: showing an area you chose.',
} as const;

export default function Privacy() {
  const queryClient = useQueryClient();
  const location = useQuery({ queryKey: ['location'], queryFn: () => api.location() });
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.ownProfile() });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const discoverable = useMutation({
    mutationFn: (value: boolean) => api.setDiscoverable(value),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['profile'] }),
  });

  const shareArea = async () => {
    setBusy(true);
    setError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') throw new Error('Location permission was not given.');
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
      // Rounded on the device; the server rounds again and never stores anything finer.
      const geohash = encodeGeohash(
        position.coords.latitude,
        position.coords.longitude,
        LOCATION_PRECISION,
      );
      await api.setLocation({ mode: 'nearby', geohash });
      await queryClient.invalidateQueries({ queryKey: ['location'] });
    } catch (e) {
      setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const [place, setPlace] = useState<string>(TRAVEL_PLACES[0]?.name ?? '');
  const travel = async () => {
    setError(null);
    const chosen = TRAVEL_PLACES.find((p) => p.name === place);
    if (!chosen) return;
    try {
      await api.setLocation({
        mode: 'travel',
        geohash: encodeGeohash(chosen.latitude, chosen.longitude, LOCATION_PRECISION),
      });
      await queryClient.invalidateQueries({ queryKey: ['location'] });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const hide = async () => {
    await api.setLocation({ mode: 'hidden' });
    await queryClient.invalidateQueries({ queryKey: ['location'] });
  };

  if (location.isPending) return <LoadingState />;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Location and visibility' }} />
      {error ? <Banner tone="danger" title={error} /> : null}
      <Section title="Location" description="NooDL never stores your exact position.">
        <Card>
          <Text>{MODE_TEXT[location.data?.mode ?? 'hidden']}</Text>
          <Button
            label={
              location.data?.mode === 'nearby' ? 'Update my area' : 'Share my approximate area'
            }
            onPress={shareArea}
            loading={busy}
          />
          {location.data?.mode !== 'hidden' ? (
            <Button label="Hide my location" kind="secondary" onPress={hide} />
          ) : null}
        </Card>
      </Section>
      <Section
        title="Travel mode"
        description="Appear in a place you are visiting, instead of where you are."
      >
        <RadioList
          label="Place"
          value={place}
          onChange={setPlace}
          options={TRAVEL_PLACES.map((p) => ({ value: p.name, label: p.name }))}
        />
        <Button label={`Show me in ${place}`} kind="secondary" onPress={travel} />
      </Section>
      <Section title="Discovery">
        <ToggleRow
          label="Show me in Discover"
          description="Turn off to stay hidden. People you already chat with can still see your profile."
          value={profile.data?.profile?.discoverable ?? true}
          onChange={(v) => discoverable.mutate(v)}
        />
      </Section>
    </Screen>
  );
}
