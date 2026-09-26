import type { Message, StageState } from '@noodl/api-client';
import { VOUCH_LABELS } from '@noodl/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Banner, Card, ToggleRow } from '@/components/Layout';
import { ErrorState, LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { api, errorMessage, isOffline } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { RemoteImage } from '@/lib/media';
import { pickImage } from '@/lib/pick';
import { useMe } from '@/lib/session';
import { useTheme } from '@/theme';

const WITHHELD_TEXT: Record<string, string> = {
  possibly_explicit_text: 'A message was held back because it may be sexual.',
  not_checked:
    'An image was held back because it could not be checked, and you have not agreed to intimate images in this chat.',
  classified_explicit:
    'An image was held back because it may be intimate and you have not agreed to intimate images in this chat.',
};

function Bubble({
  m,
  otherName,
  onReveal,
}: {
  m: Message;
  otherName: string;
  onReveal: (id: string) => void;
}) {
  const t = useTheme();
  // Intimate images stay blurred until the recipient chooses to look (Google Play: hidden by default).
  const [revealed, setRevealed] = useState(false);
  const mine = m.mine;
  const bg = mine ? t.colours.primary : t.colours.surface;
  const fg = mine ? t.colours.onPrimary : t.colours.text;
  const time = new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  let content: React.ReactNode;
  if (m.kind === 'withheld') {
    content = (
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Icon name="eyeOff" colour={fg} size={20} />
        <Text variant="small" colour={fg} style={{ flex: 1 }}>
          {WITHHELD_TEXT[m.withheldReason ?? 'not_checked']}
        </Text>
        {m.withheldReason === 'possibly_explicit_text' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show this message"
            onPress={() => onReveal(m.id)}
            style={{ paddingVertical: 8 }}
          >
            <Text variant="bodyBold" colour={fg}>
              Show it
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  } else if (m.kind === 'image' && m.availableOnWeb) {
    content = (
      <Text variant="small" colour={fg}>
        This image can only be viewed on the NooDL website.
      </Text>
    );
  } else if (m.kind === 'image' && m.intimate && !m.mine && !revealed) {
    content = (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Intimate image, hidden. Tap to view"
        onPress={() => setRevealed(true)}
        style={{
          width: 200,
          height: 200,
          borderRadius: 16,
          backgroundColor: t.colours.surfaceAlt,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          padding: 12,
        }}
      >
        <Icon name="eyeOff" colour={t.colours.text} />
        <Text variant="small" align="center">
          Intimate image. Tap to view.
        </Text>
      </Pressable>
    );
  } else if (m.kind === 'image') {
    content = (
      <View style={{ gap: 4 }}>
        <RemoteImage
          id={m.mediaId}
          width={200}
          height={200}
          label={mine ? 'Image you sent' : `Image from ${otherName}`}
          fallbackSeed={m.id}
        />
        {m.notDelivered ? (
          <Text variant="caption" colour={fg}>
            Not delivered: held back by their image settings.
          </Text>
        ) : null}
      </View>
    );
  } else {
    content = <Text colour={fg}>{m.body}</Text>;
  }
  return (
    <View
      accessible
      accessibilityLabel={`${mine ? 'You' : otherName}, ${time}`}
      style={{
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: '82%',
        backgroundColor: bg,
        borderColor: t.colours.border,
        borderWidth: mine ? 0 : 1,
        borderRadius: t.radius.lg,
        borderBottomRightRadius: mine ? 6 : t.radius.lg,
        borderBottomLeftRadius: mine ? t.radius.lg : 6,
        paddingHorizontal: t.space.md,
        paddingVertical: t.space.sm,
        gap: 2,
      }}
    >
      {content}
      <Text variant="caption" colour={fg} style={{ opacity: 0.75, alignSelf: 'flex-end' }}>
        {time}
      </Text>
    </View>
  );
}

const STAGE_LABEL: Record<string, string> = {
  chatted: 'Chatted',
  met: 'Met in person',
  hooked_up: 'Hooked up',
};

function Stages({ id, stages }: { id: string; stages: StageState[] }) {
  const t = useTheme();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['stages', id] });
  const answer = useMutation({
    mutationFn: ({ stage, value }: { stage: 'met' | 'hooked_up'; value: 'confirm' | 'decline' }) =>
      api.answerStage(id, stage, value),
    onSuccess: refresh,
  });
  const feedback = useMutation({
    mutationFn: ({ stage, value }: { stage: string; value: 'yes' | 'mixed' | 'no' }) =>
      api.giveFeedback(id, stage, { respectfulCommunication: value }),
    onSuccess: refresh,
  });
  return (
    <Card>
      <Text variant="heading">Private check-ins</Text>
      <Text variant="small" muted>
        Only you see your answers. Nothing here appears on anyone's profile. Feedback goes privately
        to NooDL's safety team.
      </Text>
      {stages.map((s) => (
        <View key={s.stage} style={{ gap: t.space.xs, paddingVertical: t.space.xs }}>
          <Text variant="bodyBold">{STAGE_LABEL[s.stage]}</Text>
          {s.stage !== 'chatted' ? (
            <View style={{ flexDirection: 'row', gap: t.space.sm }}>
              <View style={{ flex: 1 }}>
                <Button
                  label={s.myAnswer === 'confirmed' ? 'You said yes' : 'Yes, we did'}
                  kind={s.myAnswer === 'confirmed' ? 'primary' : 'secondary'}
                  onPress={() =>
                    answer.mutate({ stage: s.stage as 'met' | 'hooked_up', value: 'confirm' })
                  }
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={s.myAnswer === 'declined' ? 'You said no' : 'No'}
                  kind={s.myAnswer === 'declined' ? 'primary' : 'secondary'}
                  onPress={() =>
                    answer.mutate({ stage: s.stage as 'met' | 'hooked_up', value: 'decline' })
                  }
                />
              </View>
            </View>
          ) : null}
          {s.feedbackOpen && !s.feedbackGiven ? (
            <View style={{ gap: t.space.xs }}>
              <Text variant="small">Were they respectful?</Text>
              <View style={{ flexDirection: 'row', gap: t.space.xs }}>
                {(['yes', 'mixed', 'no'] as const).map((v) => (
                  <View key={v} style={{ flex: 1 }}>
                    <Button
                      label={v === 'yes' ? 'Yes' : v === 'mixed' ? 'Mixed' : 'No'}
                      kind="secondary"
                      onPress={() => feedback.mutate({ stage: s.stage, value: v })}
                    />
                  </View>
                ))}
              </View>
            </View>
          ) : s.feedbackGiven ? (
            <Text variant="caption" muted>
              Feedback sent privately.
            </Text>
          ) : (
            <Text variant="caption" muted>
              {s.stage === 'chatted'
                ? 'Opens after you have both had a proper conversation.'
                : 'Feedback opens only if you both say yes.'}
            </Text>
          )}
        </View>
      ))}
    </Card>
  );
}

export default function Chat() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const me = useMe();
  const list = useQuery({ queryKey: ['conversations'], queryFn: () => api.conversations() });
  const messages = useQuery({
    queryKey: ['messages', id],
    queryFn: () => api.messages(id),
    refetchInterval: 5_000,
  });
  const stages = useQuery({ queryKey: ['stages', id], queryFn: () => api.stages(id) });
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showTools, setShowTools] = useState(false);
  const listRef = useRef<FlatList<Message>>(null);
  const convo = useMemo(() => list.data?.conversations.find((c) => c.id === id), [list.data, id]);
  const otherName = convo?.other.nickname ?? 'Them';
  // Sending and viewing follow `intimate_media`; opting in follows `sexual_content_opt_in` (never on iOS).
  const intimateAvailable = Boolean(me.data?.features.intimate_media);
  const canOptIn = Boolean(me.data?.features.sexual_content_opt_in);

  useEffect(() => {
    api.markRead(id).catch(() => undefined);
  }, [id, messages.data?.messages.length]);

  const send = useMutation({
    mutationFn: (body: string) =>
      api.sendMessage(id, body, `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    onSuccess: () => {
      setDraft('');
      queryClient.invalidateQueries({ queryKey: ['messages', id] });
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const sendImage = async (explicit: boolean) => {
    setError(null);
    try {
      const file = await pickImage('library');
      if (!file) return;
      await api.sendImage(id, file, explicit);
      await queryClient.invalidateQueries({ queryKey: ['messages', id] });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const consent = useMutation({
    mutationFn: (granted: boolean) => api.setIntimateConsent(id, granted),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['conversations'] }),
    onError: (e) => setError(errorMessage(e)),
  });

  if (messages.isPending) return <LoadingState label="Loading messages" />;
  if (messages.isError)
    return (
      <ErrorState
        offline={isOffline(messages.error)}
        message={errorMessage(messages.error)}
        onRetry={() => messages.refetch()}
      />
    );
  const recentIds = messages.data.messages
    .filter((m) => !m.mine)
    .slice(-20)
    .map((m) => m.id)
    .join(',');
  const open = convo?.open ?? true;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.colours.background }} edges={['bottom']}>
      <Stack.Screen
        options={{
          title: otherName,
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Chat options"
              onPress={() => setShowTools((v) => !v)}
              style={{ padding: 12 }}
            >
              <Icon name="settings" colour={t.colours.text} />
            </Pressable>
          ),
        }}
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={90}
      >
        <FlatList
          ref={listRef}
          data={messages.data.messages}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{
            padding: t.space.md,
            gap: t.space.sm,
            maxWidth: 720,
            width: '100%',
            alignSelf: 'center',
          }}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: !t.reduceMotion })}
          ListHeaderComponent={
            <View style={{ gap: t.space.md, marginBottom: t.space.md }}>
              {showTools ? (
                <>
                  {convo && convo.other.id ? (
                    <Button
                      label={`View ${otherName}'s profile`}
                      kind="secondary"
                      onPress={() =>
                        router.push({ pathname: '/person/[id]', params: { id: convo.other.id } })
                      }
                    />
                  ) : null}
                  {canOptIn ? (
                    <Card>
                      <ToggleRow
                        label="Allow intimate images in this chat"
                        description="Only for this conversation. You can turn it off at any time; it applies to anything sent afterwards."
                        value={Boolean(convo?.intimateConsent)}
                        onChange={(v) => consent.mutate(v)}
                      />
                    </Card>
                  ) : convo?.intimateConsent ? (
                    <Button
                      label="Stop allowing intimate images in this chat"
                      kind="secondary"
                      onPress={() => consent.mutate(false)}
                    />
                  ) : null}
                  {intimateAvailable && open ? (
                    <Card>
                      <Text variant="small" muted>
                        Mark an image as intimate before sending it. It is delivered only if{' '}
                        {otherName} has allowed intimate images in this chat; otherwise it is not
                        sent.
                      </Text>
                      <Button
                        label="Send an intimate image"
                        kind="secondary"
                        onPress={() => sendImage(true)}
                      />
                    </Card>
                  ) : null}
                  {stages.data ? <Stages id={id} stages={stages.data.stages} /> : null}
                  {me.data?.features.vouches &&
                  stages.data?.stages.find((st) => st.stage === 'met')?.feedbackOpen ? (
                    <Card>
                      <Text variant="bodyBold">Vouch for {otherName}</Text>
                      <Text variant="small" muted>
                        Only for friends you have met. They choose whether to show it, and it
                        appears only as a count.
                      </Text>
                      {(['good_company', 'reliable', 'kind'] as const).map((kind) => (
                        <Button
                          key={kind}
                          label={VOUCH_LABELS[kind]}
                          kind="secondary"
                          onPress={() =>
                            api
                              .vouch(id, kind)
                              .then(() => setError(null))
                              .catch((e: unknown) => setError(errorMessage(e)))
                          }
                        />
                      ))}
                    </Card>
                  ) : null}
                  <Button
                    label="Report"
                    kind="secondary"
                    onPress={() =>
                      router.push({
                        pathname: '/report/[id]',
                        params: {
                          id: convo?.other.id ?? '',
                          name: otherName,
                          messageIds: recentIds,
                        },
                      })
                    }
                  />
                  <Button
                    label="Unmatch"
                    kind="danger"
                    onPress={() =>
                      confirmAction(
                        'Unmatch',
                        'This ends the conversation for both of you. You can still report them afterwards.',
                        async () => {
                          await api.leave(id);
                          await queryClient.invalidateQueries();
                          router.back();
                        },
                      )
                    }
                  />
                  <Button
                    label="Block"
                    kind="danger"
                    onPress={() =>
                      confirmAction(
                        'Block',
                        `${otherName} will not be able to contact or find you. They are not told.`,
                        async () => {
                          if (convo) await api.block(convo.other.id);
                          await queryClient.invalidateQueries();
                          router.back();
                        },
                      )
                    }
                  />
                </>
              ) : null}
            </View>
          }
          renderItem={({ item }) => (
            <Bubble
              m={item}
              otherName={otherName}
              onReveal={(messageId) =>
                void api
                  .revealMessage(id, messageId)
                  .then(() => queryClient.invalidateQueries({ queryKey: ['messages', id] }))
              }
            />
          )}
          ListEmptyComponent={
            <Text muted align="center">
              Say hello. Be kind and take your time.
            </Text>
          }
        />
        {error ? (
          <View style={{ paddingHorizontal: t.space.md }}>
            <Banner tone="danger" title={error} />
          </View>
        ) : null}
        {open ? (
          <View
            style={{
              flexDirection: 'row',
              gap: t.space.xs,
              padding: t.space.sm,
              borderTopWidth: 1,
              borderTopColor: t.colours.border,
              backgroundColor: t.colours.surface,
              alignItems: 'flex-end',
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send an image"
              onPress={() => sendImage(false)}
              style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name="image" colour={t.colours.text} />
            </Pressable>
            <TextInput
              accessibilityLabel={`Message ${otherName}`}
              placeholder="Message"
              placeholderTextColor={t.colours.textMuted}
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={4000}
              style={{
                flex: 1,
                minHeight: 48,
                maxHeight: 140,
                borderRadius: t.radius.md,
                borderWidth: 1,
                borderColor: t.colours.border,
                paddingHorizontal: 12,
                paddingVertical: 10,
                color: t.colours.text,
                fontFamily: t.fonts.body,
                fontSize: 17,
              }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              accessibilityState={{ disabled: !draft.trim() || send.isPending }}
              disabled={!draft.trim() || send.isPending}
              onPress={() => send.mutate(draft.trim())}
              style={{
                width: 48,
                height: 48,
                borderRadius: 24,
                backgroundColor: t.colours.primary,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: draft.trim() ? 1 : 0.5,
              }}
            >
              <Icon name="send" colour={t.colours.onPrimary} />
            </Pressable>
          </View>
        ) : (
          <View style={{ padding: t.space.md }}>
            <Banner title="This conversation has ended">
              You can still read it and report it.
            </Banner>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
