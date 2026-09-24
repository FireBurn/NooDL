import { Redirect } from 'expo-router';
import { ErrorState, LoadingState } from '@/components/States';
import { Screen } from '@/components/Layout';
import { errorMessage, isOffline } from '@/lib/api';
import { useMe } from '@/lib/session';

/** Sends people to the right place for their account state. The server enforces the same states. */
export default function Gate() {
  const me = useMe();
  if (me.isPending) return <LoadingState label="Opening NooDL" />;
  if (me.isError)
    return (
      <Screen>
        <ErrorState
          offline={isOffline(me.error)}
          message={errorMessage(me.error)}
          onRetry={() => me.refetch()}
        />
      </Screen>
    );
  const account = me.data;
  if (!account) return <Redirect href="/welcome" />;
  switch (account.status) {
    case 'pending_email':
      return <Redirect href="/confirm-email" />;
    case 'pending_verification':
      return <Redirect href="/setup" />;
    case 'active':
      return <Redirect href="/discover" />;
    default:
      return <Redirect href="/account-status" />;
  }
}
