import { REPORT_CATEGORIES, REPORT_CATEGORY_LABELS, type ReportCategory } from '@noodl/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { RadioList } from '@/components/Choice';
import { Banner, Screen, ToggleRow } from '@/components/Layout';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/session';

export default function Report() {
  const { id, name, messageIds } = useLocalSearchParams<{
    id: string;
    name?: string;
    messageIds?: string;
  }>();
  const attachable = messageIds ? messageIds.split(',').filter(Boolean).slice(0, 50) : [];
  const me = useMe();
  const emergency = me.data?.country.emergencyNumber ?? '112';
  const [category, setCategory] = useState<ReportCategory>('harassment');
  const [details, setDetails] = useState('');
  const [attach, setAttach] = useState(attachable.length > 0);
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.report({
        subjectId: id,
        category,
        ...(details ? { details } : {}),
        ...(attach ? { messageIds: attachable } : {}),
      });
      if (alsoBlock) await api.block(id);
      setDone(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  if (done) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Report sent' }} />
        <Banner tone="success" title="Thank you. We have your report.">
          A moderator will look at it. They will not tell {name ?? 'the person'} who reported them.
          You can see the status under You, then Your reports.
        </Banner>
        <Text muted>If you are in danger, call {emergency} now.</Text>
        <Button label="Done" onPress={() => router.dismissTo('/discover')} />
      </Screen>
    );
  }
  return (
    <Screen>
      <Stack.Screen options={{ title: `Report ${name ?? ''}`.trim() }} />
      <Text variant="title">What happened?</Text>
      <Banner tone="warning" title={`In danger right now? Call ${emergency}.`} />
      <Text muted>
        You do not need to explain, but details help. Reports stay available even after you block or
        unmatch.
      </Text>
      {error ? <Banner tone="danger" title={error} /> : null}
      <RadioList
        label="Reason"
        value={category}
        onChange={setCategory}
        options={REPORT_CATEGORIES.map((c) => ({ value: c, label: REPORT_CATEGORY_LABELS[c] }))}
      />
      <TextField
        label="Anything else (optional)"
        value={details}
        onChangeText={setDetails}
        multiline
        maxLength={2000}
        style={{ minHeight: 100, textAlignVertical: 'top' }}
      />
      {attachable.length > 0 ? (
        <ToggleRow
          label="Include recent messages"
          description="A copy of the messages is kept for the moderator even if the chat is deleted."
          value={attach}
          onChange={setAttach}
        />
      ) : null}
      <ToggleRow
        label={`Also block ${name ?? 'them'}`}
        description="They will not be told."
        value={alsoBlock}
        onChange={setAlsoBlock}
      />
      <Button label="Send report" onPress={submit} loading={busy} />
    </Screen>
  );
}
