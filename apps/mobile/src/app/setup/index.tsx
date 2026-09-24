import { useQuery } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { View } from 'react-native';
import type { CheckSummary } from '@noodl/api-client';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Banner, Card, Screen } from '@/components/Layout';
import { ErrorState, LoadingState } from '@/components/States';
import { Illustration } from '@/components/Illustration';
import { Text } from '@/components/Text';
import { api, errorMessage, isOffline } from '@/lib/api';
import { useMe, useSignOut } from '@/lib/session';
import { useTheme } from '@/theme';

const STATE_TEXT: Record<CheckSummary['state'], string> = {
  not_started: 'Not started',
  submitted: 'Waiting for review',
  in_review: 'Being reviewed',
  passed: 'Done',
  failed: 'Not passed. You can try again.',
  expired: 'Expired. Please check again.',
  withdrawn: 'Withdrawn',
};

function Step({
  title,
  body,
  state,
  action,
}: {
  title: string;
  body: string;
  state: string;
  action?: { label: string; onPress: () => void };
}) {
  const t = useTheme();
  const done = state === 'Done';
  return (
    <Card accessibilityLabel={`${title}. ${state}`}>
      <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
        <Icon
          name={done ? 'check' : 'clock'}
          colour={done ? t.colours.success : t.colours.textMuted}
        />
        <Text variant="heading" style={{ flex: 1 }}>
          {title}
        </Text>
      </View>
      <Text variant="small" muted>
        {body}
      </Text>
      <Text variant="bodyBold">{state}</Text>
      {action && !done ? (
        <Button label={action.label} onPress={action.onPress} kind="secondary" />
      ) : null}
    </Card>
  );
}

/** Onboarding hub: profile, then the private checks needed before the account opens. */
export default function Setup() {
  const t = useTheme();
  const me = useMe();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.ownProfile() });
  const verification = useQuery({
    queryKey: ['verification'],
    queryFn: () => api.verification(),
    refetchInterval: 30_000,
  });
  const signOut = useSignOut();
  if (me.isPending || profile.isPending || verification.isPending) return <LoadingState />;
  if (verification.isError)
    return (
      <ErrorState
        offline={isOffline(verification.error)}
        message={errorMessage(verification.error)}
        onRetry={() => verification.refetch()}
      />
    );
  if (me.data?.status === 'active') {
    router.replace('/');
    return null;
  }
  const check = (name: string) => verification.data.checks.find((c) => c.check === name);
  const stateOf = (name: string) => STATE_TEXT[check(name)?.state ?? 'not_started'];
  const waiting = ['submitted', 'in_review'];
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Set up NooDL' }} />
      <Illustration name="verification" width={220} />
      <Text variant="title">Nearly there</Text>
      <Text muted>
        NooDL is for adults only, so everyone completes two private checks before their account
        opens. Your check photos and documents are never shown on your profile.
      </Text>
      <Banner title="About these checks">{verification.data.notice}</Banner>
      <Step
        title="1. Your profile"
        body="A nickname and what you are here for. Photos are optional."
        state={profile.data?.profile ? 'Done' : 'Not started'}
        action={{ label: 'Create profile', onPress: () => router.push('/setup/profile') }}
      />
      <Step
        title="2. Live face check"
        body="Take three quick photos following on-screen prompts, so we know a real person is here. This does not check your name."
        state={stateOf('liveness')}
        {...(waiting.includes(check('liveness')?.state ?? '')
          ? {}
          : {
              action: { label: 'Start face check', onPress: () => router.push('/setup/liveness') },
            })}
      />
      <Step
        title="3. Age check"
        body="A photo of an identity document showing your date of birth. A person at NooDL compares it with the date you gave."
        state={stateOf('age')}
        {...(waiting.includes(check('age')?.state ?? '')
          ? {}
          : { action: { label: 'Add document', onPress: () => router.push('/setup/document') } })}
      />
      <View style={{ gap: t.space.sm }}>
        <Button
          label="I cannot do these checks the usual way"
          kind="ghost"
          onPress={() => router.push('/setup/assisted')}
        />
        <Button
          label="Refresh"
          kind="secondary"
          onPress={() => Promise.all([me.refetch(), verification.refetch()])}
        />
        <Button
          label="Sign out"
          kind="ghost"
          onPress={() => signOut.mutate(false, { onSettled: () => router.replace('/welcome') })}
        />
      </View>
    </Screen>
  );
}
