import {
  BUILD_LABELS,
  BUILD_OPTIONS,
  EYE_LABELS,
  EYE_OPTIONS,
  HAIR_LABELS,
  HAIR_OPTIONS,
  type AppealPreferences,
} from '@noodl/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Button } from '@/components/Button';
import { ChipGroup } from '@/components/Choice';
import { Banner, Screen, Section, ToggleRow } from '@/components/Layout';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage } from '@/lib/api';

export default function Appeal() {
  const queryClient = useQueryClient();
  const saved = useQuery({ queryKey: ['appeal'], queryFn: () => api.appealPreferences() });
  const learning = useQuery({ queryKey: ['learning'], queryFn: () => api.learning() });
  const refreshLearning = () => queryClient.invalidateQueries({ queryKey: ['learning'] });
  const [draft, setDraft] = useState<AppealPreferences>({
    interests: [],
    hair: [],
    eyes: [],
    builds: [],
  });
  const [interests, setInterests] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  useEffect(() => {
    if (saved.data) {
      setDraft(saved.data);
      setInterests(saved.data.interests.join(', '));
    }
  }, [saved.data]);
  if (saved.isPending) return <LoadingState />;
  const save = async () => {
    try {
      const next = {
        ...draft,
        interests: interests
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 20),
      };
      await api.saveAppealPreferences(next);
      await queryClient.invalidateQueries({ queryKey: ['discover'] });
      setMessage({ tone: 'success', text: 'Saved. Suggestions will reflect this.' });
    } catch (e) {
      setMessage({ tone: 'danger', text: errorMessage(e) });
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'What appeals to you' }} />
      <Text muted>
        These gently move people up your suggestions. They never hide anyone, only use details
        people have chosen to show, and are private to you. Clear them at any time.
      </Text>
      {message ? <Banner tone={message.tone} title={message.text} /> : null}
      <Section title="Interests">
        <TextField
          label="Interests you enjoy in others"
          hint="Separate with commas"
          value={interests}
          onChangeText={setInterests}
        />
      </Section>
      <Section title="Appearance">
        <Text variant="bodyBold">Hair</Text>
        <ChipGroup
          label="Hair"
          options={HAIR_OPTIONS.map((o) => ({ value: o, label: HAIR_LABELS[o] }))}
          selected={draft.hair}
          onChange={(hair) => setDraft({ ...draft, hair })}
        />
        <Text variant="bodyBold">Eyes</Text>
        <ChipGroup
          label="Eyes"
          options={EYE_OPTIONS.map((o) => ({ value: o, label: EYE_LABELS[o] }))}
          selected={draft.eyes}
          onChange={(eyes) => setDraft({ ...draft, eyes })}
        />
        <Text variant="bodyBold">Build</Text>
        <ChipGroup
          label="Build"
          options={BUILD_OPTIONS.map((o) => ({ value: o, label: BUILD_LABELS[o] }))}
          selected={draft.builds}
          onChange={(builds) => setDraft({ ...draft, builds })}
        />
      </Section>
      <Button label="Save" onPress={save} />
      <Button
        label="Clear everything"
        kind="ghost"
        onPress={() => {
          setDraft({ interests: [], hair: [], eyes: [], builds: [] });
          setInterests('');
        }}
      />
      <Section
        title="Learn from who I like"
        description="Off unless you turn it on. NooDL notes the interests shown on profiles you like and gently suggests similar people. It never uses looks, ethnicity, health or messages."
      >
        <ToggleRow
          label="Learn from my likes"
          value={learning.data?.enabled ?? false}
          onChange={(enabled) => void api.setLearning(enabled).then(refreshLearning)}
        />
        {learning.data && Object.keys(learning.data.interests).length > 0 ? (
          <>
            <Text variant="small">
              What NooDL has learnt:{' '}
              {Object.entries(learning.data.interests)
                .map(([interest, n]) => `${interest} (${n})`)
                .join(', ')}
            </Text>
            <Button
              label="Forget what was learnt"
              kind="secondary"
              onPress={() => void api.resetLearning().then(refreshLearning)}
            />
          </>
        ) : null}
      </Section>
    </Screen>
  );
}
