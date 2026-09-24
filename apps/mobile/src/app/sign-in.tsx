import { Link, router, Stack } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { Banner, Screen } from '@/components/Layout';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { errorMessage } from '@/lib/api';
import { useSignIn } from '@/lib/session';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signIn = useSignIn();
  const submit = () => signIn.mutate({ email, password }, { onSuccess: () => router.replace('/') });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Sign in' }} />
      <Text variant="title">Welcome back</Text>
      {signIn.isError ? <Banner tone="danger" title={errorMessage(signIn.error)} /> : null}
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
      />
      <TextField
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={submit}
      />
      <Button
        label="Sign in"
        onPress={submit}
        loading={signIn.isPending}
        disabled={!email || !password}
      />
      <Link href="/forgot-password" style={{ alignSelf: 'center', padding: 12 }}>
        <Text variant="bodyBold">Forgotten your password?</Text>
      </Link>
    </Screen>
  );
}
