import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Platform, Share } from 'react-native';
import { Button } from '@/components/Button';
import { Banner, Card, Screen, Section } from '@/components/Layout';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage, fieldErrors, tokenStore } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useQueryClient } from '@tanstack/react-query';

export default function Account() {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [dob, setDob] = useState('');
  const [dobReason, setDobReason] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const changePassword = async () => {
    setMessage(null);
    setErrors({});
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setMessage({
        tone: 'success',
        text: 'Password changed. Other devices have been signed out.',
      });
    } catch (e) {
      setErrors(fieldErrors(e));
      setMessage({ tone: 'danger', text: errorMessage(e) });
    }
  };
  const exportData = async () => {
    try {
      const data = JSON.stringify(await api.exportData(), null, 2);
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'noodl-export.json';
        a.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ message: data, title: 'Your NooDL data' });
      }
    } catch (e) {
      setMessage({ tone: 'danger', text: errorMessage(e) });
    }
  };
  const deleteAccount = () =>
    confirmAction(
      'Delete account',
      'Your account closes now and your data is erased within 7 days. This cannot be undone.',
      async () => {
        try {
          await api.deleteAccount(deletePassword);
          await tokenStore.clear();
          queryClient.clear();
          router.replace('/welcome');
        } catch (e) {
          setMessage({ tone: 'danger', text: errorMessage(e) });
        }
      },
    );

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Password, data and deletion' }} />
      {message ? <Banner tone={message.tone} title={message.text} /> : null}
      <Section title="Change password">
        <Card>
          <TextField
            label="Current password"
            value={current}
            onChangeText={setCurrent}
            secureTextEntry
            autoComplete="current-password"
            error={errors.currentPassword}
          />
          <TextField
            label="New password"
            hint="At least 12 characters"
            value={next}
            onChangeText={setNext}
            secureTextEntry
            autoComplete="new-password"
            error={errors.newPassword}
          />
          <Button
            label="Change password"
            onPress={changePassword}
            disabled={!current || next.length < 12}
          />
        </Card>
      </Section>
      <Section
        title="Your data"
        description="Download everything NooDL holds about you, in a readable file."
      >
        <Button label="Download my data" kind="secondary" onPress={exportData} />
      </Section>
      <Section
        title="Correct your date of birth"
        description="Changes are checked by a person, and you will be asked to complete the age check again."
      >
        <Card>
          <TextField
            label="Correct date of birth"
            hint="Year, month and day, for example 1994-05-31"
            value={dob}
            onChangeText={setDob}
            maxLength={10}
          />
          <TextField
            label="What happened?"
            value={dobReason}
            onChangeText={setDobReason}
            maxLength={500}
          />
          <Button
            label="Send for review"
            kind="secondary"
            disabled={!/^\d{4}-\d{2}-\d{2}$/.test(dob) || dobReason.trim().length < 5}
            onPress={async () => {
              try {
                await api.requestDateOfBirthChange(dob, dobReason);
                setMessage({ tone: 'success', text: 'Sent for review.' });
              } catch (e) {
                setMessage({ tone: 'danger', text: errorMessage(e) });
              }
            }}
          />
        </Card>
      </Section>
      <Section title="Delete account">
        <Card>
          <Text variant="small" muted>
            Reports you made stay with our safety team without your name. Copies of messages in
            reports about someone else are kept for a limited time.
          </Text>
          <TextField
            label="Password"
            value={deletePassword}
            onChangeText={setDeletePassword}
            secureTextEntry
            autoComplete="current-password"
          />
          <Button
            label="Delete my account"
            kind="danger"
            onPress={deleteAccount}
            disabled={!deletePassword}
          />
        </Card>
      </Section>
    </Screen>
  );
}
