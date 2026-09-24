import { DISCREET_REMINDER_LABEL } from '@noodl/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as Linking from 'expo-linking';
import { useEffect, useState } from 'react';
import { Button } from '@/components/Button';
import { Banner, Card, ListRow, Screen, Section, ToggleRow } from '@/components/Layout';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage } from '@/lib/api';
import { Diary } from '@/components/Diary';
import { ReceivedNudges, SendNudges } from '@/components/HealthNudges';
import { useMe } from '@/lib/session';
import { reminderIcs } from '@/lib/calendar';
import { Platform, Share } from 'react-native';

function addDays(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function Health() {
  const me = useMe();
  const queryClient = useQueryClient();
  const services = useQuery({ queryKey: ['health-services'], queryFn: () => api.healthServices() });
  const reminder = useQuery({ queryKey: ['reminder'], queryFn: () => api.reminder() });
  const [enabled, setEnabled] = useState(false);
  const [interval, setInterval] = useState('90');
  const [label, setLabel] = useState(DISCREET_REMINDER_LABEL);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    const r = reminder.data?.reminder;
    if (r) {
      setEnabled(r.enabled);
      setInterval(String(r.intervalDays));
      setLabel(r.label);
    }
  }, [reminder.data]);

  const save = async () => {
    setMessage(null);
    try {
      const days = Number(interval);
      await api.saveReminder({
        enabled,
        intervalDays: days,
        nextDueOn: addDays(days),
        label: label || DISCREET_REMINDER_LABEL,
      });
      await queryClient.invalidateQueries({ queryKey: ['reminder'] });
      setMessage({ tone: 'success', text: 'Saved.' });
    } catch (e) {
      setMessage({ tone: 'danger', text: errorMessage(e) });
    }
  };
  const remove = async () => {
    await api.deleteReminder();
    await queryClient.invalidateQueries({ queryKey: ['reminder'] });
    setEnabled(false);
    setMessage({ tone: 'success', text: 'Reminder deleted.' });
  };

  if (services.isPending || reminder.isPending) return <LoadingState />;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Health' }} />
      <Text muted>
        Everything here is private. It is never shown to anyone, never used to suggest people and
        never used for advertising.
      </Text>
      <Section
        title="Testing reminder"
        description="Choose how often you want reminding. How often to test depends on you; the services below can advise."
      >
        <Card>
          {message ? <Banner tone={message.tone} title={message.text} /> : null}
          <ToggleRow label="Remind me" value={enabled} onChange={setEnabled} />
          <TextField
            label="Every how many days"
            value={interval}
            onChangeText={setInterval}
            keyboardType="number-pad"
            maxLength={3}
            hint="Between 7 and 365"
          />
          <TextField
            label="Reminder wording"
            hint="What your notification and calendar entry say. Keep it discreet if others see your screen."
            value={label}
            onChangeText={setLabel}
            maxLength={40}
          />
          <Button label="Save reminder" onPress={save} />
          {reminder.data?.reminder ? (
            <Button
              label="Add to my calendar"
              kind="secondary"
              accessibilityHint="Creates a calendar entry with your reminder wording. NooDL does not read your calendar."
              onPress={async () => {
                const r = reminder.data?.reminder;
                if (!r) return;
                const ics = reminderIcs(r.label, r.nextDueOn, r.intervalDays);
                if (Platform.OS === 'web') {
                  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'reminder.ics';
                  a.click();
                  URL.revokeObjectURL(url);
                } else {
                  await Share.share({ message: ics, title: r.label });
                }
              }}
            />
          ) : null}
          {reminder.data?.reminder ? (
            <Button label="Delete reminder" kind="danger" onPress={remove} />
          ) : null}
        </Card>
      </Section>
      <Section title="Sexual health services">
        {services.data?.services.length ? (
          services.data.services.map((s) => (
            <ListRow
              key={s.url}
              icon="health"
              label={s.name}
              description={s.description}
              onPress={() => Linking.openURL(s.url)}
            />
          ))
        ) : (
          <Text muted>We do not have checked services for your country yet.</Text>
        )}
      </Section>
      <ReceivedNudges />
      {me.data?.features.exposure_notifications ? <SendNudges /> : null}
      {me.data?.features.encounter_diary ? <Diary /> : null}
    </Screen>
  );
}
