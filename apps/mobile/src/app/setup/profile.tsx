import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Banner, Screen } from '@/components/Layout';
import { ProfileForm } from '@/components/ProfileForm';
import { draftFrom, toRequests, type ProfileDraft } from '@/lib/profileDraft';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api, ApiError, errorMessage, fieldErrors } from '@/lib/api';

export default function ProfileSetup() {
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.ownProfile() });
  const prefs = useQuery({
    queryKey: ['match-preferences'],
    queryFn: async () => {
      try {
        return await api.matchPreferences();
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) return undefined;
        throw e;
      }
    },
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (profile.isPending || prefs.isPending) return <LoadingState />;

  const save = async (draft: ProfileDraft) => {
    setBusy(true);
    setError(null);
    try {
      const { profile: p, preferences } = toRequests(draft);
      await api.saveProfile(p);
      await api.saveMatchPreferences(preferences);
      await queryClient.invalidateQueries();
      router.back();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Your profile' }} />
      <Text variant="title">Your profile</Text>
      {error && Object.keys(fieldErrors(error)).length === 0 ? (
        <Banner tone="danger" title={errorMessage(error)} />
      ) : null}
      <ProfileForm
        initial={draftFrom(profile.data?.profile ?? null, prefs.data)}
        submitLabel="Save profile"
        onSubmit={save}
        busy={busy}
        errors={fieldErrors(error)}
      />
    </Screen>
  );
}
