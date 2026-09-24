import { router } from 'expo-router';
import { View } from 'react-native';
import { PebblePeople, Wordmark } from '@/components/Brand';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Layout';
import { Text } from '@/components/Text';
import { useTheme } from '@/theme';

export default function Welcome() {
  const t = useTheme();
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center', gap: t.space.lg, paddingTop: t.space.xxl }}>
        <Wordmark width={200} />
        <Text variant="display">Friends, dates and more. On your terms.</Text>
        <Text muted>
          Choose what you are here for, who can contact you and what they can send. You can stay
          faceless and use a nickname. NooDL is for adults aged 18 and over.
        </Text>
        <View style={{ alignItems: 'center' }}>
          <PebblePeople width={300} />
        </View>
      </View>
      <View style={{ gap: t.space.sm }}>
        <Button label="Create an account" onPress={() => router.push('/sign-up')} />
        <Button
          label="I already have an account"
          kind="secondary"
          onPress={() => router.push('/sign-in')}
        />
      </View>
    </Screen>
  );
}
