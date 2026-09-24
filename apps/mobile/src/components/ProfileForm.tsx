import {
  BUILD_LABELS,
  BUILD_OPTIONS,
  EYE_LABELS,
  EYE_OPTIONS,
  GENDER_LABELS,
  GENDER_OPTIONS,
  INTENT_LABELS,
  INTENTS,
  ORIENTATION_LABELS,
  HAIR_LABELS,
  HAIR_OPTIONS,
  ORIENTATION_OPTIONS,
} from '@noodl/shared';
import type { ProfileDraft } from '@/lib/profileDraft';
import { useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/theme';
import { Button } from './Button';
import { ChipGroup } from './Choice';
import { Banner, Card, Section } from './Layout';
import { Text } from './Text';
import { TextField } from './TextField';
import { VisibilityPicker } from './VisibilityPicker';

export function ProfileForm({
  initial,
  submitLabel,
  onSubmit,
  busy,
  errors,
}: {
  initial: ProfileDraft;
  submitLabel: string;
  onSubmit: (draft: ProfileDraft) => void;
  busy: boolean;
  errors: Record<string, string>;
}) {
  const t = useTheme();
  const [d, setD] = useState(initial);
  const set =
    <K extends keyof ProfileDraft>(key: K) =>
    (value: ProfileDraft[K]) =>
      setD((prev) => ({ ...prev, [key]: value }));
  return (
    <View style={{ gap: t.space.lg }}>
      <Section title="The basics">
        <TextField
          label="Nickname"
          hint="Shown to others. It does not need to be your real name."
          value={d.nickname}
          onChangeText={set('nickname')}
          error={errors.nickname}
          maxLength={30}
        />
        <Text variant="bodyBold">What are you here for?</Text>
        <Text variant="small" muted>
          Choose any mix. Friendship is its own thing here: people looking only for friends are
          protected from sexual approaches.
        </Text>
        <ChipGroup
          label="Intents"
          options={INTENTS.map((i) => ({ value: i, label: INTENT_LABELS[i] }))}
          selected={d.intents}
          onChange={set('intents')}
        />
        {errors.intents ? <Banner tone="danger" title={errors.intents} /> : null}
      </Section>

      <Section
        title="About you"
        description="Everything here is optional. Choose who sees each part."
      >
        <Card>
          <TextField
            label="Bio"
            value={d.bio}
            onChangeText={set('bio')}
            multiline
            maxLength={1000}
            style={{ minHeight: 96, textAlignVertical: 'top' }}
          />
          <VisibilityPicker
            label="your bio"
            value={d.bioVisibility}
            onChange={set('bioVisibility')}
          />
        </Card>
        <Card>
          <TextField
            label="Pronouns"
            hint="For example she/her, they/them, he/they"
            value={d.pronouns}
            onChangeText={set('pronouns')}
            maxLength={40}
          />
          <VisibilityPicker
            label="your pronouns"
            value={d.pronounsVisibility}
            onChange={set('pronounsVisibility')}
          />
        </Card>
        <Card>
          <Text variant="bodyBold">Gender</Text>
          <Text variant="small" muted>
            Choose as many as fit, or describe it yourself. This is also used so that people's
            preferences can include you, even if you hide it from your profile.
          </Text>
          <ChipGroup
            label="Gender"
            options={GENDER_OPTIONS.map((g) => ({ value: g, label: GENDER_LABELS[g] }))}
            selected={d.genders}
            onChange={set('genders')}
          />
          <TextField
            label="In your own words (optional)"
            hint="Separate with commas"
            value={d.gendersSelf}
            onChangeText={set('gendersSelf')}
          />
          <VisibilityPicker
            label="your gender"
            value={d.gendersVisibility}
            onChange={set('gendersVisibility')}
          />
        </Card>
        <Card>
          <Text variant="bodyBold">Sexuality</Text>
          <ChipGroup
            label="Sexuality"
            options={ORIENTATION_OPTIONS.map((o) => ({ value: o, label: ORIENTATION_LABELS[o] }))}
            selected={d.orientations}
            onChange={set('orientations')}
          />
          <TextField
            label="In your own words (optional)"
            value={d.orientationsSelf}
            onChangeText={set('orientationsSelf')}
          />
          <VisibilityPicker
            label="your sexuality"
            value={d.orientationsVisibility}
            onChange={set('orientationsVisibility')}
          />
        </Card>
        <Card>
          <TextField
            label="Interests"
            hint="For example hiking, gaming, baking. Separate with commas. Shared interests help people find you."
            value={d.interests}
            onChangeText={set('interests')}
          />
          <VisibilityPicker
            label="your interests"
            value={d.interestsVisibility}
            onChange={set('interestsVisibility')}
          />
        </Card>
        <Card>
          <TextField
            label="What you are looking for"
            value={d.lookingFor}
            onChangeText={set('lookingFor')}
            multiline
            maxLength={500}
          />
          <VisibilityPicker
            label="what you are looking for"
            value={d.lookingForVisibility}
            onChange={set('lookingForVisibility')}
          />
        </Card>
        <Card>
          <TextField
            label="Ethnicity (optional)"
            hint="Only if you want to describe it. It is never used to rank or hide anyone, and it is private unless you change that."
            value={d.ethnicity}
            onChangeText={set('ethnicity')}
            maxLength={80}
          />
          <VisibilityPicker
            label="your ethnicity"
            value={d.ethnicityVisibility}
            onChange={set('ethnicityVisibility')}
          />
        </Card>
      </Section>

      <Section
        title="Appearance"
        description="Optional. Leave anything blank to not say. These can help people who find them appealing, and never hide you from anyone."
      >
        <Card>
          <Text variant="bodyBold">Hair</Text>
          <ChipGroup
            label="Hair"
            multiple={false}
            options={HAIR_OPTIONS.map((o) => ({ value: o, label: HAIR_LABELS[o] }))}
            selected={d.hair ? [d.hair] : []}
            onChange={(next) => set('hair')(next[0] === d.hair ? null : (next[0] ?? null))}
          />
          <Text variant="bodyBold">Eyes</Text>
          <ChipGroup
            label="Eyes"
            multiple={false}
            options={EYE_OPTIONS.map((o) => ({ value: o, label: EYE_LABELS[o] }))}
            selected={d.eyes ? [d.eyes] : []}
            onChange={(next) => set('eyes')(next[0] === d.eyes ? null : (next[0] ?? null))}
          />
          <Text variant="bodyBold">Build</Text>
          <ChipGroup
            label="Build"
            multiple={false}
            options={BUILD_OPTIONS.map((o) => ({ value: o, label: BUILD_LABELS[o] }))}
            selected={d.build ? [d.build] : []}
            onChange={(next) => set('build')(next[0] === d.build ? null : (next[0] ?? null))}
          />
          <TextField
            label="Height in centimetres"
            value={d.heightCm}
            onChangeText={set('heightCm')}
            keyboardType="number-pad"
            maxLength={3}
          />
          <VisibilityPicker
            label="your appearance details"
            value={d.appearanceVisibility}
            onChange={set('appearanceVisibility')}
          />
        </Card>
      </Section>

      <Section
        title="Who you would like to meet"
        description="These are firm limits in both directions. Leave gender empty to meet anyone."
      >
        <ChipGroup
          label="Interested in"
          options={GENDER_OPTIONS.map((g) => ({ value: g, label: GENDER_LABELS[g] }))}
          selected={d.interestedInGenders}
          onChange={set('interestedInGenders')}
        />
        <View style={{ flexDirection: 'row', gap: t.space.sm }}>
          <View style={{ flex: 1 }}>
            <TextField
              label="Youngest"
              value={d.ageMin}
              onChangeText={set('ageMin')}
              keyboardType="number-pad"
              maxLength={3}
              error={errors.preferredAgeMin}
            />
          </View>
          <View style={{ flex: 1 }}>
            <TextField
              label="Oldest"
              value={d.ageMax}
              onChangeText={set('ageMax')}
              keyboardType="number-pad"
              maxLength={3}
              error={errors.preferredAgeMax}
            />
          </View>
        </View>
      </Section>

      <Button
        label={submitLabel}
        onPress={() => onSubmit(d)}
        loading={busy}
        disabled={!d.nickname || d.intents.length === 0}
      />
    </View>
  );
}
