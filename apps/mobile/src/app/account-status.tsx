import { router, Stack } from 'expo-router';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Layout';
import { Text } from '@/components/Text';
import { useMe, useSignOut } from '@/lib/session';

/** Suspended or banned accounts can still read notices, appeal, export data and delete their account. */
export default function AccountStatus() {
  const me = useMe();
  const signOut = useSignOut();
  const suspended = me.data?.status === 'suspended';
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Your account' }} />
      <Text variant="title">
        {suspended ? 'Your account is suspended' : 'Your account is closed'}
      </Text>
      <Text muted>
        {suspended && me.data?.suspendedUntil
          ? `You can use NooDL again from ${me.data.suspendedUntil.slice(0, 10)}.`
          : 'You can read the reason, appeal, download your data or delete your account.'}
      </Text>
      <Button
        label="Read the decision and appeal"
        onPress={() => router.push('/settings/notices')}
      />
      <Button
        label="Download my data or delete my account"
        kind="secondary"
        onPress={() => router.push('/settings/account')}
      />
      <Button
        label="Sign out"
        kind="ghost"
        onPress={() => signOut.mutate(false, { onSettled: () => router.replace('/welcome') })}
      />
    </Screen>
  );
}
