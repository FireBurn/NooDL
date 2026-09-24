import { REPORT_CATEGORY_LABELS, type ReportCategory } from '@noodl/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { Banner, Card, Screen, Section } from '@/components/Layout';
import { LoadingState } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage } from '@/lib/api';

const REPORT_STATUS: Record<string, string> = {
  received: 'Received',
  being_reviewed: 'Being reviewed',
  closed: 'Closed',
};

function AppealForm({ sanctionId }: { sanctionId: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    try {
      await api.appeal(sanctionId, text);
      await queryClient.invalidateQueries({ queryKey: ['notices'] });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <>
      {error ? <Banner tone="danger" title={error} /> : null}
      <TextField
        label="Your appeal"
        hint="Explain why you think this was wrong. A different moderator will review it."
        value={text}
        onChangeText={setText}
        multiline
        maxLength={3000}
      />
      <Button
        label="Send appeal"
        kind="secondary"
        onPress={submit}
        disabled={text.trim().length < 10}
      />
    </>
  );
}

export default function Notices() {
  const notices = useQuery({ queryKey: ['notices'], queryFn: () => api.notices() });
  const reports = useQuery({ queryKey: ['my-reports'], queryFn: () => api.myReports() });
  if (notices.isPending || reports.isPending) return <LoadingState />;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Reports and notices' }} />
      <Section title="Decisions about your account">
        {notices.data?.notices.length ? (
          notices.data.notices.map((n) => (
            <Card key={n.id}>
              <Text variant="bodyBold">
                {n.reversed ? 'Overturned' : n.kind.replaceAll('_', ' ')}
              </Text>
              <Text>{n.notice}</Text>
              <Text variant="caption" muted>
                {n.createdAt.slice(0, 10)}
                {n.expiresAt ? ` · until ${n.expiresAt.slice(0, 10)}` : ''}
              </Text>
              {n.appeal ? (
                <Text variant="small">Appeal: {n.appeal.status}</Text>
              ) : !n.reversed ? (
                <AppealForm sanctionId={n.id} />
              ) : null}
            </Card>
          ))
        ) : (
          <Text muted>There are no decisions about your account.</Text>
        )}
      </Section>
      <Section
        title="Reports you made"
        description="For your safety and theirs, we do not share what happened to the other person."
      >
        {reports.data?.reports.length ? (
          reports.data.reports.map((r) => (
            <Card key={r.id}>
              <Text variant="bodyBold">
                {REPORT_CATEGORY_LABELS[r.category as ReportCategory] ?? r.category}
              </Text>
              <Text variant="small" muted>
                {r.createdAt.slice(0, 10)} · {REPORT_STATUS[r.status] ?? r.status}
              </Text>
            </Card>
          ))
        ) : (
          <Text muted>You have not reported anyone.</Text>
        )}
      </Section>
    </Screen>
  );
}
