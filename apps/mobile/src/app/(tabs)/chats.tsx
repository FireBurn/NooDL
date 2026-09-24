import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Button } from '@/components/Button';
import { Card, Section } from '@/components/Layout';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { Pebble } from '@/components/Brand';
import { api, errorMessage, isOffline } from '@/lib/api';
import { RemoteImage } from '@/lib/media';
import { useTheme } from '@/theme';

export default function Chats() {
  const t = useTheme();
  const queryClient = useQueryClient();
  const conversations = useQuery({
    queryKey: ['conversations'],
    queryFn: () => api.conversations(),
    refetchInterval: 15_000,
  });
  const requests = useQuery({
    queryKey: ['requests'],
    queryFn: () => api.incomingRequests(),
    refetchInterval: 30_000,
  });
  const accept = useMutation({
    mutationFn: (id: string) => api.acceptRequest(id),
    onSuccess: (result) => {
      queryClient.invalidateQueries();
      router.push({ pathname: '/chat/[id]', params: { id: result.conversationId } });
    },
  });
  const decline = useMutation({
    mutationFn: (id: string) => api.declineRequest(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['requests'] }),
  });

  if (conversations.isPending) return <LoadingState label="Loading chats" />;
  if (conversations.isError)
    return (
      <ErrorState
        offline={isOffline(conversations.error)}
        message={errorMessage(conversations.error)}
        onRetry={() => conversations.refetch()}
      />
    );
  const incoming = requests.data?.requests ?? [];
  const list = conversations.data.conversations;
  return (
    <ScrollView
      contentContainerStyle={{
        padding: t.space.md,
        gap: t.space.lg,
        maxWidth: 640,
        width: '100%',
        alignSelf: 'center',
      }}
      refreshControl={
        <RefreshControl
          refreshing={conversations.isRefetching}
          onRefresh={() => Promise.all([conversations.refetch(), requests.refetch()])}
        />
      }
    >
      {incoming.length > 0 ? (
        <Section
          title={`Requests (${incoming.length})`}
          description="Declining is private. The sender is never told."
        >
          {incoming.map((r) => (
            <Card key={r.id}>
              <View style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center' }}>
                {r.facePhoto && 'id' in r.facePhoto ? (
                  <RemoteImage
                    id={r.facePhoto.id}
                    width={56}
                    height={56}
                    radius={28}
                    label="Face photo sent with this request"
                    fallbackSeed={r.id}
                  />
                ) : (
                  <Pebble seed={r.sender?.id ?? r.id} />
                )}
                <View style={{ flex: 1 }}>
                  <Text variant="bodyBold">
                    {r.sender?.nickname ?? 'Someone'}
                    {r.sender?.age ? `, ${r.sender.age}` : ''}
                  </Text>
                  {r.facePhoto?.status === 'being_checked' ? (
                    <Text variant="caption" muted>
                      Their face photo is still being checked.
                    </Text>
                  ) : null}
                </View>
              </View>
              <Text>{r.message}</Text>
              <View style={{ flexDirection: 'row', gap: t.space.sm }}>
                <View style={{ flex: 1 }}>
                  <Button
                    label="Accept"
                    onPress={() => accept.mutate(r.id)}
                    loading={accept.isPending && accept.variables === r.id}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button label="Decline" kind="secondary" onPress={() => decline.mutate(r.id)} />
                </View>
              </View>
              {r.sender ? (
                <Button
                  label="View profile"
                  kind="ghost"
                  onPress={() =>
                    router.push({ pathname: '/person/[id]', params: { id: r.sender?.id ?? '' } })
                  }
                />
              ) : null}
            </Card>
          ))}
        </Section>
      ) : null}
      <Section title="Conversations">
        {list.length === 0 ? (
          <EmptyState
            title="No chats yet"
            body="When you and someone both like each other, or you accept a request, your conversation appears here."
            action={{ label: 'Discover people', onPress: () => router.push('/discover') }}
          />
        ) : (
          list.map((c) => {
            const preview =
              c.lastMessage?.kind === 'text'
                ? c.lastMessage.body
                : c.lastMessage?.kind === 'withheld'
                  ? 'An image was held back'
                  : c.lastMessage
                    ? 'Image'
                    : 'Say hello';
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={`${c.other.nickname}. ${c.unread > 0 ? `${c.unread} unread. ` : ''}${c.open ? '' : 'Conversation ended. '}${preview ?? ''}`}
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: c.id } })}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  gap: t.space.sm,
                  alignItems: 'center',
                  paddingVertical: t.space.sm,
                  minHeight: 64,
                  opacity: pressed ? 0.7 : c.open ? 1 : 0.6,
                })}
              >
                <Pebble seed={c.other.id} size={48} />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyBold">{c.other.nickname}</Text>
                  <Text variant="small" muted numberOfLines={1}>
                    {c.open ? preview : 'Conversation ended'}
                  </Text>
                  {c.activity ? (
                    <Text variant="caption" muted>
                      {c.activity === 'now'
                        ? 'Active now'
                        : c.activity === 'today'
                          ? 'Active today'
                          : 'Active this week'}
                    </Text>
                  ) : null}
                </View>
                {c.unread > 0 ? (
                  <View
                    style={{
                      minWidth: 28,
                      height: 28,
                      borderRadius: 14,
                      paddingHorizontal: 6,
                      backgroundColor: t.colours.accent,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text variant="caption" colour={t.colours.onAccent}>
                      {c.unread}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })
        )}
      </Section>
    </ScrollView>
  );
}
