import { isCountryOpen, listCountries } from '@noodl/shared';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Platform, View, type TextInputProps } from 'react-native';
import { Button } from '@/components/Button';
import { RadioList } from '@/components/Choice';
import { Banner, Screen, ToggleRow } from '@/components/Layout';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useSignIn } from '@/lib/session';
import { useTheme } from '@/theme';

/** React Native's birth-date tokens are not valid HTML; the web needs the standard `bday-*` names. */
function birthdateAutoComplete(part: 'day' | 'month' | 'year'): TextInputProps['autoComplete'] {
  return (
    Platform.OS === 'web' ? `bday-${part}` : `birthdate-${part}`
  ) as TextInputProps['autoComplete'];
}

const COUNTRIES = listCountries().filter((c) => c.status !== 'unavailable');

/** Converts day, month and year boxes into an ISO date. Separate boxes are easier with screen readers than a picker. */
function toIso(day: string, month: string, year: string): string {
  return `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export default function SignUp() {
  const t = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [country, setCountry] = useState(COUNTRIES[0]?.code ?? 'GB');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const signIn = useSignIn();
  const fields = fieldErrors(error);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.register({
        email,
        password,
        dateOfBirth: toIso(day, month, year),
        country,
        acceptedTerms: true,
      });
      await signIn.mutateAsync({ email, password });
      router.replace('/');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Create an account' }} />
      <Text variant="title">Create your account</Text>
      <Text muted>
        Your email and date of birth stay private. Other people see your nickname and age, never
        your birthday.
      </Text>
      {error && Object.keys(fields).length === 0 ? (
        <Banner tone="danger" title={errorMessage(error)} />
      ) : null}
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        error={fields.email}
      />
      <TextField
        label="Password"
        hint="At least 12 characters. A few unrelated words work well."
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        error={fields.password}
      />
      <View style={{ gap: t.space.xxs }}>
        <Text variant="bodyBold">Date of birth</Text>
        <Text variant="small" muted>
          You must be 18 or over. We check this during verification.
        </Text>
        <View style={{ flexDirection: 'row', gap: t.space.sm }}>
          <View style={{ flex: 1 }}>
            <TextField
              label="Day"
              value={day}
              onChangeText={setDay}
              keyboardType="number-pad"
              maxLength={2}
              autoComplete={birthdateAutoComplete('day')}
            />
          </View>
          <View style={{ flex: 1 }}>
            <TextField
              label="Month"
              value={month}
              onChangeText={setMonth}
              keyboardType="number-pad"
              maxLength={2}
              autoComplete={birthdateAutoComplete('month')}
            />
          </View>
          <View style={{ flex: 1.4 }}>
            <TextField
              label="Year"
              value={year}
              onChangeText={setYear}
              keyboardType="number-pad"
              maxLength={4}
              autoComplete={birthdateAutoComplete('year')}
            />
          </View>
        </View>
        {fields.dateOfBirth ? <Banner tone="danger" title={fields.dateOfBirth} /> : null}
      </View>
      <View style={{ gap: t.space.xs }}>
        <Text variant="bodyBold">Where you live</Text>
        <Text variant="small" muted>
          NooDL is opening country by country. Only countries where it is available are listed.
        </Text>
        <RadioList
          label="Country"
          value={country}
          onChange={setCountry}
          options={COUNTRIES.map((c) => ({
            value: c.code,
            label: c.name,
            ...(isCountryOpen(c.code, false) ? {} : { description: 'Test accounts only' }),
          }))}
        />
      </View>
      <ToggleRow
        label="I agree to the terms and community standards"
        description="Consent, respect and honesty. No racism, transphobia, homophobia, biphobia, ableism, bullying, coercion or harassment."
        value={accepted}
        onChange={setAccepted}
      />
      <Button
        label="Create account"
        onPress={submit}
        loading={busy}
        disabled={!accepted || !email || !password || !day || !month || year.length !== 4}
      />
    </Screen>
  );
}
