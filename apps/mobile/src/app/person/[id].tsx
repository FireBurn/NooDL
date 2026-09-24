import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  GENDER_LABELS,
  INTENT_LABELS,
  ORIENTATION_LABELS,
  DISTANCE_BAND_LABELS,
  type GenderOption,
  type OrientationOption,
} from '@noodl/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button } from '@/components/Button';
import { Banner, Card, Screen, Section } from '@/components/Layout';
import { BadgeRow } from '@/components/PersonCard';
import { ErrorState, LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage, isOffline } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { pickImage } from '@/lib/pick';
import { RemoteImage } from '@/lib/media';
import { useTheme } from '@/theme';

function describe(
  options: string[] | undefined,
  self: string[] | undefined,
  labels: Record<string, string>,
) {
  return [...(options ?? []).map((o) => labels[o] ?? o), ...(self ?? [])].join(', ');
}

export default function Person() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const person = useQuery({ queryKey: ['person', id], queryFn: () => api.profile(id) });
  const [requestText, setRequestText] = useState('');
  const [showRequest, setShowRequest] = useState(false);
  const [notice, setNotice] = useState<{
    tone: 'success' | 'danger' | 'info';
    text: string;
  } | null>(null);

  const like = useMutation({
    mutationFn: () => api.like(id),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['discover'] });
      if (result.matched && result.conversationId) {
        queryClient.invalidateQueries({ queryKey: ['conversations'] });
        router.replace({ pathname: '/chat/[id]', params: { id: result.conversationId } });
      } else {
        setNotice({
          tone: 'success',
          text: 'Liked. If they like you too, you can start chatting.',
        });
      }
    },
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const pass = useMutation({
    mutationFn: () => api.pass(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['discover'] });
      router.back();
    },
  });
  const [facePhoto, setFacePhoto] = useState<{ id: string; status: string } | null>(null);
  const addFacePhoto = async () => {
    try {
      const file = await pickImage('camera');
      if (!file) return;
      const uploaded = await api.uploadRequestPhoto(file);
      setFacePhoto({ id: uploaded.id, status: uploaded.status });
    } catch (e) {
      setNotice({ tone: 'danger', text: errorMessage(e) });
    }
  };
  const request = useMutation({
    mutationFn: () => api.sendChatRequest(id, requestText, facePhoto?.id),
    onSuccess: () => {
      setShowRequest(false);
      setNotice({
        tone: 'success',
        text: 'Request sent. They can accept it, or it will quietly lapse.',
      });
    },
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const block = useMutation({
    mutationFn: () => api.block(id),
    onSuccess: () => {
      queryClient.invalidateQueries();
      router.replace('/discover');
    },
  });

  if (person.isPending) return <LoadingState />;
  if (person.isError)
    return (
      <Screen>
        <ErrorState offline={isOffline(person.error)} message={errorMessage(person.error)} />
      </Screen>
    );
  const p = person.data;
  const f = p.fields;
  return (
    <Screen>
      <Stack.Screen options={{ title: p.nickname }} />
      <ScrollView
        horizontal
        contentContainerStyle={{ gap: t.space.sm }}
        accessibilityLabel="Photos"
      >
        {p.photos.length > 0 ? (
          p.photos.map((photo, i) => (
            <RemoteImage
              key={photo.id}
              id={photo.id}
              width={240}
              height={300}
              label={`${p.nickname}'s photo ${i + 1} of ${p.photos.length}`}
              fallbackSeed={p.id}
            />
          ))
        ) : (
          <RemoteImage
            id={undefined}
            width={240}
            height={300}
            label={`${p.nickname} has no visible photos`}
            fallbackSeed={p.id}
          />
        )}
      </ScrollView>
      <View>
        <Text variant="title">
          {p.nickname}
          {p.age ? `, ${p.age}` : ''}
        </Text>
        <Text muted>
          {[f.pronouns, p.distance ? DISTANCE_BAND_LABELS[p.distance] : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
      <BadgeRow badges={p.badges} />
      {p.vouches.length > 0 ? (
        <Card>
          <Text variant="bodyBold">Friends who have met them say</Text>
          {p.vouches.map((v) => (
            <Text key={v.label}>
              {v.label} ({v.count})
            </Text>
          ))}
        </Card>
      ) : null}
      {p.badges.length > 0 ? (
        <Text variant="caption" muted>
          Badges say only what NooDL checked and when. They are not a promise that someone is safe.
        </Text>
      ) : null}
      {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}

      <Card>
        <Text variant="bodyBold">Here for</Text>
        <Text>{p.intents.map((i) => INTENT_LABELS[i]).join(', ')}</Text>
        {f.bio ? (
          <>
            <Text variant="bodyBold">About</Text>
            <Text>{f.bio}</Text>
          </>
        ) : null}
        {f.lookingFor ? (
          <>
            <Text variant="bodyBold">Looking for</Text>
            <Text>{f.lookingFor}</Text>
          </>
        ) : null}
        {f.interests?.length ? (
          <>
            <Text variant="bodyBold">Interests</Text>
            <Text>{f.interests.join(', ')}</Text>
          </>
        ) : null}
        {f.genders ? (
          <>
            <Text variant="bodyBold">Gender</Text>
            <Text>
              {describe(
                f.genders.options,
                f.genders.selfDescribed,
                GENDER_LABELS as Record<GenderOption, string>,
              )}
            </Text>
          </>
        ) : null}
        {f.orientations ? (
          <>
            <Text variant="bodyBold">Sexuality</Text>
            <Text>
              {describe(
                f.orientations.options,
                f.orientations.selfDescribed,
                ORIENTATION_LABELS as Record<OrientationOption, string>,
              )}
            </Text>
          </>
        ) : null}
      </Card>

      {p.matched ? (
        <Banner tone="success" title="You are matched">
          Find your conversation in Chats.
        </Banner>
      ) : (
        <Section title="Say hello">
          <Button label="Like" onPress={() => like.mutate()} loading={like.isPending} />
          {showRequest ? (
            <Card>
              {p.contact.requiresFacePhoto ? (
                <>
                  <Text variant="small">
                    {p.nickname} asks for a face photo with requests. Only they will see it, and it
                    is checked before it is shown.
                  </Text>
                  <Button
                    label={facePhoto ? 'Face photo added. Replace it' : 'Add a face photo'}
                    kind="secondary"
                    onPress={addFacePhoto}
                  />
                </>
              ) : null}
              <TextField
                label="Your first message"
                hint="Only sent if they accept requests from people they have not matched with."
                value={requestText}
                onChangeText={setRequestText}
                multiline
                maxLength={500}
              />
              <Button
                label="Send request"
                onPress={() => request.mutate()}
                loading={request.isPending}
                disabled={!requestText.trim()}
              />
            </Card>
          ) : p.contact.acceptsRequests ? (
            <Button
              label="Send a chat request"
              kind="secondary"
              onPress={() => setShowRequest(true)}
            />
          ) : (
            <Text variant="small" muted>
              {p.nickname} only chats with matches. Like their profile, and if they like you too you
              can talk.
            </Text>
          )}
          <Button label="Not for me" kind="ghost" onPress={() => pass.mutate()} />
        </Section>
      )}

      <Section title="Safety">
        <Button
          label="Report"
          kind="secondary"
          onPress={() =>
            router.push({ pathname: '/report/[id]', params: { id: p.id, name: p.nickname } })
          }
        />
        <Button
          label="Block"
          kind="danger"
          onPress={() =>
            confirmAction(
              'Block',
              `${p.nickname} will not be able to see you, contact you or find you. They are not told.`,
              () => block.mutate(),
            )
          }
        />
      </Section>
    </Screen>
  );
}
