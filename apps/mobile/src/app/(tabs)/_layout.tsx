import { Redirect, Tabs } from 'expo-router';
import { Icon } from '@/components/Icon';
import { LoadingState } from '@/components/States';
import { useLiveUpdates } from '@/lib/live';
import { useMe } from '@/lib/session';
import { useTheme } from '@/theme';

export default function TabsLayout() {
  const t = useTheme();
  const me = useMe();
  useLiveUpdates(me.data?.status === 'active');
  if (me.isPending) return <LoadingState />;
  // Only active accounts reach the main app; the server enforces this too.
  if (me.data?.status !== 'active') return <Redirect href="/" />;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: t.colours.background },
        headerTintColor: t.colours.text,
        headerTitleStyle: { fontFamily: t.fonts.display },
        headerShadowVisible: false,
        tabBarStyle: {
          backgroundColor: t.colours.surface,
          borderTopColor: t.colours.border,
          minHeight: 64,
        },
        tabBarActiveTintColor: t.colours.text,
        tabBarInactiveTintColor: t.colours.textMuted,
        tabBarLabelStyle: { fontFamily: t.fonts.bodyBold, fontSize: 13 },
        sceneStyle: { backgroundColor: t.colours.background },
        animation: t.reduceMotion ? 'none' : 'fade',
      }}
    >
      <Tabs.Screen
        name="discover"
        options={{
          title: 'Discover',
          tabBarIcon: ({ color }) => <Icon name="compass" colour={String(color)} />,
        }}
      />
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Chats',
          tabBarIcon: ({ color }) => <Icon name="chat" colour={String(color)} />,
        }}
      />
      <Tabs.Screen
        name="me"
        options={{
          title: 'You',
          tabBarIcon: ({ color }) => <Icon name="user" colour={String(color)} />,
        }}
      />
    </Tabs>
  );
}
